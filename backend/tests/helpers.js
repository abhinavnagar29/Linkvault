import http from 'node:http';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import request from 'supertest';

const WORDS = 768;
const stem = (w) => w.replace(/(ing|ed|es|s)$/, '');

// A tiny deterministic stand-in for Gemini: texts that share words get similar vectors. It checks our
// pipeline and access rules, not the quality of the real model.
function fakeVector(text) {
    const v = new Array(WORDS).fill(0);
    for (const word of text.replace(/^.*?(query|text): /s, '').toLowerCase().match(/[\p{L}\d]+/gu) ?? []) {
        let h = 7;
        for (const c of stem(word)) h = (h * 31 + c.codePointAt(0)) % 1_000_003;
        v[h % WORDS] += 1;
    }
    const norm = Math.hypot(...v) || 1;
    return v.map((x) => x / norm);
}

export const gemini = { calls: [], fail: 0, reply: null, beforeEmbed: null };

export async function startGemini() {
    const server = http.createServer(async (req, res) => {
        let raw = '';
        for await (const part of req) raw += part;
        const body = JSON.parse(raw);
        gemini.calls.push({ url: req.url, body });
        if (gemini.fail > 0) { gemini.fail -= 1; res.writeHead(400).end('{}'); return; }
        let out;
        if (req.url.endsWith(':batchEmbedContents')) {
            await gemini.beforeEmbed?.();
            out = { embeddings: body.requests.map((r) => ({ values: fakeVector(r.content.parts[0].text) })) };
        } else {
            out = { candidates: [{ content: { parts: [{ text: JSON.stringify(gemini.reply ?? { found: true, answer: 'From passage one.', sources: [1] }) }] } }] };
        }
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    server.unref();
    process.env.GEMINI_API_KEY = 'test-key';
    process.env.GEMINI_BASE_URL = `http://127.0.0.1:${server.address().port}`;
}

// A stand-in for Google that signs real tokens with its own key.
export const google = { profile: {}, claims: {}, requests: [] };

export async function startGoogle() {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
    const server = http.createServer(async (req, res) => {
        res.setHeader('content-type', 'application/json');
        if (req.url === '/keys') return res.end(JSON.stringify({ keys: [jwk] }));
        let raw = '';
        for await (const part of req) raw += part;
        const body = Object.fromEntries(new URLSearchParams(raw));
        google.requests.push(body);
        const token = await new SignJWT({ email_verified: true, nonce: body.code, ...google.profile, ...google.claims })
            .setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuedAt().setExpirationTime('5m')
            .setIssuer(google.claims.iss ?? 'https://accounts.google.com').setAudience(google.claims.aud ?? 'client-id').sign(privateKey);
        res.end(JSON.stringify({ id_token: token }));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    server.unref();
    process.env.GOOGLE_CLIENT_ID = 'client-id';
    process.env.GOOGLE_CLIENT_SECRET = 'client-secret';
    process.env.GOOGLE_TEST_URL = `http://127.0.0.1:${server.address().port}`;
}

// A browser on the LinkVault site: keeps cookies and sends the header the API requires.
export const browser = (app) => request.agent(app).set('x-requested-with', 'linkvault');

// Runs the whole redirect flow. The stand-in returns the nonce it is given as the code.
export async function googleLogin(client, profile, { claims = {}, returnTo = '/', state } = {}) {
    Object.assign(google, { profile, claims });
    const start = await client.get('/api/auth/google').query({ returnTo });
    const sent = new URL(start.headers.location).searchParams;
    return client.get('/api/auth/google/callback').query({ code: sent.get('nonce'), state: state ?? sent.get('state') });
}

// Always wipes the database it is given, so it only accepts TEST_DATABASE_URL or a new in-memory one.
export async function setup({ legacySchema, cloudinary = false } = {}) {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'pglite:memory://';
    Object.assign(process.env, { CLOUDINARY_CLOUD_NAME: cloudinary ? 'demo' : '', CLOUDINARY_API_KEY: 'key', CLOUDINARY_API_SECRET: 'secret' });
    process.env.BREVO_API_KEY = '';
    process.env.FRONTEND_URL = 'http://localhost:5173';
    await startGemini();
    await startGoogle();
    const { default: pool } = await import('../db/pool.js');
    const { migrate, features } = await import('../db/migrate.js');
    await pool.query('DROP SCHEMA public CASCADE');
    await pool.query('CREATE SCHEMA public');
    if (legacySchema) await pool.query(legacySchema);
    await migrate();
    const { createApp } = await import('../app.js');
    const app = createApp();
    return { pool, features, app };
}

let n = 0;
export async function newUser(app, { verified = true } = {}) {
    const agent = browser(app);
    const email = `user${(n += 1)}@example.com`;
    const ip = `10.0.0.${n}`;
    const res = await agent.post('/api/auth/register').set('x-forwarded-for', ip).send({ email, password: 'correct-horse' });
    if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
    if (verified) {
        const { default: pool } = await import('../db/pool.js');
        await pool.query('UPDATE users SET email_verified_at = now() WHERE email = $1', [email]);
    }
    return { agent, email, id: res.body.user.id };
}

export const hour = () => new Date(Date.now() + 3600_000).toISOString();

export async function share(client, fields = {}, file) {
    let req = client.post('/api/upload').set('x-forwarded-for', `10.1.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`);
    const all = { type: file ? 'file' : 'text', expiresAt: hour(), ...(!file && { content: 'hello world' }), ...fields };
    for (const [k, v] of Object.entries(all)) req = req.field(k, String(v));
    if (file) req = req.attach('file', file.data, file.name);
    return req;
}
