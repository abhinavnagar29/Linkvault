import express from 'express';
import bcrypt from 'bcrypt';
import pool, { withTransaction } from '../db/pool.js';
import { requireUser } from '../middleware/auth.js';
import { HttpError, wrap } from '../middleware/errors.js';
import { parseEmail, parsePassword } from '../middleware/validate.js';
import { confirmIdentity, requestEmailConfirmation } from '../services/accounts.js';
import { canSendMail } from '../services/mailer.js';

export default function profileRoutes(limits) {
    const router = express.Router();
    router.use(requireUser);

    router.get('/', wrap(async (req, res) => {
        const { rows: [u] } = await pool.query('SELECT * FROM users WHERE id = $1', [req.userId]);
        const { rows: sessions } = await pool.query(
            'SELECT id, user_agent, last_seen_at FROM sessions WHERE user_id = $1 AND expires_at > now() ORDER BY last_seen_at DESC', [req.userId]);
        res.json({
            email: u.email, createdAt: u.created_at, emailVerified: Boolean(u.email_verified_at),
            hasPassword: Boolean(u.password_hash), hasGoogle: Boolean(u.google_sub),
            sessions: sessions.map((s) => ({ id: s.id, userAgent: s.user_agent, lastSeenAt: s.last_seen_at, current: s.id === req.session.id })),
        });
    }));

    // The new address takes effect only once it is confirmed, so a typo cannot lock the owner out.
    router.put('/email', limits.verify, wrap(async (req, res) => {
        if (!canSendMail) throw new HttpError(503, 'This server cannot send emails, so the address cannot be changed');
        const email = parseEmail(req.body.email);
        await confirmIdentity(req);
        const { rowCount } = await pool.query('SELECT 1 FROM users WHERE email = $1', [email]);
        if (rowCount) throw new HttpError(409, 'This email is already in use');
        await requestEmailConfirmation(req.userId, email);
        res.json({ message: `Open the link we sent to ${email} to finish the change.` });
    }));

    router.put('/password', wrap(async (req, res) => {
        const next = parsePassword(req.body.newPassword, { label: 'New password' });
        await confirmIdentity(req);
        const hash = await bcrypt.hash(next, 10);
        await withTransaction(async (client) => {
            await client.query('UPDATE users SET password_hash = $1, reset_token_hash = NULL WHERE id = $2', [hash, req.userId]);
            await client.query('DELETE FROM sessions WHERE user_id = $1 AND id <> $2', [req.userId, req.session.id]);
        });
        res.json({ message: 'Password changed' });
    }));

    router.delete('/sessions', wrap(async (req, res) => {
        const { rowCount } = await pool.query('DELETE FROM sessions WHERE user_id = $1 AND id <> $2', [req.userId, req.session.id]);
        res.json({ ended: rowCount });
    }));

    return router;
}
