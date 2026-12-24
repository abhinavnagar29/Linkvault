import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { browser, newUser, setup, share } from './helpers.js';

let app; let pool; let owner; let users;
before(async () => {
    ({ app, pool } = await setup());
    owner = await newUser(app);
    users = await Promise.all(Array.from({ length: 12 }, () => newUser(app)));
});
after(() => pool.end());

const list = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
const open = (id, client, body = {}) => client.post(`/api/content/${id}/open`).send(body);
const info = (id, client) => client.get(`/api/content/${id}`);
const count = (results, status) => results.filter((r) => r.status === status).length;
const stats = async (id) => {
    const { rows: [l] } = await pool.query(`
        SELECT view_count AS opens, viewer_count AS people, (SELECT count(*)::int FROM link_viewers v WHERE v.link_id = links.id) AS rows
        FROM links WHERE unique_id = $1`, [id]);
    return l;
};
async function link(fields) {
    const res = await share(owner.agent, fields);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.uniqueId;
}
// The page always reads a link before opening it, which is when a browser gets its cookie.
async function browsers(n, id) {
    const all = list(n, () => browser(app));
    for (const res of await Promise.all(all.map((b) => info(id, b)))) assert.equal(res.status, 200);
    return all;
}
const agents = () => users.map((u) => u.agent);

describe('10 people, 9 places, all at once', () => {
    it('counting accounts: exactly 9 get in, and the 10th leaves no trace', async () => {
        for (let round = 0; round < 3; round += 1) {
            const id = await link({ countBy: 'accounts', maxViews: 9 });
            const results = await Promise.all(agents().slice(0, 10).map((a) => open(id, a)));
            assert.deepEqual([count(results, 200), count(results, 410)], [9, 1]);
            assert.deepEqual(await stats(id), { opens: 9, people: 9, rows: 9 });
        }
    });

    it('counting browsers: exactly 9 get in', async () => {
        const id = await link({ countBy: 'browsers', maxViews: 9 });
        const results = await Promise.all((await browsers(10, id)).map((b) => open(id, b)));
        assert.deepEqual([count(results, 200), count(results, 410)], [9, 1]);
        assert.deepEqual(await stats(id), { opens: 9, people: 9, rows: 9 });
    });

    it('counting every open: exactly 9 opens, whoever makes them', async () => {
        const id = await link({ maxViews: 9 });
        const results = await Promise.all(list(10, () => open(id, browser(app))));
        assert.deepEqual([count(results, 200), count(results, 410)], [9, 1]);
        assert.deepEqual(await stats(id), { opens: 9, people: 0, rows: 0 });
    });

    it('stays exact when everyone has several tabs: a person either always gets in or never does', async () => {
        const id = await link({ countBy: 'accounts', maxViews: 9 });
        const results = await Promise.all(agents().slice(0, 10).flatMap((a) => list(4, () => open(id, a))));
        const perPerson = list(10, (i) => count(results.slice(i * 4, i * 4 + 4), 200));
        assert.deepEqual(perPerson.sort((a, b) => a - b), [0, 4, 4, 4, 4, 4, 4, 4, 4, 4]);
        assert.deepEqual(await stats(id), { opens: 36, people: 9, rows: 9 });
    });

    it('gives the last place to one of many newcomers while people inside keep reopening', async () => {
        const id = await link({ countBy: 'accounts', maxViews: 3 });
        const [a, b, ...newcomers] = agents();
        await open(id, a); await open(id, b);
        const results = await Promise.all([...list(5, () => open(id, a)), ...list(5, () => open(id, b)), ...newcomers.map((c) => open(id, c))]);
        assert.equal(count(results.slice(0, 10), 200), 10, 'people inside are never refused');
        assert.equal(count(results.slice(10), 200), 1);
        assert.equal((await stats(id)).people, 3);
    });
});

describe('the same person', () => {
    it('counts once, can return when the link is full, and is told apart from a newcomer', async () => {
        const id = await link({ countBy: 'browsers', maxViews: 1 });
        const [a, late] = await browsers(2, id);
        assert.equal((await info(id, a)).body.placesLeft, 1);
        const results = await Promise.all(list(8, () => open(id, a)));
        assert.equal(count(results, 200), 8);
        assert.equal((await info(id, a)).body.placesLeft, null, 'reopening costs nothing');
        assert.equal((await open(id, late)).status, 410);
        assert.match((await info(id, browser(app))).body.error, /as many people/);
        assert.deepEqual(await stats(id), { opens: 8, people: 1, rows: 1 });
    });

    it('is one account on every device, and two accounts in one browser are two people', async () => {
        const id = await link({ countBy: 'accounts', maxViews: 2 });
        const [a, b, c] = users;
        const phone = browser(app);
        await phone.post('/api/auth/login').set('x-forwarded-for', '10.9.9.9').send({ email: a.email, password: 'correct-horse' });
        assert.deepEqual([(await open(id, a.agent)).status, (await open(id, phone)).status], [200, 200]);
        assert.equal((await stats(id)).people, 1);
        await phone.post('/api/auth/login').set('x-forwarded-for', '10.9.9.9').send({ email: b.email, password: 'correct-horse' });
        assert.equal((await open(id, phone)).status, 200);
        assert.equal((await stats(id)).people, 2);
        assert.equal((await open(id, c.agent)).status, 410);
    });

    it('keeps a personal limit on opens next to the limit on people', async () => {
        const [a, b, c] = users;
        const id = await link({ countBy: 'browsers', maxViews: 2, restricted: true, recipients: JSON.stringify([{ email: a.email, maxViews: 2 }, { email: b.email }, { email: c.email }]) });
        const results = await Promise.all(list(6, () => open(id, a.agent)));
        assert.equal(count(results, 200), 2);
        assert.deepEqual(await stats(id), { opens: 2, people: 1, rows: 1 });
        const others = await Promise.all([open(id, b.agent), open(id, c.agent)]);
        assert.deepEqual([count(others, 200), count(others, 410)], [1, 1]);
        const { recipients } = (await owner.agent.get(`/api/links/${id}/access`)).body;
        assert.equal(recipients.reduce((n, r) => n + r.viewCount, 0), 3, 'the refused person did not use up their own view');
    });
});

describe('getting around the limit', () => {
    it('a forged, borrowed or missing cookie never adds a place', async () => {
        const id = await link({ countBy: 'browsers', maxViews: 1 });
        const session = /session=([^;]+)/.exec((await browser(app).post('/api/auth/login').set('x-forwarded-for', '10.9.9.8').send({ email: users[0].email, password: 'correct-horse' })).headers['set-cookie'][0])[1];
        for (const cookie of ['', 'visitor=abc', `visitor=${session}`]) assert.equal((await open(id, browser(app).set('cookie', cookie))).status, 400);
        assert.equal((await stats(id)).people, 0);
        const [a] = await browsers(1, id);
        assert.equal((await open(id, a)).status, 200);
        for (const cookie of ['', 'visitor=abc']) assert.equal((await open(id, browser(app).set('cookie', cookie))).status, 410);
    });

    it('counting accounts needs a confirmed login', async () => {
        const id = await link({ countBy: 'accounts', maxViews: 1 });
        const unverified = await newUser(app, { verified: false });
        assert.equal((await open(id, browser(app))).body.reason, 'login');
        assert.equal((await open(id, unverified.agent)).body.reason, 'verify');
        assert.equal((await stats(id)).people, 0);
    });

    it('wrong passwords and the owner take no place', async () => {
        const id = await link({ countBy: 'browsers', maxViews: 1, password: 'pa55' });
        const [a] = await browsers(1, id);
        assert.equal((await open(id, a, { password: 'nope' })).status, 401);
        assert.equal((await open(id, owner.agent)).status, 200);
        assert.equal((await stats(id)).people, 0);
        assert.equal((await open(id, a, { password: 'pa55' })).status, 200);
    });

    it('the database itself refuses one person too many', async () => {
        const id = await link({ countBy: 'accounts', maxViews: 2 });
        await assert.rejects(pool.query('UPDATE links SET viewer_count = 3 WHERE unique_id = $1', [id]), /within_people_limit/);
    });
});

// The embedded database has one connection, so nothing can hold a lock while another request waits.
it('a stalled transaction gives a clear error instead of hanging, and costs nobody a place', { skip: !process.env.TEST_DATABASE_URL }, async () => {
    const id = await link({ countBy: 'accounts', maxViews: 1 });
    const stalled = await pool.connect();
    await stalled.query('BEGIN');
    await stalled.query('SELECT 1 FROM links WHERE unique_id = $1 FOR UPDATE', [id]);
    const res = await open(id, users[0].agent);
    await stalled.query('ROLLBACK');
    stalled.release();
    assert.equal(res.status, 503);
    assert.equal((await stats(id)).people, 0);
    assert.equal((await open(id, users[0].agent)).status, 200);
});

it('sets the cookie only where it is needed, hidden from scripts', async () => {
    const cookies = async (fields) => String((await info(await link(fields), browser(app))).headers['set-cookie'] ?? '');
    assert.equal(await cookies({ maxViews: 2 }), '');
    assert.match(await cookies({ countBy: 'browsers' }), /visitor=.*HttpOnly.*SameSite=Lax/);
});

it('survives opening, deleting and changing access at once, and erases who opened it', async () => {
    const ids = await Promise.all(list(4, () => link({ countBy: 'accounts', maxViews: 9 })));
    const results = await Promise.all(ids.flatMap((id) => [
        ...agents().slice(0, 8).map((a) => open(id, a)), owner.agent.delete(`/api/links/${id}`),
        owner.agent.put(`/api/links/${id}/access`).send({ restricted: true }),
    ]));
    assert.ok(results.every((r) => r.status < 500));
    for (const id of ids) assert.equal((await stats(id)).rows, 0);
});

it('one-time links ignore the setting, and unknown settings are refused', async () => {
    const id = await link({ isOneTime: true, countBy: 'browsers', maxViews: 5 });
    const results = await Promise.all(list(6, () => open(id, browser(app))));
    assert.equal(count(results, 200), 1);
    assert.equal((await share(owner.agent, { countBy: 'ip' })).status, 400);
});
