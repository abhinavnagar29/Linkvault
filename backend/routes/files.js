import express from 'express';
import { HttpError, wrap } from '../middleware/errors.js';
import storage from '../services/storage.js';
import { readFileToken } from '../services/tokens.js';

// The token in the address is the permission: it names one file and expires after a few minutes.
const router = express.Router();
router.get('/:token', wrap(async (req, res) => {
    const file = readFileToken(req.params.token);
    if (!file) throw new HttpError(403, 'This download link has expired');
    const data = await storage.get(file.key).catch((error) => {
        console.error('Download failed:', error.message);
        throw new HttpError(503, 'The file could not be fetched. Please try again.');
    });
    res.attachment(file.name).type('application/octet-stream').send(data);
}));
export default router;
