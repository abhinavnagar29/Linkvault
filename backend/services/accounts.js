import bcrypt from 'bcrypt';
import pool from '../db/pool.js';
import { HttpError } from '../middleware/errors.js';
import { sendVerifyEmail } from './mailer.js';
import { randomToken, sha256 } from './tokens.js';

// A new request replaces the old one, so only the latest email works.
export async function requestEmailConfirmation(userId, email) {
    const token = randomToken();
    await pool.query(`
        INSERT INTO email_tokens (user_id, token_hash, email, expires_at) VALUES ($1, $2, $3, now() + interval '24 hours')
        ON CONFLICT (user_id) DO UPDATE SET token_hash = excluded.token_hash, email = excluded.email, expires_at = excluded.expires_at`,
    [userId, sha256(token), email]);
    sendVerifyEmail(email, token);
}

// Asked before a change that could lock the owner out. An open, unattended browser is not enough.
export async function confirmIdentity(req) {
    const { rows: [user] } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.userId]);
    if (user.password_hash) {
        if (!(await bcrypt.compare(String(req.body.currentPassword ?? ''), user.password_hash))) throw new HttpError(403, 'Current password is incorrect');
    } else if (Date.now() - req.session.createdAt > 10 * 60 * 1000) {
        throw new HttpError(403, 'For your security, log out, log in with Google again, and retry within 10 minutes');
    }
}
