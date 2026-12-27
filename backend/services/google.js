import crypto from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import config from '../config/env.js';
import { withTransaction } from '../db/pool.js';
import { randomToken } from './tokens.js';

const { clientId, clientSecret, endpoints } = config.google;
export const googleEnabled = Boolean(clientId && clientSecret);
const redirectUri = `${config.frontendOrigins[0]}/api/auth/google/callback`;
const keys = createRemoteJWKSet(new URL(endpoints.keys));

export class GoogleError extends Error {
    constructor(code) { super(code); this.code = code; }
}

// state ties the reply to this browser, nonce ties the identity to this attempt, and PKCE makes a
// stolen code useless without the verifier.
export function beginGoogle() {
    const checks = { state: randomToken(), nonce: randomToken(), verifier: randomToken() };
    const url = new URL(endpoints.authorize);
    url.search = new URLSearchParams({
        client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'openid email', prompt: 'select_account',
        state: checks.state, nonce: checks.nonce, code_challenge_method: 'S256',
        code_challenge: crypto.createHash('sha256').update(checks.verifier).digest('base64url'),
    });
    return { url: url.href, checks };
}

export async function finishGoogle(code, checks) {
    const res = await fetch(endpoints.token, {
        method: 'POST',
        body: new URLSearchParams({
            code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri,
            grant_type: 'authorization_code', code_verifier: checks.verifier,
        }),
        signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Google token endpoint returned ${res.status}`);
    const { payload } = await jwtVerify((await res.json()).id_token, keys, {
        issuer: ['https://accounts.google.com', 'accounts.google.com'], audience: clientId, algorithms: ['RS256'],
    });
    if (payload.nonce !== checks.nonce) throw new Error('Google returned a different nonce');
    const email = String(payload.email ?? '').toLowerCase();
    // Google controls gmail.com and Workspace (hd) addresses. For others it only checked once, long
    // ago perhaps, so that is not enough to hand over an account.
    const trusted = payload.email_verified === true && (email.endsWith('@gmail.com') || Boolean(payload.hd));
    return { sub: payload.sub, email, emailVerified: payload.email_verified === true, trusted };
}

export async function userForGoogle(profile) {
    const attempt = () => withTransaction(async (client) => {
        const { rows: [linked] } = await client.query('SELECT id FROM users WHERE google_sub = $1', [profile.sub]);
        if (linked) return { id: linked.id };
        if (!profile.email || !profile.emailVerified) throw new GoogleError('google_unverified');

        const { rows: [user] } = await client.query('SELECT * FROM users WHERE email = $1 FOR UPDATE', [profile.email]);
        if (!user) {
            const { rows: [created] } = await client.query(`
                INSERT INTO users (email, google_sub, email_verified_at) VALUES ($1, $2, CASE WHEN $3 THEN now() END)
                ON CONFLICT DO NOTHING RETURNING id`, [profile.email, profile.sub, profile.trusted]);
            return created ?? null; // null: another tab created it a moment ago
        }
        if (user.google_sub === profile.sub) return { id: user.id }; // another tab connected it since the first lookup
        if (!profile.trusted) throw new GoogleError('use_password');
        if (user.email_verified_at) {
            if (user.google_sub) throw new GoogleError('google_mismatch');
            await client.query('UPDATE users SET google_sub = $1 WHERE id = $2', [profile.sub, user.id]);
            return { id: user.id };
        }
        // Someone registered this address without proving they own it, and may know the password.
        // Google just proved who does, so every earlier way in is closed.
        await client.query(`
            UPDATE users SET google_sub = $1, email_verified_at = now(), password_hash = NULL, reset_token_hash = NULL WHERE id = $2`,
        [profile.sub, user.id]);
        await client.query('DELETE FROM sessions WHERE user_id = $1', [user.id]);
        await client.query('DELETE FROM email_tokens WHERE user_id = $1', [user.id]);
        return { id: user.id, passwordRemoved: Boolean(user.password_hash) };
    });
    const user = (await attempt()) ?? (await attempt());
    if (!user) throw new Error('Could not create the account');
    return user;
}
