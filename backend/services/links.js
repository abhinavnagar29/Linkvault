import pool from '../db/pool.js';
import { features } from '../db/migrate.js';
import storage, { legacyPublicId } from './storage.js';

// Removes everything readable at once: the text, and the passages and embeddings made from it.
// The stored file goes in sweep(), after signed URLs already handed out have expired.
// Recipients' addresses and the record of who opened it go too.
export async function deleteLinks(client, ids) {
    if (ids.length === 0) return;
    await client.query('UPDATE links SET deleted_at = COALESCE(deleted_at, now()), content = NULL WHERE id = ANY($1)', [ids]);
    await client.query('DELETE FROM link_recipients WHERE link_id = ANY($1)', [ids]);
    await client.query('DELETE FROM link_viewers WHERE link_id = ANY($1)', [ids]);
    if (features.vector) await client.query('DELETE FROM document_chunks WHERE link_id = ANY($1)', [ids]);
}

export async function sweep(db = pool) {
    const { rows: expired } = await db.query('SELECT id FROM links WHERE deleted_at IS NULL AND expires_at <= now()');
    await deleteLinks(db, expired.map((r) => r.id));
    await db.query('DELETE FROM sessions WHERE expires_at <= now()');
    await db.query('DELETE FROM email_tokens WHERE expires_at <= now()');

    // A failed delete keeps its key, so a later sweep tries again. Random order stops files that keep
    // failing from blocking the rest.
    const { rows: files } = await db.query(`
        SELECT id, storage_key, file_url FROM links
        WHERE deleted_at < now() - interval '10 minutes' AND (storage_key IS NOT NULL OR file_url IS NOT NULL)
        ORDER BY random() LIMIT 100`);
    let removed = 0;
    for (const file of storage ? files : []) {
        try {
            if (file.storage_key) await storage.remove(file.storage_key);
            else if (storage.name === 'cloudinary' && legacyPublicId(file.file_url)) await storage.remove(legacyPublicId(file.file_url), 'upload');
            else continue;
            await db.query('UPDATE links SET storage_key = NULL, file_url = NULL WHERE id = $1', [file.id]);
            removed += 1;
        } catch (error) {
            console.error(`Could not remove the file of link ${file.id}, will retry:`, error.message);
        }
    }
    return { expired: expired.length, filesRemoved: removed };
}
