import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import config from './config/env.js';
import pool from './db/pool.js';
import { loadUser } from './middleware/auth.js';
import { errorHandler, wrap } from './middleware/errors.js';
import { createLimits, sameOriginOnly } from './middleware/security.js';
import askRoutes from './routes/ask.js';
import authRoutes from './routes/auth.js';
import contentRoutes from './routes/content.js';
import fileRoutes from './routes/files.js';
import linkRoutes from './routes/links.js';
import profileRoutes from './routes/profile.js';
import uploadRoutes from './routes/upload.js';
import { aiEnabled } from './services/ai.js';
import { recipientsEnabled } from './services/access.js';
import { googleEnabled } from './services/google.js';
import { canSendMail, mailEnabled } from './services/mailer.js';
import storage from './services/storage.js';

export function createApp() {
    const app = express();
    const limits = createLimits();

    app.use(helmet());
    app.get('/health', (req, res) => res.json({ status: 'ok' }));
    app.get('/health/ready', wrap(async (req, res) => {
        await pool.query('SELECT 1');
        res.json({ status: 'ready', storage: storage?.name ?? 'none', documentSearch: aiEnabled(), email: mailEnabled, google: googleEnabled, recipients: recipientsEnabled });
    }));

    const api = express.Router();
    // Vercel can cache proxied responses. Nothing here may be shared between users.
    api.use((req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
    api.use(sameOriginOnly, cookieParser(), express.json({ limit: '100kb' }));
    api.use((req, res, next) => { req.body ??= {}; next(); });
    api.get('/config', (req, res) => res.json({
        maxFileSize: config.maxFileSize,
        fileUploads: Boolean(storage),
        documentSearch: aiEnabled(),
        emails: canSendMail,
        google: googleEnabled,
        recipients: recipientsEnabled,
    }));
    api.use(loadUser);
    api.use('/auth', authRoutes(limits));
    api.use('/upload', uploadRoutes(limits));
    api.use('/content', contentRoutes(limits));
    api.use('/links', linkRoutes);
    api.use('/profile', profileRoutes(limits));
    api.use('/ask', askRoutes(limits));
    if (storage?.name === 'local') api.use('/files', fileRoutes);
    app.use('/api', api);

    app.use((req, res) => res.status(404).json({ error: 'Not found' }));
    app.use(errorHandler);
    return app;
}
