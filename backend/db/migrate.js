import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pool from './pool.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../migrations');

// Set by migrate(). Without pgvector the app still runs, with document Q&A switched off.
export const features = { vector: false };

// Everything runs in one transaction, so a failed upgrade leaves the database exactly as it was. The lock
// lets only one of two instances migrate during a deploy. It belongs to the transaction, not the session,
// because behind a connection pooler (Neon, Supabase) a session lock could be left held forever.
export async function migrate(db = pool) {
    const client = await db.connect();
    let broken = false;
    let current = 'setup';
    try {
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock(727001)');
        await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
            name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
        const done = new Set((await client.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
        const { rows: ext } = await client.query("SELECT 1 FROM pg_available_extensions WHERE name = 'vector'");
        const applied = [];

        for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
            if (done.has(file)) continue;
            if (file.includes('vector') && ext.length === 0) {
                console.warn('pgvector is not available on this database: document Q&A is disabled.');
                continue;
            }
            current = file;
            await client.query(fs.readFileSync(path.join(dir, file), 'utf8'));
            await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
            applied.push(file);
        }
        const { rows } = await client.query("SELECT to_regclass('document_chunks') IS NOT NULL AS ok");
        await client.query('COMMIT');
        features.vector = rows[0].ok;
        if (applied.length) console.log(`Applied migrations: ${applied.join(', ')}`);
    } catch (error) {
        await client.query('ROLLBACK').catch(() => { broken = true; });
        throw new Error(`Migration failed at ${current}, and nothing was changed: ${error.message}`, { cause: error });
    } finally {
        client.release(broken);
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    migrate().then(() => pool.end()).catch((e) => { console.error(e.message); process.exit(1); });
}
