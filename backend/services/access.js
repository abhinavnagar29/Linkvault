import pool, { withTransaction } from '../db/pool.js';
import { HttpError } from '../middleware/errors.js';
import { googleEnabled } from './google.js';
import { deleteLinks } from './links.js';
import { canSendMail } from './mailer.js';
import { countsAccounts, viewerKey } from './visitors.js';

// Without a way to prove who owns an address, sharing by email would only look safe.
export const recipientsEnabled = googleEnabled || canSendMail;

const GONE = 'This link has expired or reached its view limit';
const ENDED = 'Your access to this link has expired or reached its view limit';
export const isOwner = (link, user) => link.user_id !== null && link.user_id === user?.id;

export async function findLink(id) {
    const { rows: [link] } = await pool.query('SELECT * FROM links WHERE unique_id = $1', [id]);
    if (!link) throw new HttpError(404, 'This link does not exist');
    if (link.deleted_at || link.expires_at <= new Date()) throw new HttpError(410, GONE);
    return link;
}

function requireIdentity(link, user) {
    if (!link.restricted && !countsAccounts(link)) return;
    const { restricted } = link;
    if (!user) throw new HttpError(401, restricted ? 'This link is shared with specific people. Log in to open it.' : 'This link counts each person once. Log in to open it.', { reason: 'login', restricted });
    if (!user.emailVerified) throw new HttpError(403, 'Confirm your email address to open this link.', { reason: 'verify', restricted });
}
const notInvited = (user) => new HttpError(403, `This link is not shared with ${user.email}.`, { reason: 'not_invited', restricted: true });

const isFull = (link) => link.max_views !== null && (link.count_by === 'opens' ? link.view_count : link.viewer_count) >= link.max_views;
const full = (link) => new HttpError(410, link.count_by === 'opens' ? GONE : 'This link has already been opened by as many people as it allows');

// Says whether this person may open the link right now, without using up a view. claimView makes the
// final decision. `returning` means they already hold a place on a link that counts people.
export async function checkAccess(link, user, visitor) {
    if (isOwner(link, user)) return { recipient: null, returning: false };
    requireIdentity(link, user);
    let recipient = null;
    if (link.restricted) {
        ({ rows: [recipient] } = await pool.query('SELECT * FROM link_recipients WHERE link_id = $1 AND email = $2', [link.id, user.email]));
        if (!recipient) throw notInvited(user);
        const used = recipient.max_views !== null && recipient.view_count >= recipient.max_views;
        if (used || (recipient.expires_at && recipient.expires_at <= new Date())) throw new HttpError(410, ENDED);
    }
    const viewer = link.count_by === 'opens' ? null : viewerKey(link, user, visitor);
    const returning = viewer !== null && (await pool.query('SELECT 1 FROM link_viewers WHERE link_id = $1 AND viewer = $2', [link.id, viewer])).rowCount > 0;
    if (!returning && isFull(link)) throw full(link);
    return { recipient, returning };
}

// Uses up one view, or throws. Locking the link row first makes simultaneous visitors take turns, and
// Postgres re-reads the row after the wait, so each one decides on the counts the last one left.
// Any refusal rolls the whole transaction back, so nothing is half counted.
// Everything that changes access locks the link row first, so these transactions cannot deadlock.
export const claimView = (linkId, user, visitor = null) => withTransaction(async (client) => {
    const { rows: [link] } = await client.query(
        'SELECT * FROM links WHERE id = $1 AND deleted_at IS NULL AND expires_at > now() FOR UPDATE', [linkId]);
    if (!link) throw new HttpError(410, GONE);
    requireIdentity(link, user); // checked again on the locked row: the owner may have just restricted it

    if (link.restricted) {
        const { rowCount } = await client.query(`
            UPDATE link_recipients SET view_count = view_count + 1, last_viewed_at = now()
            WHERE link_id = $1 AND email = $2
              AND (max_views IS NULL OR view_count < max_views) AND (expires_at IS NULL OR expires_at > now())`, [link.id, user.email]);
        if (!rowCount) {
            const { rowCount: listed } = await client.query('SELECT 1 FROM link_recipients WHERE link_id = $1 AND email = $2', [link.id, user.email]);
            throw listed ? new HttpError(410, ENDED) : notInvited(user);
        }
    }

    let newPerson = 0;
    if (link.count_by !== 'opens') {
        const viewer = viewerKey(link, user, visitor);
        // Without a cookie every reload would take another person's place.
        if (!viewer) throw new HttpError(400, 'This link counts each person once, so it needs cookies. Allow cookies for this site and reload the page.');
        ({ rowCount: newPerson } = await client.query('INSERT INTO link_viewers (link_id, viewer) VALUES ($1, $2) ON CONFLICT DO NOTHING', [link.id, viewer]));
    }
    if ((link.count_by === 'opens' || newPerson) && isFull(link)) throw full(link);

    const { rows: [opened] } = await client.query(`
        UPDATE links SET view_count = view_count + 1, viewer_count = viewer_count + $2, download_count = download_count + (type = 'file')::int
        WHERE id = $1 RETURNING *`, [link.id, newPerson]);
    if (opened.is_one_time) await deleteLinks(client, [opened.id]);
    return opened;
});

// Runs a change to who can open a link, with the link row locked. Only its owner can.
export const changeAccess = (uniqueId, userId, change) => withTransaction(async (client) => {
    const { rows: [link] } = await client.query(
        'SELECT * FROM links WHERE unique_id = $1 AND user_id = $2 AND deleted_at IS NULL AND expires_at > now() FOR UPDATE', [uniqueId, userId]);
    if (!link) throw new HttpError(404, 'Link not found');
    return change(client, link);
});

export async function saveRecipient(client, linkId, { email, maxViews, expiresAt }) {
    const { rows: [saved] } = await client.query(`
        INSERT INTO link_recipients AS r (link_id, email, max_views, expires_at) VALUES ($1, $2, $3, $4)
        ON CONFLICT (link_id, email) DO UPDATE SET max_views = excluded.max_views, expires_at = excluded.expires_at
        WHERE excluded.max_views IS NULL OR r.view_count <= excluded.max_views
        RETURNING id`, [linkId, email, maxViews, expiresAt]);
    if (!saved) throw new HttpError(400, `${email} has already used more views than that. Remove them to stop access.`);
}
