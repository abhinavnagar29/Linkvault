import pool, { withTransaction } from '../db/pool.js';
import { aiEnabled, embedDocuments } from './ai.js';
import { chunkPages } from './chunk.js';
import { extractPages, PermanentError } from './extract.js';
import { toVector } from './search.js';
import storage from './storage.js';

const MAX_ATTEMPTS = 3;
const MAX_CHUNKS = 600; // roughly 200 dense pages

// Postgres is the queue. SKIP LOCKED gives each job to one worker, and a job whose worker died is
// picked up again after five minutes.
async function claim() {
    await pool.query(`
        UPDATE links SET index_status = 'failed', index_error = 'Indexing kept stopping before it finished'
        WHERE index_status = 'processing' AND index_attempts >= $1 AND index_locked_at < now() - interval '5 minutes'`, [MAX_ATTEMPTS]);
    const { rows } = await pool.query(`
        UPDATE links SET index_status = 'processing', index_locked_at = now(), index_attempts = index_attempts + 1
        WHERE id = (
            SELECT id FROM links
            WHERE searchable AND deleted_at IS NULL AND expires_at > now() AND index_attempts < $1
              AND ((index_status = 'pending' AND index_run_after <= now())
                OR (index_status = 'processing' AND index_locked_at < now() - interval '5 minutes'))
            ORDER BY index_run_after LIMIT 1 FOR UPDATE SKIP LOCKED)
        RETURNING *`, [MAX_ATTEMPTS]);
    return rows[0];
}

async function buildChunks(link) {
    const pages = link.type === 'text' ? [{ page: null, text: link.content }] : await extractPages(link.file_name, await storage.get(link.storage_key));
    const chunks = chunkPages(pages);
    if (chunks.length === 0) throw new PermanentError('No readable text found. Scanned documents are not supported.');
    if (chunks.length > MAX_CHUNKS) throw new PermanentError('This document is too long to search');
    const vectors = await embedDocuments(link.link_name || link.file_name, chunks.map((c) => c.content));
    return chunks.map((c, i) => ({ ...c, vector: vectors[i] }));
}

async function save(link, chunks) {
    await withTransaction(async (client) => {
        // Embedding takes seconds. If the link was deleted or opted out meanwhile, store nothing.
        const { rows } = await client.query(`
            SELECT 1 FROM links WHERE id = $1 AND searchable AND deleted_at IS NULL AND expires_at > now()
              AND index_status = 'processing' AND index_attempts = $2 FOR UPDATE`, [link.id, link.index_attempts]);
        if (rows.length === 0) return;
        await client.query('DELETE FROM document_chunks WHERE link_id = $1', [link.id]);
        await client.query(`
            INSERT INTO document_chunks (link_id, ordinal, page, content, embedding)
            SELECT $1, t.ordinal, t.page, t.content, t.embedding::vector
            FROM unnest($2::int[], $3::int[], $4::text[], $5::text[]) AS t(ordinal, page, content, embedding)`,
        [link.id, chunks.map((_, i) => i), chunks.map((c) => c.page), chunks.map((c) => c.content), chunks.map((c) => toVector(c.vector))]);
        await client.query("UPDATE links SET index_status = 'ready', index_error = NULL WHERE id = $1", [link.id]);
    });
}

export async function runOneJob() {
    const link = await claim();
    if (!link) return false;
    try {
        await save(link, await buildChunks(link));
    } catch (error) {
        const final = error instanceof PermanentError || link.index_attempts >= MAX_ATTEMPTS;
        console.error(`Indexing link ${link.id} failed (attempt ${link.index_attempts}):`, error.message);
        await pool.query(`
            UPDATE links SET index_status = $2, index_error = $3, index_run_after = now() + $4 * interval '1 second'
            WHERE id = $1 AND index_status = 'processing' AND index_attempts = $5`,
        [link.id, final ? 'failed' : 'pending', error instanceof PermanentError ? error.message : 'The AI service was unavailable', 20 * link.index_attempts, link.index_attempts]);
        if (!final) setTimeout(kickIndexer, 20_000 * link.index_attempts + 500).unref();
    }
    return true;
}

let running = null;
let again = false;

// Runs when there is work instead of polling, which lets a free database go to sleep.
export function kickIndexer() {
    if (!aiEnabled()) return Promise.resolve();
    if (running) { again = true; return running; }
    running = (async () => {
        do {
            again = false;
            while (await runOneJob());
        } while (again);
    })().catch((error) => console.error('Indexer stopped:', error.message)).finally(() => { running = null; });
    return running;
}
