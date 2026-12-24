import config from '../config/env.js';
import pool from '../db/pool.js';
import { sign, verify } from './tokens.js';

const WEEK = 7 * 24 * 60 * 60;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// Browsers accept a __Host- cookie only over HTTPS and from this exact host, so a sibling subdomain
// cannot plant one. Local development has no HTTPS and uses a plain name.
export const cookieName = (name) => (config.isProduction ? `__Host-${name}` : name);
export const cookieOptions = { httpOnly: true, secure: config.isProduction, sameSite: 'lax', path: '/' };

const sessionId = (req) => {
    const id = verify('session', req.cookies?.[cookieName('session')])?.sid;
    return UUID.test(id ?? '') ? id : null;
};

// The signature rejects forged tokens without a database call. The row lets a login be cancelled.
export async function startSession(req, res, userId) {
    const previous = sessionId(req);
    if (previous) await pool.query('DELETE FROM sessions WHERE id = $1', [previous]);
    const { rows } = await pool.query(
        "INSERT INTO sessions (user_id, user_agent, expires_at) VALUES ($1, $2, now() + $3 * interval '1 second') RETURNING id",
        [userId, (req.get('user-agent') ?? '').slice(0, 300), WEEK]);
    res.cookie(cookieName('session'), sign('session', { sid: rows[0].id }, WEEK), { ...cookieOptions, maxAge: WEEK * 1000 });
}

export async function endSession(req, res) {
    const id = sessionId(req);
    if (id) await pool.query('DELETE FROM sessions WHERE id = $1', [id]);
    res.clearCookie(cookieName('session'), cookieOptions);
}

export async function findSession(req) {
    const id = sessionId(req);
    if (!id) return null;
    const { rows: [s] } = await pool.query(`
        SELECT s.id, s.created_at, s.last_seen_at, u.id AS user_id, u.email, u.email_verified_at IS NOT NULL AS email_verified
        FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = $1 AND s.expires_at > now()`, [id]);
    if (!s) return null;
    if (Date.now() - s.last_seen_at > 60 * 60 * 1000) await pool.query('UPDATE sessions SET last_seen_at = now() WHERE id = $1', [id]);
    return { id, createdAt: s.created_at, user: { id: s.user_id, email: s.email, emailVerified: s.email_verified } };
}
