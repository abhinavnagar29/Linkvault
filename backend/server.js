import { createApp } from './app.js';
import config, { assertConfig } from './config/env.js';
import { migrate } from './db/migrate.js';
import pool from './db/pool.js';
import { aiEnabled } from './services/ai.js';
import { kickIndexer } from './services/indexer.js';
import { sweep } from './services/links.js';
import storage from './services/storage.js';

const TEN_MINUTES = 10 * 60 * 1000;

// Expiry is enforced on every read, so this only reclaims space. It also resumes interrupted indexing.
const maintain = () => sweep()
    .then(({ expired, filesRemoved }) => { if (expired || filesRemoved) console.log(`Cleanup: ${expired} expired, ${filesRemoved} files removed`); })
    .then(kickIndexer)
    .catch((error) => console.error('Cleanup failed:', error.message));

async function start() {
    assertConfig();
    await migrate();
    const server = createApp().listen(config.port, () => {
        console.log(`LinkVault API on port ${config.port} | storage: ${storage?.name ?? 'none'} | document search: ${aiEnabled() ? 'on' : 'off'}`);
    });
    maintain();
    const timer = setInterval(maintain, TEN_MINUTES);

    const stop = () => {
        clearInterval(timer);
        server.close(() => pool.end().finally(() => process.exit(0)));
        setTimeout(() => process.exit(1), 10_000).unref();
    };
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
}

start().catch((error) => {
    console.error('Could not start:', error.message || error.code || error);
    if (/certificate/i.test(error.message)) console.error('If this database uses a self-signed certificate (Render Postgres does), set DATABASE_SSL=no-verify.');
    process.exit(1);
});
