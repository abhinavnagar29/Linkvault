import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import config from '../config/env.js';

const ISSUER = 'linkvault';
export const randomToken = () => crypto.randomBytes(32).toString('base64url');
export const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

// The audience stops a token made for one purpose from being accepted for another, and pinning the
// algorithm stops a forged header from choosing a weaker one.
export const sign = (audience, payload, seconds) =>
    jwt.sign(payload, config.jwtSecret, { algorithm: 'HS256', issuer: ISSUER, audience, expiresIn: seconds });

export function verify(audience, token) {
    if (!token) return null;
    try {
        return jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'], issuer: ISSUER, audience });
    } catch {
        return null;
    }
}

// A download link: names one file and expires.
export const signFile = (key, name, seconds) => sign('file', { key, name }, seconds);
export const readFileToken = (token) => verify('file', token);
