import pool from '../db/pool.js';

export const toVector = (values) => `[${values.join(',')}]`;

// Access is decided inside the query, before ranking: a passage the user may not read is never a
// candidate, and an expired link stops matching at that instant, even before cleanup removes it.
const ALLOWED = `
    SELECT c.id, c.link_id, c.page, c.content, c.embedding, c.tsv, l.unique_id, COALESCE(l.link_name, l.file_name, 'Text') AS title
    FROM document_chunks c JOIN links l ON l.id = c.link_id
    WHERE l.user_id = $1 AND l.searchable AND l.deleted_at IS NULL AND l.expires_at > now()`;

// Meaning-based and keyword search fail differently (paraphrases vs exact codes and names), so both
// run and are merged with reciprocal rank fusion, which needs no tuning between the two score scales.
export async function hybridSearch({ userId, question, embedding, limit = 6 }, db = pool) {
    const { rows } = await db.query(`
        WITH allowed AS MATERIALIZED (${ALLOWED}),
        words AS (SELECT replace(plainto_tsquery('english', $2)::text, '&', '|')::tsquery AS q),
        by_meaning AS (
            SELECT id, row_number() OVER (ORDER BY embedding <=> $3::vector, id) AS rank
            FROM allowed ORDER BY rank LIMIT 20),
        by_words AS (
            SELECT id, row_number() OVER (ORDER BY ts_rank_cd(tsv, q) DESC, id) AS rank
            FROM allowed, words WHERE tsv @@ q ORDER BY rank LIMIT 20)
        SELECT a.unique_id, a.title, a.page, a.content,
               COALESCE(1.0 / (60 + m.rank), 0) + COALESCE(1.0 / (60 + w.rank), 0) AS score
        FROM allowed a LEFT JOIN by_meaning m USING (id) LEFT JOIN by_words w USING (id)
        WHERE m.id IS NOT NULL OR w.id IS NOT NULL
        ORDER BY score DESC, a.id LIMIT $4`, [userId, question, toVector(embedding), limit]);
    return rows;
}
