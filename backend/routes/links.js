import express from 'express';
import { features } from '../db/migrate.js';
import pool, { withTransaction } from '../db/pool.js';
import { requireUser } from '../middleware/auth.js';
import { HttpError, wrap } from '../middleware/errors.js';
import { changeAccess, recipientsEnabled, saveRecipient } from '../services/access.js';
import { MAX_RECIPIENTS, parseRecipient } from '../middleware/validate.js';
import { aiEnabled } from '../services/ai.js';
import { canIndex } from '../services/extract.js';
import { kickIndexer } from '../services/indexer.js';
import { deleteLinks } from '../services/links.js';
import { sha256 } from '../services/tokens.js';

const router = express.Router();

router.get('/', requireUser, wrap(async (req, res) => {
    const { rows } = await pool.query(`
        SELECT unique_id, type, LEFT(content, 2000) AS preview, file_name, file_size, expires_at, max_views, is_one_time, view_count, count_by, viewer_count, created_at,
               link_name, password_hash IS NOT NULL AS has_password, restricted,
               (SELECT count(*)::int FROM link_recipients r WHERE r.link_id = links.id) AS recipient_count
               ${features.vector ? ', searchable, index_status, index_error' : ''}
        FROM links WHERE user_id = $1 AND deleted_at IS NULL ORDER BY created_at DESC`, [req.userId]);
    res.json({
        links: rows.map((l) => ({
            uniqueId: l.unique_id, type: l.type, name: l.link_name, preview: l.preview, fileName: l.file_name,
            fileSize: l.file_size === null ? null : Number(l.file_size), expiresAt: l.expires_at, maxViews: l.max_views,
            isOneTime: Boolean(l.is_one_time), hasPassword: l.has_password, viewCount: l.view_count, countBy: l.count_by, viewerCount: l.viewer_count, createdAt: l.created_at,
            restricted: l.restricted, recipientCount: l.recipient_count, searchable: Boolean(l.searchable), indexStatus: l.index_status ?? 'none', indexError: l.index_error ?? null,
            canSearch: aiEnabled() && !l.has_password && !l.is_one_time && canIndex(l),
        })),
    });
}));

// Attaches links made before signing in. The manage token proves the caller created them.
router.put('/claim', requireUser, wrap(async (req, res) => {
    const links = (Array.isArray(req.body.links) ? req.body.links : []).slice(0, 100).filter((l) => l?.id && l?.token);
    const { rowCount } = await pool.query(`
        UPDATE links SET user_id = $1, manage_token_hash = NULL
        FROM unnest($2::text[], $3::text[]) AS claim(id, hash)
        WHERE unique_id = claim.id AND manage_token_hash = claim.hash AND user_id IS NULL AND deleted_at IS NULL`,
    [req.userId, links.map((l) => String(l.id)), links.map((l) => sha256(l.token))]);
    res.json({ claimed: rowCount });
}));

router.put('/:id/searchable', requireUser, wrap(async (req, res) => {
    const enable = req.body.searchable === true;
    if (!features.vector || (enable && !aiEnabled())) throw new HttpError(400, 'Document search is not available on this server');
    await withTransaction(async (client) => {
        const { rows: [link] } = await client.query(
            'SELECT * FROM links WHERE unique_id = $1 AND user_id = $2 AND deleted_at IS NULL FOR UPDATE', [req.params.id, req.userId]);
        if (!link) throw new HttpError(404, 'Link not found');
        if (enable && (link.password_hash || link.is_one_time || !canIndex(link))) throw new HttpError(400, 'This link cannot be made searchable');
        if (enable && link.type === 'file' && !link.storage_key) throw new HttpError(400, 'Upload this file again to make it searchable');
        await client.query('DELETE FROM document_chunks WHERE link_id = $1', [link.id]);
        await client.query(`
            UPDATE links SET searchable = $2, index_status = $3, index_error = NULL, index_attempts = 0, index_run_after = now() WHERE id = $1`,
        [link.id, enable, enable ? 'pending' : 'none']);
    });
    if (enable) kickIndexer();
    res.json({ searchable: enable, indexStatus: enable ? 'pending' : 'none' });
}));

router.get('/:id/access', requireUser, wrap(async (req, res) => {
    const { rows: [l] } = await pool.query(
        'SELECT * FROM links WHERE unique_id = $1 AND user_id = $2 AND deleted_at IS NULL AND expires_at > now()', [req.params.id, req.userId]);
    if (!l) throw new HttpError(404, 'Link not found');
    const { rows } = await pool.query('SELECT * FROM link_recipients WHERE link_id = $1 ORDER BY email', [l.id]);
    res.json({
        name: l.link_name || l.file_name || 'Text', restricted: l.restricted, isOneTime: Boolean(l.is_one_time),
        expiresAt: l.expires_at, maxViews: l.max_views, viewCount: l.view_count, countBy: l.count_by, viewerCount: l.viewer_count,
        recipients: rows.map((r) => ({
            id: r.id, email: r.email, maxViews: r.max_views, viewCount: r.view_count, expiresAt: r.expires_at, lastViewedAt: r.last_viewed_at,
        })),
    });
}));

router.put('/:id/access', requireUser, wrap(async (req, res) => {
    const restricted = req.body.restricted;
    if (typeof restricted !== 'boolean') throw new HttpError(400, 'Choose who can open this link');
    if (restricted && !recipientsEnabled) throw new HttpError(400, 'Sharing with specific people is not set up on this server');
    await changeAccess(req.params.id, req.userId, async (client, link) => {
        // v1 files have a permanent public address, so a list of people would not protect them.
        if (restricted && link.file_url) throw new HttpError(400, 'Upload this file again to share it with specific people');
        await client.query('UPDATE links SET restricted = $2 WHERE id = $1', [link.id, restricted]);
    });
    res.json({ restricted });
}));

// Adds a person, or changes the limits of someone already listed. Views they used stay counted.
router.post('/:id/recipients', requireUser, wrap(async (req, res) => {
    await changeAccess(req.params.id, req.userId, async (client, link) => {
        const recipient = parseRecipient(req.body, link.expires_at);
        if (recipient.email === req.user.email) throw new HttpError(400, 'You always have access to your own links');
        await saveRecipient(client, link.id, recipient);
        const { rows: [{ n }] } = await client.query('SELECT count(*)::int AS n FROM link_recipients WHERE link_id = $1', [link.id]);
        if (n > MAX_RECIPIENTS) throw new HttpError(400, `A link can be shared with at most ${MAX_RECIPIENTS} people`);
    });
    res.status(201).json({ message: 'Saved' });
}));

router.delete('/:id/recipients/:recipientId', requireUser, wrap(async (req, res) => {
    if (!/^\d{1,15}$/.test(req.params.recipientId)) throw new HttpError(404, 'Person not found');
    await changeAccess(req.params.id, req.userId, async (client, link) => {
        const { rowCount } = await client.query('DELETE FROM link_recipients WHERE id = $1 AND link_id = $2', [req.params.recipientId, link.id]);
        if (!rowCount) throw new HttpError(404, 'Person not found');
    });
    res.json({ message: 'Removed' });
}));

router.delete('/:id', wrap(async (req, res) => {
    const { rows: [link] } = await pool.query('SELECT id, user_id, manage_token_hash FROM links WHERE unique_id = $1 AND deleted_at IS NULL', [req.params.id]);
    if (!link) throw new HttpError(404, 'Link not found');
    const token = req.get('x-manage-token');
    const allowed = link.user_id !== null ? link.user_id === req.userId : Boolean(token) && sha256(token) === link.manage_token_hash;
    if (!allowed) throw new HttpError(403, 'Only the person who created this link can delete it');
    await withTransaction((client) => deleteLinks(client, [link.id]));
    res.json({ message: 'Link deleted' });
}));

export default router;
