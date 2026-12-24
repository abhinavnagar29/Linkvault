import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, it } from 'node:test';
import { browser, setup } from './helpers.js';

// The live database was created by v1 and has data in it, so the upgrade path matters as much as a fresh start.
const v1 = `${fs.readFileSync(new URL('./v1_schema.sql', import.meta.url), 'utf8')}
SET TIME ZONE 'UTC';
INSERT INTO users (email, password_hash, reset_token, reset_token_expires) VALUES ('Old@Example.com', 'x', 'plain-token', now() + interval '1 hour');
INSERT INTO links (unique_id, type, content, expires_at, user_id) VALUES ('oldtext001', 'text', 'still here', now() + interval '1 hour', 1);
INSERT INTO links (unique_id, type, content, expires_at, deleted_at) VALUES ('oldgone001', 'text', 'was deleted', now() + interval '1 hour', now());
INSERT INTO links (unique_id, type, file_url, file_name, file_size, expires_at)
VALUES ('oldfile001', 'file', 'https://res.cloudinary.com/demo/raw/upload/v1/linkvault/oldfile001/a.pdf', 'a.pdf', 10, now() + interval '1 hour');`;

let app; let pool;
before(async () => { ({ app, pool } = await setup({ legacySchema: v1 })); });
after(() => pool.end());

it('upgrades a v1 database: live links keep working, deleted text is erased, old tokens are dropped', async () => {
    const anon = browser(app);
    const text = await anon.post('/api/content/oldtext001/open').send({});
    assert.equal(text.body.content, 'still here');
    const minutes = (new Date(text.body.expiresAt) - Date.now()) / 60_000;
    assert.ok(minutes > 55 && minutes < 65, `expiry moved to ${minutes} minutes`);
    assert.match((await anon.post('/api/content/oldfile001/open').send({})).body.fileUrl, /^https:\/\/res\.cloudinary/);
    assert.equal((await pool.query("SELECT content FROM links WHERE unique_id = 'oldgone001'")).rows[0].content, null);
    const { rows } = await pool.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'users'");
    assert.ok(!rows.some((r) => r.column_name === 'reset_token'));
    const { rows: [user] } = await pool.query('SELECT email, email_verified_at FROM users');
    assert.deepEqual(user, { email: 'old@example.com', email_verified_at: null });
});

it('does nothing the second time', async () => {
    const { migrate } = await import('../db/migrate.js');
    await migrate();
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM links')).rows[0].n, 3);
});
