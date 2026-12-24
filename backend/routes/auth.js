import express from 'express';
import bcrypt from 'bcrypt';
import config from '../config/env.js';
import pool, { withTransaction } from '../db/pool.js';
import { requireUser } from '../middleware/auth.js';
import { HttpError, wrap } from '../middleware/errors.js';
import { parseEmail, parsePassword } from '../middleware/validate.js';
import { requestEmailConfirmation } from '../services/accounts.js';
import { beginGoogle, finishGoogle, GoogleError, googleEnabled, userForGoogle } from '../services/google.js';
import { canSendMail, sendEmailChanged, sendResetEmail } from '../services/mailer.js';
import { cookieName, cookieOptions, endSession, startSession } from '../services/sessions.js';
import { randomToken, sha256, sign, verify } from '../services/tokens.js';

// Compared against when there is no password to check, so every failure takes the same time.
const DUMMY_HASH = bcrypt.hashSync(randomToken(), 10);
const OAUTH_COOKIE = cookieName('oauth');

// Only paths on this site. "//evil.com" and "/\evil.com" are other sites to a browser.
export function safePath(value) {
    if (typeof value !== 'string' || !value.startsWith('/')) return '/';
    const site = config.frontendOrigins[0];
    try {
        const url = new URL(value, site);
        return url.origin === new URL(site).origin ? url.pathname : '/';
    } catch {
        return '/';
    }
}

export default function authRoutes(limits) {
    const router = express.Router();

    router.post('/register', limits.register, wrap(async (req, res) => {
        const email = parseEmail(req.body.email);
        const hash = await bcrypt.hash(parsePassword(req.body.password), 10);
        const { rows: [user] } = await pool.query(
            'INSERT INTO users (email, password_hash) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING RETURNING id', [email, hash]);
        if (!user) throw new HttpError(409, 'This email is already registered');
        await startSession(req, res, user.id);
        if (canSendMail) await requestEmailConfirmation(user.id, email);
        res.status(201).json({ user: { id: user.id, email, emailVerified: false } });
    }));

    router.post('/login', limits.login, wrap(async (req, res) => {
        const email = parseEmail(req.body.email);
        const { rows: [user] } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
        const ok = await bcrypt.compare(String(req.body.password ?? ''), user?.password_hash ?? DUMMY_HASH);
        if (!user?.password_hash || !ok) throw new HttpError(401, 'Incorrect email or password');
        await startSession(req, res, user.id);
        res.json({ user: { id: user.id, email, emailVerified: Boolean(user.email_verified_at) } });
    }));

    router.post('/logout', wrap(async (req, res) => {
        await endSession(req, res);
        res.json({ message: 'Logged out' });
    }));

    // Answers 200 with null for visitors, so a normal page load does not log an error.
    router.get('/me', (req, res) => res.json({ user: req.user }));

    router.get('/google', limits.google, (req, res, next) => {
        if (!googleEnabled) return next(new HttpError(404, 'Google sign-in is not set up on this server'));
        const { url, checks } = beginGoogle();
        const pending = sign('oauth', { ...checks, returnTo: safePath(req.query.returnTo) }, 600);
        res.cookie(OAUTH_COOKIE, pending, { ...cookieOptions, maxAge: 600_000 });
        res.redirect(url);
    });

    // The browser arrives here from Google, so failures go to a page rather than returning JSON.
    router.get('/google/callback', wrap(async (req, res) => {
        const site = config.frontendOrigins[0];
        const pending = verify('oauth', req.cookies[OAUTH_COOKIE]);
        res.clearCookie(OAUTH_COOKIE, cookieOptions); // one attempt, one use
        try {
            if (!googleEnabled || !pending || typeof req.query.state !== 'string' || req.query.state !== pending.state) throw new GoogleError('google_expired');
            if (typeof req.query.code !== 'string') throw new GoogleError('google_cancelled');
            const user = await userForGoogle(await finishGoogle(req.query.code, pending));
            await startSession(req, res, user.id);
            res.redirect(`${site}${user.passwordRemoved ? '/profile?notice=password_removed' : pending.returnTo}`);
        } catch (error) {
            if (!(error instanceof GoogleError)) console.error('Google sign-in failed:', error.message);
            res.redirect(`${site}/login?error=${error instanceof GoogleError ? error.code : 'google_failed'}`);
        }
    }));

    router.post('/send-verification', requireUser, limits.verify, wrap(async (req, res) => {
        if (!canSendMail) throw new HttpError(503, 'This server cannot send emails');
        if (req.user.emailVerified) throw new HttpError(400, 'Your email is already confirmed');
        await requestEmailConfirmation(req.userId, req.user.email);
        res.json({ message: `We sent a link to ${req.user.email}.` });
    }));

    // Must be logged in to the account that asked. Otherwise someone could register with your address
    // and have you confirm their account by clicking the email.
    router.post('/verify-email', requireUser, wrap(async (req, res) => {
        const changedFrom = await withTransaction(async (client) => {
            const { rows: [token] } = await client.query(
                'DELETE FROM email_tokens WHERE token_hash = $1 AND user_id = $2 AND expires_at > now() RETURNING email', [sha256(req.body.token ?? ''), req.userId]);
            if (!token) throw new HttpError(400, 'This link has expired, was already used, or belongs to another account');
            const { rowCount } = await client.query('SELECT 1 FROM users WHERE email = $1 AND id <> $2', [token.email, req.userId]);
            if (rowCount) throw new HttpError(409, 'This email is already in use');
            await client.query('UPDATE users SET email = $1, email_verified_at = now(), reset_token_hash = NULL WHERE id = $2', [token.email, req.userId]);
            return token.email === req.user.email ? null : req.user.email;
        });
        if (changedFrom) sendEmailChanged(changedFrom);
        res.json({ message: 'Email confirmed' });
    }));

    router.post('/forgot-password', limits.reset, wrap(async (req, res) => {
        if (!canSendMail) throw new HttpError(503, 'Password reset by email is not set up on this server');
        const email = parseEmail(req.body.email);
        const token = randomToken();
        const { rowCount } = await pool.query(
            "UPDATE users SET reset_token_hash = $1, reset_token_expires = now() + interval '15 minutes' WHERE email = $2", [sha256(token), email]);
        if (rowCount) sendResetEmail(email, token);
        res.json({ message: 'If that email has an account, a reset link is on its way.' });
    }));

    // The token came by email, so using it proves ownership of the address. If nobody had proved it
    // before, a Google account linked earlier may belong to someone else and is disconnected.
    router.post('/reset-password', limits.reset, wrap(async (req, res) => {
        const hash = await bcrypt.hash(parsePassword(req.body.newPassword), 10);
        await withTransaction(async (client) => {
            const { rows: [user] } = await client.query(`
                UPDATE users SET password_hash = $1, reset_token_hash = NULL, reset_token_expires = NULL,
                    google_sub = CASE WHEN email_verified_at IS NULL THEN NULL ELSE google_sub END,
                    email_verified_at = COALESCE(email_verified_at, now())
                WHERE reset_token_hash = $2 AND reset_token_expires > now() RETURNING id`, [hash, sha256(req.body.token ?? '')]);
            if (!user) throw new HttpError(400, 'This reset link is invalid or has expired');
            await client.query('DELETE FROM sessions WHERE user_id = $1', [user.id]);
            await client.query('DELETE FROM email_tokens WHERE user_id = $1', [user.id]);
        });
        await endSession(req, res);
        res.json({ message: 'Password updated. Please log in.' });
    }));

    return router;
}
