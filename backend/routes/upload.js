import express from 'express';
import multer from 'multer';
import bcrypt from 'bcrypt';
import { nanoid } from 'nanoid';
import config from '../config/env.js';
import { withTransaction } from '../db/pool.js';
import { HttpError, wrap } from '../middleware/errors.js';
import { parseUpload } from '../middleware/validate.js';
import { recipientsEnabled, saveRecipient } from '../services/access.js';
import { aiEnabled } from '../services/ai.js';
import { canIndex } from '../services/extract.js';
import { kickIndexer } from '../services/indexer.js';
import storage, { storageKey } from '../services/storage.js';
import { randomToken, sha256 } from '../services/tokens.js';

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.maxFileSize, files: 1, fields: 20, fieldSize: 4 * 1024 * 1024 },
});

function checkSearchable(input, userId, fileName) {
    if (!aiEnabled()) throw new HttpError(400, 'Document search is not available on this server');
    if (!userId) throw new HttpError(400, 'Log in to make a document searchable');
    if (input.password || input.isOneTime) throw new HttpError(400, 'Password-protected and one-time links are never sent to the AI service, so they cannot be searchable');
    if (!canIndex({ type: input.type, file_name: fileName })) throw new HttpError(400, 'Only text, PDF and Word files can be searchable');
}

export default function uploadRoutes(limits) {
    const router = express.Router();
    router.post('/', limits.upload, upload.single('file'), wrap(async (req, res) => {
        const input = parseUpload(req.body, req.file);
        // Multipart names arrive as latin1. Decoding them keeps names such as "रिपोर्ट.pdf" intact.
        const fileName = input.type === 'file' ? Buffer.from(req.file.originalname, 'latin1').toString('utf8').slice(0, 255) : null;
        if (input.searchable) checkSearchable(input, req.userId, fileName);

        if (input.restricted) {
            if (!recipientsEnabled) throw new HttpError(400, 'Sharing with specific people is not set up on this server');
            if (!req.user) throw new HttpError(401, 'Log in to share with specific people');
            if (input.recipients.some((r) => r.email === req.user.email)) throw new HttpError(400, 'You always have access, so leave yourself out of the list');
        }

        if (input.countBy === 'accounts' && !recipientsEnabled) throw new HttpError(400, 'Counting accounts is not set up on this server');

        let key = null;
        if (input.type === 'file') {
            if (!storage) throw new HttpError(503, 'File uploads are not set up on this server. You can still share text.');
            key = storageKey(fileName);
            await storage.put(key, req.file.buffer);
        }

        const manageToken = req.userId ? null : randomToken();
        const values = {
            unique_id: nanoid(10), type: input.type, content: input.content, storage_key: key, file_name: fileName,
            file_size: req.file?.size ?? null, file_type: req.file?.mimetype?.slice(0, 100) ?? null,
            password_hash: input.password ? await bcrypt.hash(input.password, 10) : null,
            expires_at: input.expiresAt, max_views: input.maxViews, count_by: input.countBy, is_one_time: input.isOneTime,
            user_id: req.userId ?? null, link_name: input.linkName, restricted: input.restricted, manage_token_hash: manageToken && sha256(manageToken),
            ...(input.searchable && { searchable: true, index_status: 'pending' }),
        };
        const columns = Object.keys(values);
        try {
            await withTransaction(async (client) => {
                const { rows: [link] } = await client.query(`INSERT INTO links (${columns.join(', ')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, Object.values(values));
                for (const recipient of input.recipients) await saveRecipient(client, link.id, recipient);
            });
        } catch (error) {
            if (key) await storage.remove(key).catch(() => {});
            throw error;
        }
        if (input.searchable) kickIndexer();
        res.status(201).json({ uniqueId: values.unique_id, expiresAt: input.expiresAt, manageToken });
    }));
    return router;
}
