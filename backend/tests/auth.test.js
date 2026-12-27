import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { browser, google, googleLogin, newUser, setup } from './helpers.js';

let app; let pool; let anon;
before(async () => { ({ app, pool } = await setup()); anon = browser(app); });
after(() => pool.end());

let ip = 0;
const from = (req) => req.set('x-forwarded-for', `5.5.5.${(ip += 1)}`);
const me = async (client) => (await client.get('/api/auth/me')).body.user;
const login = (email, password, client = browser(app)) => from(client.post('/api/auth/login')).send({ email, password });

// Emails are printed in development. Returns the token from the one sent to this address.
async function emailed(to, action) {
    const lines = [];
    const { log } = console;
    console.log = (line) => lines.push(line);
    try { await action(); } finally { console.log = log; }
    return lines.find((l) => l.includes(`Email to ${to}`))?.match(/\/(?:reset-password|verify-email)\/([\w-]+)/)?.[1];
}

describe('sessions', () => {
    it('keeps the login in an HttpOnly, SameSite=Lax cookie and never in the response body', async () => {
        const res = await from(browser(app).post('/api/auth/register')).send({ email: 'Cookie@Example.com', password: 'correct-horse' });
        assert.match(res.headers['set-cookie'][0], /HttpOnly/);
        assert.match(res.headers['set-cookie'][0], /SameSite=Lax/);
        assert.deepEqual(res.body, { user: { id: res.body.user.id, email: 'cookie@example.com', emailVerified: false } });
        assert.equal(res.headers['cache-control'], 'private, no-store');
    });

    it('makes a copied cookie useless after logout', async () => {
        const { agent, email } = await newUser(app);
        const cookie = (await login(email, 'correct-horse')).headers['set-cookie'][0].split(';')[0];
        const thief = () => request(app).get('/api/auth/me').set('cookie', cookie);
        assert.equal((await thief()).body.user.email, email);
        await request(app).post('/api/auth/logout').set({ cookie, 'x-requested-with': 'linkvault' });
        assert.equal((await thief()).body.user, null);
        assert.equal((await me(agent)).email, email, 'the other login continues');
    });

    it('rejects forged, unsigned, re-purposed and expired tokens', async () => {
        const { default: jwt } = await import('jsonwebtoken');
        const { default: config } = await import('../config/env.js');
        const { id } = await newUser(app);
        const { rows: [{ id: sid }] } = await pool.query('SELECT id FROM sessions WHERE user_id = $1', [id]);
        const good = { issuer: 'linkvault', audience: 'session' };
        const tokens = {
            valid: jwt.sign({ sid }, config.jwtSecret, good),
            'wrong key': jwt.sign({ sid }, 'another-secret', good),
            'no signature': jwt.sign({ sid }, '', { ...good, algorithm: 'none' }),
            'wrong purpose': jwt.sign({ sid }, config.jwtSecret, { ...good, audience: 'file' }),
            expired: jwt.sign({ sid }, config.jwtSecret, { ...good, expiresIn: -1 }),
            'bad id': jwt.sign({ sid: "' OR 1=1" }, config.jwtSecret, good),
        };
        for (const [name, token] of Object.entries(tokens)) {
            const { body } = await request(app).get('/api/auth/me').set('cookie', `session=${token}`);
            assert.equal(Boolean(body.user), name === 'valid', name);
        }
    });

    it('signs out other devices on a password change or on request, and keeps this one', async () => {
        const { agent, email } = await newUser(app);
        const other = browser(app);
        await login(email, 'correct-horse', other);
        assert.equal((await agent.get('/api/profile')).body.sessions.length, 2);
        assert.equal((await agent.put('/api/profile/password').send({ currentPassword: 'wrong', newPassword: 'another-pass' })).status, 403);
        assert.equal((await agent.put('/api/profile/password').send({ currentPassword: 'correct-horse', newPassword: 'another-pass' })).status, 200);
        assert.equal(await me(other), null);
        await login(email, 'another-pass', other);
        assert.equal((await agent.delete('/api/profile/sessions')).body.ended, 1);
        assert.equal(await me(other), null);
        assert.equal((await me(agent)).email, email);
    });
});

describe('cross-site requests', () => {
    it('blocks writes from other sites, including other vercel.app sites', async () => {
        const { agent } = await newUser(app);
        for (const origin of ['https://evil.vercel.app', 'https://evil.example', 'null']) {
            assert.equal((await agent.post('/api/auth/logout').set('origin', origin)).status, 403);
        }
        assert.ok(await me(agent));
        assert.equal((await agent.post('/api/auth/logout').set('origin', 'http://localhost:5173')).status, 200);
    });

    it('blocks a plain form post, which carries no custom header', async () => {
        assert.equal((await request(app).post('/api/auth/login').type('form').send({ email: 'a@b.co', password: 'x' })).status, 403);
    });

    it('sends no permission for other sites to read responses', async () => {
        const res = await request(app).get('/api/auth/me').set('origin', 'https://evil.example');
        assert.equal(res.headers['access-control-allow-origin'], undefined);
    });
});

describe('passwords', () => {
    it('gives the same answer for an unknown email, a wrong password and a Google-only account', async () => {
        const { email } = await newUser(app);
        await googleLogin(browser(app), { sub: 'g-only', email: 'g.only@gmail.com' });
        const answers = await Promise.all([email, 'nobody@example.com', 'g.only@gmail.com'].map((e) => login(e, 'wrong-password')));
        for (const a of answers) assert.deepEqual([a.status, a.body], [401, { error: 'Incorrect email or password' }]);
    });

    it('blocks password guessing on one account', async () => {
        const { email } = await newUser(app);
        const guess = (password) => anon.post('/api/auth/login').set('x-forwarded-for', '7.7.7.7').send({ email, password });
        for (let i = 0; i < 10; i += 1) await guess(`wrong-${i}`);
        assert.equal((await guess('correct-horse')).status, 429);
    });

    it('never returns a reset token, stores only its hash, and makes it single use', async () => {
        const { agent, email } = await newUser(app);
        let known;
        const token = await emailed(email, async () => { known = await from(anon.post('/api/auth/forgot-password')).send({ email }); });
        const unknown = await from(anon.post('/api/auth/forgot-password')).send({ email: 'nobody@example.com' });
        assert.deepEqual(known.body, unknown.body);
        assert.ok(!JSON.stringify(known.body).includes(token));
        const { rows } = await pool.query('SELECT reset_token_hash FROM users WHERE email = $1', [email]);
        assert.notEqual(rows[0].reset_token_hash, token);

        const reset = (newPassword) => from(anon.post('/api/auth/reset-password')).send({ token, newPassword });
        assert.equal((await reset('brand-new-pass')).status, 200);
        assert.equal((await reset('second-attempt')).status, 400);
        assert.equal(await me(agent), null, 'old logins end');
        assert.equal((await login(email, 'brand-new-pass')).status, 200);
    });
});

describe('confirming an email', () => {
    it('works once, only for the account that asked', async () => {
        const { agent, email } = await newUser(app, { verified: false });
        const stranger = await newUser(app);
        const token = await emailed(email, () => agent.post('/api/auth/send-verification'));
        assert.equal((await browser(app).post('/api/auth/verify-email').send({ token })).status, 401);
        assert.equal((await stranger.agent.post('/api/auth/verify-email').send({ token })).status, 400);
        assert.equal((await me(agent)).emailVerified, false);
        assert.equal((await agent.post('/api/auth/verify-email').send({ token })).status, 200);
        assert.equal((await me(agent)).emailVerified, true);
        assert.equal((await agent.post('/api/auth/verify-email').send({ token })).status, 400);
    });

    it('changes an address only after the new one is confirmed, and needs the password', async () => {
        const { agent, email } = await newUser(app);
        assert.equal((await agent.put('/api/profile/email').send({ email: 'new@example.com' })).status, 403);
        const token = await emailed('new@example.com', () => agent.put('/api/profile/email').send({ email: 'new@example.com', currentPassword: 'correct-horse' }));
        assert.equal((await me(agent)).email, email);
        await agent.post('/api/auth/verify-email').send({ token });
        assert.deepEqual(await me(agent), { id: (await me(agent)).id, email: 'new@example.com', emailVerified: true });
    });
});

describe('Google sign-in', () => {
    it('creates a verified account, uses PKCE, and finds the same account next time', async () => {
        const first = browser(app);
        const res = await googleLogin(first, { sub: 'g1', email: 'Asha@Gmail.com' }, { returnTo: '/view/abc' });
        assert.equal(res.headers.location, 'http://localhost:5173/view/abc');
        assert.ok(google.requests.at(-1).code_verifier.length >= 43);
        const second = browser(app);
        await googleLogin(second, { sub: 'g1', email: 'asha@gmail.com' });
        assert.deepEqual(await me(second), await me(first));
        assert.equal((await me(first)).emailVerified, true);
    });

    it('rejects a reply with the wrong state, nonce, audience or issuer, or from another browser', async () => {
        const profile = { sub: 'g2', email: 'g2@gmail.com' };
        for (const options of [{ state: 'other' }, { claims: { nonce: 'x' } }, { claims: { aud: 'other-app' } }, { claims: { iss: 'https://evil.example' } }]) {
            const client = browser(app);
            const { error } = console; console.error = () => {};
            const res = await googleLogin(client, profile, options);
            console.error = error;
            assert.match(res.headers.location, /\/login\?error=google_/, JSON.stringify(options));
            assert.equal(await me(client), null);
        }
        const start = await browser(app).get('/api/auth/google');
        const state = new URL(start.headers.location).searchParams.get('state');
        assert.match((await browser(app).get('/api/auth/google/callback').query({ code: 'c', state })).headers.location, /google_expired/);
    });

    it('takes back an address someone else registered first, and locks them out', async () => {
        const attacker = browser(app);
        await from(attacker.post('/api/auth/register')).send({ email: 'victim@gmail.com', password: 'attacker-pass' });
        const victim = browser(app);
        const res = await googleLogin(victim, { sub: 'g3', email: 'victim@gmail.com' });
        assert.match(res.headers.location, /notice=password_removed/);
        assert.equal((await me(victim)).emailVerified, true);
        assert.equal(await me(attacker), null);
        assert.equal((await login('victim@gmail.com', 'attacker-pass')).status, 401);
    });

    it('links to a confirmed account and keeps its password', async () => {
        const { email, id } = await newUser(app);
        const client = browser(app);
        await googleLogin(client, { sub: 'g4', email, hd: 'example.com' });
        assert.equal((await me(client)).id, id);
        assert.equal((await login(email, 'correct-horse')).status, 200);
    });

    it('does not hand over an account for an address Google does not control', async () => {
        const { email } = await newUser(app);
        const client = browser(app);
        assert.match((await googleLogin(client, { sub: 'g5', email })).headers.location, /use_password/);
        await googleLogin(client, { sub: 'g6', email: 'new@company.example' });
        assert.equal((await me(client)).emailVerified, false);
    });

    it('a password reset disconnects a Google account linked before the address was proven', async () => {
        const squatter = browser(app);
        await googleLogin(squatter, { sub: 'g7', email: 'boss@company.example' });
        const token = await emailed('boss@company.example', () => from(anon.post('/api/auth/forgot-password')).send({ email: 'boss@company.example' }));
        await from(anon.post('/api/auth/reset-password')).send({ token, newPassword: 'the-real-boss' });
        assert.equal(await me(squatter), null);
        await googleLogin(squatter, { sub: 'g7', email: 'boss@company.example' });
        assert.equal(await me(squatter), null);
    });

    it('creates one account when two tabs finish together', async () => {
        const { userForGoogle } = await import('../services/google.js');
        const profile = { sub: 'g8', email: 'twice@gmail.com', emailVerified: true, trusted: true };
        const users = await Promise.all(Array.from({ length: 5 }, () => userForGoogle(profile)));
        assert.equal(new Set(users.map((u) => u.id)).size, 1);
    });

    // The race above rarely hits the narrow gap, so this puts the other tab exactly inside it: after this
    // tab found no linked account, and before it looks for the email.
    for (const [name, trusted, existing] of [['a new account', true], ['a new account on an address Google does not control', false], ['an existing account', true, true]]) {
        it(`signs in to ${name} that another tab connected a moment ago`, async (t) => {
            const { userForGoogle } = await import('../services/google.js');
            const profile = { sub: `gap-${name}`, email: existing ? (await newUser(app)).email : `gap-${trusted}@gmail.com`, emailVerified: true, trusted };
            const connect = pool.connect.bind(pool);
            const mocked = t.mock.method(pool, 'connect', async () => {
                const client = await connect();
                const query = client.query;
                client.query = async (...args) => {
                    const result = await query.apply(client, args);
                    if (!/WHERE google_sub/.test(args[0])) return result;
                    client.query = query;
                    await client.query(`INSERT INTO users (email, google_sub, email_verified_at) VALUES ($1, $2, CASE WHEN $3 THEN now() END)
                        ON CONFLICT (email) DO UPDATE SET google_sub = excluded.google_sub`, [profile.email, profile.sub, trusted]);
                    return result;
                };
                return client;
            });
            const user = await userForGoogle(profile);
            mocked.mock.restore();
            const { rows } = await pool.query('SELECT id FROM users WHERE google_sub = $1', [profile.sub]);
            assert.deepEqual(rows, [{ id: user.id }]);
        });
    }

    it('returns only to pages on this site', async () => {
        const { safePath } = await import('../routes/auth.js');
        for (const bad of ['https://evil.com', '//evil.com', '/\\evil.com', '/\t/evil.com', 'javascript:alert(1)', undefined, ['/a']]) assert.equal(safePath(bad), '/', String(bad));
        assert.equal(safePath('/view/abc'), '/view/abc');
    });
});

it('refuses to start in production without real secrets', async () => {
    const { assertConfig } = await import('../config/env.js');
    assert.throws(() => assertConfig({ isProduction: true, jwtSecret: 'short' }), /JWT_SECRET/);
});
