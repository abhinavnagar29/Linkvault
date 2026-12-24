import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import config from '../config/env.js';
import { HttpError } from './errors.js';

// Three independent CSRF defences: the SameSite cookie, the Origin check, and a header that another
// site cannot add without a CORS preflight, which this API never approves.
export function sameOriginOnly(req, res, next) {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const { origin } = req.headers;
    if ((origin && !config.frontendOrigins.includes(origin)) || req.get('x-requested-with') !== 'linkvault') {
        return next(new HttpError(403, 'Request blocked: it did not come from the LinkVault site'));
    }
    next();
}

// Behind Vercel and Render the client is the first forwarded address. A direct caller can fake it, so
// limits that protect a secret are also keyed by the account or link under attack.
const clientIp = (req) => ipKeyGenerator((req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip || 'unknown');

const limiter = (minutes, limit, message, options = {}) => rateLimit({
    windowMs: minutes * 60 * 1000,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    validate: false,
    keyGenerator: clientIp,
    message: { error: message },
    ...options,
});

const email = (req) => String(req.body?.email ?? '').trim().toLowerCase();
const failuresOnly = { skipSuccessfulRequests: true };

// Counters live in memory, which is correct for one instance. Running several needs a shared store.
export const createLimits = () => ({
    login: [
        limiter(15, 10, 'Too many login attempts. Try again in 15 minutes.', { ...failuresOnly, keyGenerator: (r) => `${clientIp(r)}|${email(r)}` }),
        limiter(15, 50, 'Too many login attempts. Try again in 15 minutes.', { ...failuresOnly, keyGenerator: email }),
    ],
    register: limiter(60, 10, 'Too many accounts created. Try again later.'),
    reset: limiter(60, 5, 'Too many reset requests. Try again later.'),
    upload: limiter(60, 40, 'Upload limit reached. Try again later.'),
    // The second limit stops guessing spread over many addresses. It is higher, so one person cannot
    // lock everyone else out with a few wrong tries.
    unlock: [[10, (r) => `${clientIp(r)}|${r.params.id}`], [50, (r) => r.params.id]].map(([limit, keyGenerator]) =>
        limiter(15, limit, 'Too many wrong passwords. Try again in 15 minutes.', {
            keyGenerator,
            skip: (r) => !r.body?.password,
            requestWasSuccessful: (req, res) => res.statusCode !== 401,
            ...failuresOnly,
        })),
    google: limiter(15, 30, 'Too many sign-in attempts. Try again in 15 minutes.'),
    verify: limiter(60, 5, 'Too many emails requested. Try again in an hour.', { keyGenerator: (r) => `user:${r.userId}` }),
    ask: limiter(60, 30, 'Question limit reached. Try again in an hour.', { keyGenerator: (r) => `user:${r.userId}` }),
});
