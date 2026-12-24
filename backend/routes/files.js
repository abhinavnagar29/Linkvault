import express from 'express';
import { HttpError, wrap } from '../middleware/errors.js';
import storage from '../services/storage.js';
import { readFileToken } from '../services/tokens.js';

// Serves files for the local-disk driver only. With Cloudinary, downloads go straight to its signed URLs.
const router = express.Router();
router.get('/:token', wrap(async (req, res) => {
    const file = readFileToken(req.params.token);
    if (!file) throw new HttpError(403, 'This download link has expired');
    const data = await storage.get(file.key).catch(() => { throw new HttpError(404, 'File not found'); });
    res.attachment(file.name).type('application/octet-stream').send(data);
}));
export default router;
