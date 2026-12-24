import multer from 'multer';
import config from '../config/env.js';

export class HttpError extends Error {
    constructor(status, message, extra = {}) {
        super(message);
        this.status = status;
        this.extra = extra;
    }
}

export const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

export function errorHandler(err, req, res, next) {
    if (res.headersSent) return next(err);
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...err.extra });
    if (err instanceof multer.MulterError) {
        const tooBig = err.code === 'LIMIT_FILE_SIZE';
        const mb = Math.floor(config.maxFileSize / 1024 / 1024);
        return res.status(tooBig ? 413 : 400).json({ error: tooBig ? `File too large. The limit is ${mb} MB` : 'Invalid upload' });
    }
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large' });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
    // Nothing was counted or changed, so trying again is safe: a lock wait or the connection pool timed out.
    if (err.code === '55P03' || /timeout exceeded when trying to connect/.test(err.message)) {
        return res.status(503).set('Retry-After', '2').json({ error: 'The server is busy. Please try again in a moment.' });
    }
    console.error(`${req.method} ${req.baseUrl}${req.route?.path ?? ''} failed:`, err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
}
