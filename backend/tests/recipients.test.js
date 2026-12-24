import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { browser, newUser, setup, share } from './helpers.js';

let app; let pool; let owner; let asha; let ravi;
before(async () => { ({ app, pool } = await setup()); });
beforeEach(async () => { [owner, asha, ravi] = await Promise.all([newUser(app), newUser(app), newUser(app)]); });
after(() => pool.end());

const open = (id, user, body = {}) => (user?.agent ?? browser(app)).post(`/api/content/${id}/open`).send(body);
const info = (id, user) => (user?.agent ?? browser(app)).get(`/api/content/${id}`);
const access = async (id) => (await owner.agent.get(`/api/links/${id}/access`)).body;
const save = (id, body, user = owner) => user.agent.post(`/api/links/${id}/recipients`).send(body);
const count = (results, status) => results.filter((r) => r.status === status).length;
const times = (n, fn) => Promise.all(Array.from({ length: n }, (_, i) => fn(i)));

async function restricted(recipients, fields = {}) {
    const res = await share(owner.agent, { restricted: true, recipients: JSON.stringify(recipients), content: 'for your eyes', ...fields });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.uniqueId;
}

describe('who can open a restricted link', () => {
    it('only listed people with a confirmed email, and its owner', async () => {
        const id = await restricted([{ email: asha.email.toUpperCase() }]);
        const unverified = await newUser(app, { verified: false });
        await save(id, { email: unverified.email });
        for (const [user, status, reason] of [[null, 401, 'login'], [unverified, 403, 'verify'], [ravi, 403, 'not_invited']]) {
            for (const res of [await info(id, user), await open(id, user)]) {
                assert.deepEqual([res.status, res.body.reason], [status, reason]);
                assert.ok(!JSON.stringify(res.body).includes(asha.email), 'does not reveal who is listed');
            }
        }
        assert.equal((await open(id, asha)).body.content, 'for your eyes');
        assert.equal((await open(id, owner)).body.content, 'for your eyes');
        assert.equal((await access(id)).viewCount, 1, 'refused attempts and the owner are not counted');
    });

    it('checks the invitation before the password', async () => {
        const id = await restricted([{ email: asha.email }], { password: 'pa55' });
        await times(12, () => open(id, ravi, { password: 'guess' }));
        assert.equal((await open(id, asha, { password: 'nope' })).status, 401);
        assert.equal((await open(id, asha, { password: 'pa55' })).status, 200);
    });

    it('applies changes at once, and removing everyone does not make it public', async () => {
        const id = await restricted([{ email: asha.email }]);
        assert.equal((await save(id, { email: ravi.email })).status, 201);
        assert.equal((await open(id, ravi)).status, 200);
        for (const r of (await access(id)).recipients) await owner.agent.delete(`/api/links/${id}/recipients/${r.id}`);
        assert.equal((await open(id, asha)).body.reason, 'not_invited');
        assert.equal((await open(id)).body.reason, 'login');
        await owner.agent.put(`/api/links/${id}/access`).send({ restricted: false });
        assert.equal((await open(id)).status, 200);
    });

    it('lets only the owner see or change access', async () => {
        const id = await restricted([{ email: asha.email }]);
        const [{ id: recipientId }] = (await access(id)).recipients;
        assert.equal((await asha.agent.get(`/api/links/${id}/access`)).status, 404);
        assert.equal((await asha.agent.put(`/api/links/${id}/access`).send({ restricted: false })).status, 404);
        assert.equal((await save(id, { email: ravi.email }, asha)).status, 404);
        assert.equal((await asha.agent.delete(`/api/links/${id}/recipients/${recipientId}`)).status, 404);
        const other = await restricted([{ email: ravi.email }]);
        assert.equal((await owner.agent.delete(`/api/links/${other}/recipients/${recipientId}`)).status, 404, 'ids from another link do not work');
    });
});

describe('limits for each person', () => {
    it('counts and expires each person separately', async () => {
        const id = await restricted([{ email: asha.email, maxViews: 2 }, { email: ravi.email, expiresAt: new Date(Date.now() + 600_000).toISOString() }]);
        assert.equal((await info(id, asha)).body.viewsLeft, 2);
        assert.equal((await open(id, asha)).status, 200);
        assert.equal((await open(id, asha)).status, 200);
        assert.equal((await open(id, asha)).status, 410);
        assert.equal((await open(id, ravi)).status, 200);
        await pool.query("UPDATE link_recipients SET expires_at = now() - interval '1 second' WHERE email = $1", [ravi.email]);
        assert.equal((await open(id, ravi)).status, 410);
        assert.equal((await info(id, ravi)).status, 410);
        assert.equal((await access(id)).viewCount, 3);
    });

    it('keeps used views when limits change', async () => {
        const id = await restricted([{ email: asha.email, maxViews: 2 }]);
        await open(id, asha); await open(id, asha);
        assert.equal((await save(id, { email: asha.email, maxViews: 1 })).status, 400);
        assert.equal((await save(id, { email: asha.email, maxViews: 3 })).status, 201);
        assert.equal((await open(id, asha)).status, 200);
        assert.equal((await open(id, asha)).status, 410);
    });

    it('rejects lists that make no sense', async () => {
        const later = new Date(Date.now() + 7_200_000).toISOString();
        const bad = [[], [{ email: 'nope' }], [{ email: asha.email }, { email: ` ${asha.email.toUpperCase()}` }], [{ email: asha.email, maxViews: 0 }],
            [{ email: asha.email, expiresAt: later }], [{ email: asha.email, expiresAt: '2020-01-01' }], [{ email: owner.email }], [null],
            Array.from({ length: 51 }, (_, i) => ({ email: `p${i}@example.com` }))];
        for (const list of bad) assert.equal((await share(owner.agent, { restricted: true, recipients: JSON.stringify(list) })).status, 400, JSON.stringify(list).slice(0, 80));
        assert.equal((await share(owner.agent, { restricted: true, recipients: '{oops' })).status, 400);
        assert.equal((await share(browser(app), { restricted: true, recipients: JSON.stringify([{ email: asha.email }]) })).status, 401);
    });
});

describe('simultaneous opens', () => {
    it('a one-time link: two invited people race, exactly one wins, the other is told it is gone', async () => {
        for (let round = 0; round < 5; round += 1) {
            const id = await restricted([{ email: asha.email }, { email: ravi.email }], { isOneTime: true });
            const results = await Promise.all([open(id, asha), open(id, ravi)]);
            assert.deepEqual(results.map((r) => r.status).sort(), [200, 410]);
            assert.equal(results.filter((r) => r.body.content).length, 1);
        }
    });

    it('one view each: both people get theirs, and extra tabs get nothing', async () => {
        const id = await restricted([{ email: asha.email, maxViews: 1 }, { email: ravi.email, maxViews: 1 }]);
        const results = await times(20, (i) => open(id, i % 2 ? asha : ravi));
        assert.equal(count(results, 200), 2);
        const state = await access(id);
        assert.equal(state.viewCount, 2, 'refused opens undo the link count');
        assert.deepEqual(state.recipients.map((r) => r.viewCount), [1, 1]);
    });

    it('honours the total limit and each person\'s limit together', async () => {
        const id = await restricted([{ email: asha.email, maxViews: 5 }, { email: ravi.email }], { maxViews: 4 });
        assert.equal(count(await times(20, (i) => open(id, i % 2 ? asha : ravi)), 200), 4);
        const state = await access(id);
        assert.equal(state.recipients.reduce((n, r) => n + r.viewCount, 0), 4);
    });

    it('survives opening, editing, deleting and cleanup at once without deadlocks', async () => {
        const { sweep } = await import('../services/links.js');
        const ids = await times(4, () => restricted([{ email: asha.email }, { email: ravi.email }]));
        const jobs = ids.flatMap((id) => [
            ...Array.from({ length: 4 }, () => open(id, asha)), open(id, ravi),
            save(id, { email: ravi.email, maxViews: 9 }), owner.agent.put(`/api/links/${id}/access`).send({ restricted: true }),
            owner.agent.delete(`/api/links/${id}`), sweep(),
        ]);
        const results = await Promise.all(jobs);
        assert.ok(results.every((r) => !r.status || r.status < 500), 'no request failed');
        const { rows } = await pool.query('SELECT count(*)::int AS n FROM link_recipients r JOIN links l ON l.id = r.link_id WHERE l.unique_id = ANY($1)', [ids]);
        assert.equal(rows[0].n, 0, 'addresses are erased with the link');
    });

    it('does not let someone in who is removed while opening', async () => {
        const { claimView, findLink } = await import('../services/access.js');
        const id = await restricted([{ email: asha.email }]);
        const link = await findLink(id); // passed the first check, then the owner removes them
        await owner.agent.delete(`/api/links/${id}/recipients/${(await access(id)).recipients[0].id}`);
        await assert.rejects(claimView(link.id, { id: asha.id, email: asha.email, emailVerified: true }), /not shared/);
        assert.equal((await access(id)).viewCount, 0);
    });

    it('does not let a visitor in when the link is restricted while opening', async () => {
        const { claimView, findLink } = await import('../services/access.js');
        const { body } = await share(owner.agent);
        const link = await findLink(body.uniqueId);
        await owner.agent.put(`/api/links/${body.uniqueId}/access`).send({ restricted: true });
        await assert.rejects(claimView(link.id, null), /Log in/);
    });
});
