import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pool from './pool.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../migrations');

// Set by migrate(). Without pgvector the app still runs, with document Q&A switched off.
export const features = { vector: false };

export async function migrate(db = pool) {
    const client = await db.connect();
    try {
        // Two instances can start at once during a deploy; the lock lets only one migrate.
        await client.query('SELECT pg_advisory_lock(727001)');
        await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
            name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
        const done = new Set((await client.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
        const { rows: ext } = await client.query("SELECT 1 FROM pg_available_extensions WHERE name = 'vector'");

        for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
            if (done.has(file)) continue;
            if (file.includes('vector') && ext.length === 0) {
                console.warn('pgvector is not available on this database: document Q&A is disabled.');
                continue;
            }
            await client.query('BEGIN');
            try {
                await client.query(fs.readFileSync(path.join(dir, file), 'utf8'));
                await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
                await client.query('COMMIT');
                console.log(`Applied migration ${file}`);
            } catch (error) {
                await client.query('ROLLBACK');
                throw new Error(`Migration ${file} failed: ${error.message}`);
            }
        }
        const { rows } = await client.query("SELECT to_regclass('document_chunks') IS NOT NULL AS ok");
        features.vector = rows[0].ok;
    } finally {
        await client.query('SELECT pg_advisory_unlock(727001)').catch(() => {});
        client.release();
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    migrate().then(() => pool.end()).catch((e) => { console.error(e.message); process.exit(1); });
}
