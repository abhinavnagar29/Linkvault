import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { browser, gemini, newUser, setup, share } from './helpers.js';

const ctx = await setup();
const { app, pool, features } = ctx;
const { kickIndexer, runOneJob } = await import('../services/indexer.js');
after(() => pool.end());
beforeEach(() => { Object.assign(gemini, { calls: [], fail: 0, reply: null, beforeEmbed: null }); });

const ask = (user, question) => user.agent.post('/api/ask').send({ question });
const linkOf = async (user, id) => (await user.agent.get('/api/links')).body.links.find((l) => l.uniqueId === id);
async function shareSearchable(user, fields, file) {
    const res = await share(user.agent, { searchable: true, ...fields }, file);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    await kickIndexer();
    return res.body.uniqueId;
}
async function pdf(...pages) {
    const doc = await PDFDocument.create();
    for (const text of pages) doc.addPage().drawText(text, { x: 40, y: 700, size: 12 });
    return Buffer.from(await doc.save());
}

describe('document Q&A', { skip: !features.vector && 'pgvector is not available on this database' }, () => {
    let owner; let other;
    before(async () => { owner = await newUser(app); other = await newUser(app); });

    it('answers from a PDF and cites the page', async () => {
        const id = await shareSearchable(owner, {}, { name: 'policy.pdf', data: await pdf('Leave policy overview.', 'The hostel deposit refund takes 45 days.') });
        assert.equal((await linkOf(owner, id)).indexStatus, 'ready');
        const res = await ask(owner, 'How long does the hostel deposit refund take?');
        assert.equal(res.body.found, true);
        assert.deepEqual([res.body.sources[0].title, res.body.sources[0].page], ['policy.pdf', 2]);
    });

    it('never sends another user\'s passages to the model', async () => {
        await shareSearchable(other, { content: 'The vault combination is 9317.' });
        gemini.calls = [];
        await ask(owner, 'What is the vault combination?');
        const prompt = JSON.stringify(gemini.calls.filter((c) => c.url.includes('generateContent')));
        assert.ok(prompt.includes('hostel deposit'), 'the owner\'s own passages were searched');
        assert.ok(!prompt.includes('9317'));
    });

    it('stops finding a link the moment it expires, and erases its passages when deleted', async () => {
        const user = await newUser(app);
        const id = await shareSearchable(user, { content: 'Room 204 is the seminar hall.' });
        await pool.query("UPDATE links SET expires_at = now() - interval '1 second' WHERE unique_id = $1", [id]);
        assert.equal((await ask(user, 'Where is the seminar hall?')).body.reason, 'empty');
        await pool.query("UPDATE links SET expires_at = now() + interval '1 hour' WHERE unique_id = $1", [id]);
        assert.equal((await ask(user, 'Where is the seminar hall?')).body.found, true);
        await user.agent.delete(`/api/links/${id}`);
        const { rows } = await pool.query('SELECT count(*)::int AS n FROM document_chunks c JOIN links l ON l.id = c.link_id WHERE l.unique_id = $1', [id]);
        assert.equal(rows[0].n, 0);
    });

    it('stores nothing when the link is deleted while it is being indexed', async () => {
        const user = await newUser(app);
        gemini.beforeEmbed = async () => { await pool.query("UPDATE links SET deleted_at = now() WHERE user_id = $1", [user.id]); };
        await shareSearchable(user, { content: 'Short lived secret.' });
        const { rows } = await pool.query('SELECT count(*)::int AS n FROM document_chunks c JOIN links l ON l.id = c.link_id WHERE l.user_id = $1', [user.id]);
        assert.equal(rows[0].n, 0);
    });

    it('never sends protected or anonymous content to the AI service', async () => {
        for (const fields of [{ password: 'x1' }, { isOneTime: true }]) {
            assert.equal((await share(owner.agent, { searchable: true, ...fields })).status, 400);
        }
        assert.equal((await share(browser(app), { searchable: true })).status, 400);
        const { body } = await share(owner.agent, { password: 'x1' });
        assert.equal((await owner.agent.put(`/api/links/${body.uniqueId}/searchable`).send({ searchable: true })).status, 400);
        await assert.rejects(pool.query('UPDATE links SET searchable = TRUE WHERE unique_id = $1', [body.uniqueId]), /searchable_only_if_unprotected/);
        assert.equal(gemini.calls.length, 0);
    });

    it('can be switched off again', async () => {
        const user = await newUser(app);
        const id = await shareSearchable(user, { content: 'The library closes at nine.' });
        await user.agent.put(`/api/links/${id}/searchable`).send({ searchable: false });
        assert.equal((await ask(user, 'When does the library close?')).body.reason, 'empty');
        assert.equal((await linkOf(user, id)).indexStatus, 'none');
    });

    it('retries when the AI service fails, and gives up at once on an unreadable file', async () => {
        const user = await newUser(app);
        gemini.fail = 1;
        const id = await shareSearchable(user, { content: 'Retry me please.' });
        assert.equal((await linkOf(user, id)).indexStatus, 'pending');
        await pool.query('UPDATE links SET index_run_after = now() WHERE unique_id = $1', [id]);
        await runOneJob();
        assert.equal((await linkOf(user, id)).indexStatus, 'ready');

        const bad = await shareSearchable(user, {}, { name: 'broken.pdf', data: Buffer.from('not a pdf') });
        const link = await linkOf(user, bad);
        assert.equal(link.indexStatus, 'failed');
        assert.match(link.indexError, /could not be read/);
    });

    it('resumes a job whose worker died', async () => {
        const user = await newUser(app);
        const id = await shareSearchable(user, { content: 'Recovered document.' });
        await pool.query("UPDATE links SET index_status = 'processing', index_locked_at = now() - interval '6 minutes' WHERE unique_id = $1", [id]);
        assert.equal(await runOneJob(), true);
        assert.equal((await linkOf(user, id)).indexStatus, 'ready');
    });

    it('reports "not found" when the model cites nothing real', async () => {
        gemini.reply = { found: true, answer: 'Trust me.', sources: [99] };
        const { body } = await ask(owner, 'How long does the refund take?');
        assert.deepEqual([body.found, body.answer], [false, '']);
    });

    it('returns 502 when the AI service is down', async () => {
        gemini.fail = 5;
        assert.equal((await ask(owner, 'How long does the refund take?')).status, 502);
    });
});

describe('chunking', () => {
    it('loses no text, stays within size, and never crosses pages', async () => {
        const { chunkPages } = await import('../services/chunk.js');
        const words = Array.from({ length: 1500 }, (_, i) => `word${i}${i % 12 === 11 ? '.' : ''}`);
        const chunks = chunkPages([{ page: 1, text: words.join(' ') }, { page: 2, text: 'second page' }, { page: 3, text: '  ' }]);
        const all = chunks.map((c) => c.content).join(' ');
        assert.ok(words.every((w) => all.includes(w)));
        assert.ok(chunks.every((c) => c.content.length <= 1000));
        assert.deepEqual(chunks.at(-1), { page: 2, content: 'second page' });
        assert.ok(chunkPages([{ page: 1, text: 'x'.repeat(5000) }]).length >= 5, 'text without spaces still ends');
    });
});
