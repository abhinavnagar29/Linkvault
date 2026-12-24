import pg from 'pg';
import config from '../config/env.js';

const ssl = { verify: { rejectUnauthorized: true }, 'no-verify': { rejectUnauthorized: false }, off: false };

// pg lets sslmode in the URL override the ssl option, which would silently ignore DATABASE_SSL.
const connectionString = (url) => url.replace(/([?&])sslmode=[^&]*&?/, '$1').replace(/[?&]$/, '');

// DATABASE_URL=pglite:.data runs an embedded Postgres with pgvector, so local development needs no install.
async function embedded(dataDir) {
    const { createPgConfig } = await import('@electric-sql/pglite/node-postgres');
    const { vector } = await import('@electric-sql/pglite-pgvector');
    return { ...createPgConfig(dataDir, { extensions: { vector } }), max: 1 };
}

const pool = new pg.Pool(!config.isProduction && config.databaseUrl.startsWith('pglite:')
    ? await embedded(config.databaseUrl.slice('pglite:'.length))
    : { connectionString: connectionString(config.databaseUrl), ssl: ssl[config.databaseSsl] ?? false, max: 10, connectionTimeoutMillis: 15_000 });

// Hosted databases close idle connections. The pool replaces them, so this must not end the process.
pool.on('error', (err) => console.error('Idle database connection dropped:', err.message));

// The timeouts matter because transactions hold locks. Without them, one stalled request would leave
// everyone else waiting for the same link forever.
const BEGIN = "BEGIN; SET LOCAL lock_timeout = '5s'; SET LOCAL idle_in_transaction_session_timeout = '15s'";

export async function withTransaction(fn) {
    const client = await pool.connect();
    let broken = false;
    try {
        await client.query(BEGIN);
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
    } catch (error) {
        await client.query('ROLLBACK').catch(() => { broken = true; }); // never reuse a connection in an unknown state
        throw error;
    } finally {
        client.release(broken);
    }
}

export default pool;
