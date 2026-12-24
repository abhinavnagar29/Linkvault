import { cookieName, cookieOptions } from './sessions.js';
import { randomToken, sha256, sign, verify } from './tokens.js';

const LIFETIME = 32 * 24 * 60 * 60; // longer than any link can last

export const findVisitor = (req) => verify('visitor', req.cookies?.[cookieName('visitor')])?.vid ?? null;

// Remembers this browser, so reopening a link does not count as another person. It is set only for links
// that need it, and renewed each time so that it always outlives the link.
export function rememberVisitor(req, res) {
    const vid = findVisitor(req) ?? randomToken();
    res.cookie(cookieName('visitor'), sign('visitor', { vid }, LIFETIME), { ...cookieOptions, maxAge: LIFETIME * 1000 });
}

// Links for specific people always count accounts, because their visitors are logged in anyway.
export const countsAccounts = (link) => link.count_by === 'accounts' || (link.count_by === 'browsers' && link.restricted);

// Who this is on this link, or null if unknown. The link id is hashed in, so ids do not match across links.
export function viewerKey(link, user, visitor) {
    const id = countsAccounts(link) ? user && `account:${user.id}` : visitor && `browser:${visitor}`;
    return id ? sha256(`${link.id}:${id}`) : null;
}
