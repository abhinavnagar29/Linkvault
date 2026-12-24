import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import { after, before, it } from 'node:test';
import { browser, setup, share } from './helpers.js';

// The real Cloudinary library talking to a stand-in that, like Cloudinary, checks every signature and
// deletes only an exact match of name, resource type and delivery type.
const files = new Map();
let failures = 0;
const signed = ({ signature, api_key: _k, file: _f, resource_type: _r, cloud_name: _c, ...params }) => {
    const text = Object.keys(params).filter((k) => params[k] !== '').sort().map((k) => `${k}=${params[k]}`).join('&');
    return ['sha1', 'sha256'].some((h) => crypto.createHash(h).update(`${text}secret`).digest('hex') === signature);
};
const server = http.createServer(async (req, res) => {
    const parts = [];
    for await (const part of req) parts.push(part);
    const url = new URL(req.url, 'http://x');
    const [, resource, action] = url.pathname.match(/\/v1_1\/demo\/(\w+)\/(\w+)$/) ?? [];
    const form = parts.length ? await new Response(Buffer.concat(parts), { headers: { 'content-type': req.headers['content-type'] } }).formData() : url.searchParams;
    const params = Object.fromEntries([...form].filter(([k]) => k !== 'file'));
    const reply = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
    if (!signed(params)) return reply(401, { error: { message: 'Invalid Signature' } });
    const key = `${resource}/${params.type ?? 'upload'}/${params.public_id}`;
    if (action === 'upload') {
        files.set(key, Buffer.from(await form.get('file').arrayBuffer()));
        return reply(200, { public_id: params.public_id });
    }
    if (action === 'destroy') {
        if (failures > 0) { failures -= 1; return reply(500, { error: { message: 'busy' } }); }
        return reply(200, { result: files.delete(key) ? 'ok' : 'not found' });
    }
    return files.has(key) ? reply(200, files.get(key)) : reply(404, { error: { message: 'missing' } });
});

let app; let pool; let sweep;
before(async () => {
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    ({ app, pool } = await setup({ cloudinary: true }));
    ({ sweep } = await import('../services/links.js'));
    https.request = http.request; // the library insists on HTTPS, and the stand-in is local
    const { v2 } = await import('cloudinary');
    v2.config({ upload_prefix: `http://127.0.0.1:${server.address().port}` });
});
after(async () => { server.closeAllConnections(); server.close(); await pool.end(); });

const age = () => pool.query("UPDATE links SET deleted_at = now() - interval '11 minutes' WHERE deleted_at IS NOT NULL");

it('uploads privately, downloads through a signed link, and really deletes the file', async () => {
    const anon = browser(app);
    const { body } = await share(anon, {}, { name: 'my report (final).v2.pdf', data: Buffer.from('pdf bytes') });
    assert.equal(files.size, 1);
    assert.match([...files.keys()][0], /^raw\/authenticated\/linkvault\/.+\.pdf$/);
    const { body: { fileUrl } } = await anon.post(`/api/content/${body.uniqueId}/open`).send({});
    const file = await anon.get(fileUrl).buffer(true).parse((r, cb) => { const d = []; r.on('data', (c) => d.push(c)).on('end', () => cb(null, Buffer.concat(d))); });
    assert.equal(file.body.toString(), 'pdf bytes');
    assert.equal(file.headers['content-disposition'], 'attachment; filename="my report (final).v2.pdf"');
    assert.ok(!fileUrl.includes('cloudinary'));
    const [head, payload, signature] = fileUrl.split('/').pop().split('.');
    const other = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url')), key: 'linkvault/other.pdf' })).toString('base64url');
    assert.equal((await anon.get(`/api/files/${head}.${other}.${signature}`)).status, 403, 'an edited link is refused');

    await anon.delete(`/api/links/${body.uniqueId}`).set('x-manage-token', body.manageToken);
    await age();
    failures = 1;
    const { error } = console; console.error = () => {};
    assert.equal((await sweep()).filesRemoved, 0);
    console.error = error;
    assert.equal(files.size, 1, 'a failed delete is kept for the next cleanup');
    assert.equal((await sweep()).filesRemoved, 1);
    assert.equal(files.size, 0);
});

it('explains which files cannot be shared', async () => {
    const res = await share(browser(app), {}, { name: 'setup.EXE', data: Buffer.from('x') });
    assert.deepEqual([res.status, res.body.error, files.size], [400, '.exe files cannot be shared, for safety reasons', 0]);
});

it('deletes files after they expire', async () => {
    const { body } = await share(browser(app), {}, { name: 'a.txt', data: Buffer.from('x') });
    await pool.query("UPDATE links SET expires_at = now() - interval '1 second' WHERE unique_id = $1", [body.uniqueId]);
    assert.equal((await sweep()).expired, 1);
    await age();
    await sweep();
    assert.equal(files.size, 0);
});

it('removes the files v1 left behind', async () => {
    files.set('raw/upload/linkvault/abc123/my report', Buffer.from('old'));
    await pool.query(`INSERT INTO links (unique_id, type, file_url, file_name, expires_at, deleted_at) VALUES
        ('abc123', 'file', 'https://res.cloudinary.com/demo/raw/upload/v17000/linkvault/abc123/my%20report', 'my report.pdf', now(), now())`);
    await age();
    assert.equal((await sweep()).filesRemoved, 1);
    assert.equal(files.size, 0);
});
