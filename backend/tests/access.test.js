import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { browser, newUser, setup, share } from './helpers.js';

let app; let pool; let anon;
before(async () => { ({ app, pool } = await setup()); anon = browser(app); });
after(() => pool.end());

const open = (id, body = {}, client = anon) => client.post(`/api/content/${id}/open`).send(body);
const statuses = (results) => results.map((r) => r.status);

describe('view limits', () => {
    it('opens a one-time link exactly once under 25 simultaneous requests, then erases the text', async () => {
        const { body } = await share(anon, { isOneTime: true, content: 'launch code' });
        const results = await Promise.all(Array.from({ length: 25 }, () => open(body.uniqueId)));
        const ok = results.filter((r) => r.status === 200);
        assert.equal(ok.length, 1);
        assert.equal(ok[0].body.content, 'launch code');
        assert.ok(statuses(results).every((s) => s === 200 || s === 410));
        const { rows } = await pool.query('SELECT content, deleted_at, view_count FROM links WHERE unique_id = $1', [body.uniqueId]);
        assert.equal(rows[0].content, null);
        assert.ok(rows[0].deleted_at);
        assert.equal(rows[0].view_count, 1);
    });

    it('gives exactly N views for a limit of N under simultaneous requests', async () => {
        const { body } = await share(anon, { maxViews: 5 });
        const results = await Promise.all(Array.from({ length: 25 }, () => open(body.uniqueId)));
        assert.equal(results.filter((r) => r.status === 200).length, 5);
    });

    it('describes a link without using up a view', async () => {
        const { body } = await share(anon, { isOneTime: true });
        for (let i = 0; i < 3; i += 1) {
            const res = await anon.get(`/api/content/${body.uniqueId}`);
            assert.equal(res.status, 200);
            assert.equal(res.body.isOneTime, true);
            assert.equal(res.body.content, undefined);
        }
        assert.equal((await open(body.uniqueId)).status, 200);
    });

    it('does not count or spend a view when the owner opens the link', async () => {
        const { agent } = await newUser(app);
        const { body } = await share(agent, { isOneTime: true });
        assert.equal((await open(body.uniqueId, {}, agent)).body.isOwner, true);
        assert.equal((await open(body.uniqueId)).status, 200);
    });

    it('refuses an expired link before cleanup has run', async () => {
        const { body } = await share(anon);
        await pool.query("UPDATE links SET expires_at = now() - interval '1 second' WHERE unique_id = $1", [body.uniqueId]);
        assert.equal((await anon.get(`/api/content/${body.uniqueId}`)).status, 410);
        assert.equal((await open(body.uniqueId)).status, 410);
    });
});

describe('link passwords', () => {
    it('hides the name, checks the password, and a wrong password costs no view', async () => {
        const { body } = await share(anon, { password: 'pa55', linkName: 'Salary letter', maxViews: 1 });
        const info = await anon.get(`/api/content/${body.uniqueId}`);
        assert.equal(info.body.requiresPassword, true);
        assert.equal(info.body.name, null);
        assert.equal((await open(body.uniqueId)).status, 401);
        assert.equal((await open(body.uniqueId, { password: 'nope' })).status, 401);
        assert.equal((await open(body.uniqueId, { password: 'pa55' })).status, 200);
    });

    it('stops one guesser after 10 tries without locking others out, and everyone after 50', async () => {
        const { body } = await share(anon, { password: 'pa55' });
        const guess = (ip, password = 'wrong') => open(body.uniqueId, { password }).set('x-forwarded-for', ip);
        for (let i = 0; i < 10; i += 1) assert.equal((await guess('9.9.9.9')).status, 401);
        assert.equal((await guess('9.9.9.9', 'pa55')).status, 429);
        assert.equal((await guess('8.8.8.8', 'pa55')).status, 200);
        await Promise.all(Array.from({ length: 40 }, (_, i) => guess(`7.7.7.${i}`)));
        assert.equal((await guess('6.6.6.6', 'pa55')).status, 429);
    });
});

describe('ownership', () => {
    it('stops a recipient from deleting or claiming an anonymous link, but lets its creator', async () => {
        const { body } = await share(anon);
        const { agent } = await newUser(app);
        assert.equal((await anon.delete(`/api/links/${body.uniqueId}`)).status, 403);
        assert.equal((await agent.put('/api/links/claim').send({ links: [{ id: body.uniqueId, token: 'guess' }] })).body.claimed, 0);
        assert.equal((await agent.put('/api/links/claim').send({ links: [{ id: body.uniqueId, token: body.manageToken }] })).body.claimed, 1);
        assert.equal((await agent.get('/api/links')).body.links.length, 1);
        assert.equal((await anon.delete(`/api/links/${body.uniqueId}`).set('x-manage-token', body.manageToken)).status, 403);
        assert.equal((await agent.delete(`/api/links/${body.uniqueId}`)).status, 200);
    });

    it('keeps one user out of another user\'s links', async () => {
        const [a, b] = [await newUser(app), await newUser(app)];
        const { body } = await share(a.agent);
        assert.equal((await b.agent.get('/api/links')).body.links.length, 0);
        assert.equal((await b.agent.delete(`/api/links/${body.uniqueId}`)).status, 403);
    });
});

describe('files', () => {
    it('serves files only through signed links, keeps Unicode names, and removes the bytes on cleanup', async () => {
        const { sweep } = await import('../services/links.js');
        const { default: storage } = await import('../services/storage.js');
        const { body } = await share(anon, { isOneTime: true }, { name: 'रिपोर्ट 1.txt', data: Buffer.from('file body') });
        const opened = await open(body.uniqueId);
        assert.equal(opened.body.fileName, 'रिपोर्ट 1.txt');
        const file = await anon.get(opened.body.fileUrl).buffer(true).parse((res, cb) => { let d = ''; res.on('data', (c) => { d += c; }).on('end', () => cb(null, d)); });
        assert.equal(file.body, 'file body');
        assert.equal((await anon.get('/api/files/not-a-token')).status, 403);

        const { rows: [{ storage_key: key }] } = await pool.query('SELECT storage_key FROM links WHERE unique_id = $1', [body.uniqueId]);
        assert.equal((await sweep()).filesRemoved, 0); // a download may still be running
        await pool.query("UPDATE links SET deleted_at = now() - interval '11 minutes' WHERE unique_id = $1", [body.uniqueId]);
        assert.equal((await sweep()).filesRemoved, 1);
        await assert.rejects(storage.get(key));
    });

    it('rejects files over the limit', async () => {
        const res = await share(anon, {}, { name: 'big.bin', data: Buffer.alloc(10 * 1024 * 1024 + 1) });
        assert.equal(res.status, 413);
        assert.match(res.body.error, /10 MB/);
    });
});

it('rejects bad input with 400 rather than failing', async () => {
    const bad = [{ type: 'other' }, { content: '   ' }, { expiresAt: 'soon' }, { expiresAt: '2020-01-01' }, { maxViews: '-1' }, { maxViews: '2.5' },
        { expiresAt: new Date(Date.now() + 32 * 864e5).toISOString() }];
    for (const fields of bad) assert.equal((await share(anon, fields)).status, 400, JSON.stringify(fields));
    assert.equal((await anon.post('/api/auth/login').send({ email: { $gt: '' }, password: 'x' })).status, 400);
    assert.equal((await anon.post('/api/auth/login').set('content-type', 'application/json').send('{oops')).status, 400);
});
