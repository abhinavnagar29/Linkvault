import { HttpError } from './errors.js';

const MAX_TEXT = 1_000_000;
const MAX_LIFETIME_MS = 31 * 24 * 60 * 60 * 1000;
const DEFAULT_LIFETIME_MS = 10 * 60 * 1000;
export const MAX_RECIPIENTS = 50;
const isTrue = (v) => v === true || v === 'true';

export function parseEmail(value) {
    const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
    if (email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address');
    return email;
}

// bcrypt ignores everything after 72 bytes, so refuse longer passwords instead of silently cutting them.
export function parsePassword(value, { min = 8, label = 'Password' } = {}) {
    if (typeof value !== 'string' || value.length < min) throw new HttpError(400, `${label} must be at least ${min} characters`);
    if (Buffer.byteLength(value) > 72) throw new HttpError(400, `${label} must be at most 72 bytes`);
    return value;
}

function parseMaxViews(value) {
    if (value === undefined || value === null || value === '') return null;
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > 1_000_000) throw new HttpError(400, 'Maximum views must be a positive whole number');
    return n;
}

export function parseRecipient(input, linkExpiresAt) {
    const email = parseEmail(input?.email);
    const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
    if (expiresAt && Number.isNaN(expiresAt.getTime())) throw new HttpError(400, `Invalid date for ${email}`);
    if (expiresAt && expiresAt <= new Date()) throw new HttpError(400, `The date for ${email} must be in the future`);
    if (expiresAt && expiresAt > linkExpiresAt) throw new HttpError(400, `The date for ${email} is after the link itself expires`);
    return { email, maxViews: parseMaxViews(input.maxViews), expiresAt };
}

function parseRecipients(value, linkExpiresAt) {
    let list;
    try { list = JSON.parse(value); } catch { /* handled below */ }
    if (!Array.isArray(list) || list.length === 0) throw new HttpError(400, 'Add at least one person');
    if (list.length > MAX_RECIPIENTS) throw new HttpError(400, `A link can be shared with at most ${MAX_RECIPIENTS} people`);
    const recipients = list.map((r) => parseRecipient(r, linkExpiresAt));
    if (new Set(recipients.map((r) => r.email)).size !== recipients.length) throw new HttpError(400, 'The same email is listed twice');
    return recipients;
}

export function parseUpload(body, file) {
    const { type } = body;
    if (type !== 'text' && type !== 'file') throw new HttpError(400, 'Type must be "text" or "file"');
    if (type === 'text' && (typeof body.content !== 'string' || !body.content.trim())) throw new HttpError(400, 'Text is required');
    if (type === 'text' && body.content.length > MAX_TEXT) throw new HttpError(400, 'Text is too long (1,000,000 characters at most)');
    if (type === 'file' && !file) throw new HttpError(400, 'A file is required');

    const expiresAt = body.expiresAt ? new Date(body.expiresAt) : new Date(Date.now() + DEFAULT_LIFETIME_MS);
    const lifetime = expiresAt.getTime() - Date.now();
    if (Number.isNaN(lifetime)) throw new HttpError(400, 'Invalid expiry date');
    if (lifetime <= 0) throw new HttpError(400, 'Expiry must be in the future');
    if (lifetime > MAX_LIFETIME_MS + 60_000) throw new HttpError(400, 'Expiry can be at most one month away'); // a minute of grace for clock differences

    const maxViews = parseMaxViews(body.maxViews);
    const countBy = body.countBy || 'opens';
    if (!['opens', 'browsers', 'accounts'].includes(countBy)) throw new HttpError(400, 'Choose what the view limit counts');
    const linkName = typeof body.linkName === 'string' ? body.linkName.trim() : '';
    if (linkName.length > 255) throw new HttpError(400, 'Link name is too long');

    return {
        type,
        content: type === 'text' ? body.content : null,
        password: body.password ? parsePassword(body.password, { min: 1, label: 'Link password' }) : null,
        expiresAt,
        // A one-time link is gone after its first open, so there is nobody to count twice.
        maxViews: isTrue(body.isOneTime) ? null : maxViews,
        countBy: isTrue(body.isOneTime) ? 'opens' : countBy,
        isOneTime: isTrue(body.isOneTime),
        linkName: linkName || null,
        searchable: isTrue(body.searchable),
        restricted: isTrue(body.restricted),
        recipients: isTrue(body.restricted) ? parseRecipients(body.recipients, expiresAt) : [],
    };
}
