import express from 'express';
import bcrypt from 'bcrypt';
import { HttpError, wrap } from '../middleware/errors.js';
import { checkAccess, claimView, findLink, isOwner } from '../services/access.js';
import storage, { downloadUrl } from '../services/storage.js';
import { countsAccounts, findVisitor, rememberVisitor } from '../services/visitors.js';

// How much is left of a limit, or null when there is none.
const left = (limit, used) => (limit == null ? null : Math.max(0, limit - used));
const fewest = (...values) => values.filter((v) => v !== null).sort((a, b) => a - b)[0] ?? null;

export default function contentRoutes(limits) {
    const router = express.Router();

    // Access is settled before the password limiter, so someone who was not invited can neither guess
    // the password nor use up the attempts of people who were.
    const loadLink = wrap(async (req, res, next) => {
        req.link = await findLink(req.params.id);
        req.visitor = findVisitor(req);
        Object.assign(req, await checkAccess(req.link, req.user, req.visitor));
        next();
    });

    // Describes the link without using up a view, so the page can warn before a limited link is spent.
    router.get('/:id', loadLink, (req, res) => {
        const { link, recipient, returning } = req;
        const owner = isOwner(link, req.user);
        const locked = Boolean(link.password_hash) && !owner;
        const people = link.count_by !== 'opens';
        if (people && !owner && !countsAccounts(link)) rememberVisitor(req, res);
        const own = left(recipient?.max_views, recipient?.view_count);
        res.json({
            type: link.type,
            name: locked ? null : link.link_name || link.file_name,
            requiresPassword: locked,
            isOneTime: Boolean(link.is_one_time),
            isOwner: owner,
            restricted: link.restricted,
            viewsLeft: people ? own : fewest(own, left(link.max_views, link.view_count)),
            // Places for new people. Someone who already has one is not using up another.
            placesLeft: people && !returning ? left(link.max_views, link.viewer_count) : null,
            expiresAt: recipient?.expires_at ?? link.expires_at,
        });
    });

    // POST because it changes state, and because a password must never appear in a URL or access log.
    router.post('/:id/open', loadLink, limits.unlock, wrap(async (req, res) => {
        let { link } = req;
        const owner = isOwner(link, req.user);
        if (!owner) {
            if (link.password_hash && !(await bcrypt.compare(String(req.body.password ?? ''), link.password_hash))) {
                throw new HttpError(401, req.body.password ? 'Incorrect password' : 'Password required', { requiresPassword: true });
            }
            if (link.type === 'file' && link.storage_key && !storage) throw new HttpError(503, 'File storage is not available right now');
            link = await claimView(link.id, req.user, req.visitor);
        }

        const body = {
            type: link.type, name: link.link_name || link.file_name, isOneTime: Boolean(link.is_one_time), isOwner: owner,
            viewCount: link.view_count, viewerCount: link.count_by === 'opens' ? null : link.viewer_count, expiresAt: req.recipient?.expires_at ?? link.expires_at,
        };
        if (link.type === 'text') return res.json({ ...body, content: link.content });
        res.json({
            ...body, fileName: link.file_name, fileSize: Number(link.file_size), fileType: link.file_type, downloadCount: link.download_count,
            fileUrl: link.storage_key ? downloadUrl(link.storage_key, link.file_name) : link.file_url,
        });
    }));

    return router;
}
