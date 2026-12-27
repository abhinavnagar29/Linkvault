# Architecture

This covers how LinkVault works inside and why some parts are built the way they are. For running it, see [SETUP.md](SETUP.md).

## Request path

The browser loads the React app from Vercel. Calls to `/api` go to Vercel too, which forwards them to Express on Render. Express talks to PostgreSQL (Neon) and Cloudinary, and to Google, Gemini and Brevo when those are configured.

File downloads also go through Express. Cloudinary can hand out signed URLs directly, but those lose the original file name, so the API fetches the file and sends it with the right one. The cost is bandwidth on the backend.

## Opening a link

There are two calls:

1. `GET /content/:id` returns what the page needs to draw itself: type, name, whether a password is required. It does not count.
2. `POST /content/:id/open` checks everything, counts the view and returns the content.

They are separate because WhatsApp, Slack and similar apps fetch every link they see to build a preview. If `GET` counted views, a one-time link would be used up before the receiver tapped it.

The checks run in this order:

| Check | Response if it fails |
|---|---|
| Link exists | 404 |
| Not deleted or expired | 410 |
| Logged in, if the link needs it | 401 |
| Email confirmed, if the link needs it | 403 |
| Person is on the list, for restricted links | 403 |
| Views left | 410 |
| Password | 401 |

Someone who isn't invited is turned away before the password step and can't see who else is on the list. The owner can always open their own link, and it isn't counted.

## View limits

The limit can count three things:

| Option | Counts | Same person means |
|---|---|---|
| Every open | each open, including reloads | not tracked |
| Each person once | browsers | same signed cookie |
| Each person once, login required | confirmed accounts | same account on any device |

### Handling simultaneous opens

The simple version is to read the count, compare it and add one. With two requests at once, both can read 8, both decide there is room, and a link for 9 people lets in 10.

`claimView` in [services/access.js](backend/services/access.js) does all of it in one transaction:

1. `SELECT ... FOR UPDATE` locks the link row. Other requests for the same link wait here.
2. Expiry, identity, the person's own limit and the link limit are checked on the locked row.
3. For per-person counting, a row goes into `link_viewers`. Its primary key is `(link_id, viewer)`, so the same person opening two tabs is counted once.
4. Counters are updated and the transaction commits. The next request gets the lock, sees the new count and decides on that.

If any check fails, the whole thing rolls back. A `CHECK` constraint on `links` also stops the people count from going over the limit, in case the code ever gets it wrong.

One-time links use the same path. The first request marks the link as deleted and erases its text in the same transaction, and the next one finds nothing.

Requests give up after waiting 5 seconds for a lock and return 503. Nothing has been counted at that point, so retrying is safe.

**Why not a Redis lock?** The data being protected is in PostgreSQL, and a row lock is released on commit or when the connection drops. A Redis lock can expire while the work is still running, and it can't commit together with the count. It would be one more service to run for a weaker guarantee.

**What can still go wrong:** if the connection drops after a one-time link is erased but before the response arrives, the content is lost. The alternative is sometimes showing a secret twice, which is worse for this kind of app.

## Sharing with specific people

A restricted link has a list of emails in `link_recipients`. To open it, a person has to be logged in with a listed email, and that email must be confirmed through Google or a link sent to it. Without the confirmation step, anyone could register with a friend's address and read what was meant for them.

`restricted` is its own column, not "has any recipients". Otherwise removing the last person would quietly make the link public.

## Database

```mermaid
erDiagram
  users ||--o{ links : owns
  users ||--o{ sessions : has
  users ||--o| email_tokens : has
  links ||--o{ link_recipients : "shared with"
  links ||--o{ link_viewers : "opened by"
  links ||--o{ document_chunks : "split into"
```

| Table | Holds |
|---|---|
| `users` | Email, password hash, Google ID, when the email was confirmed |
| `sessions` | One row per login |
| `email_tokens` | Pending email confirmation, one per user, stored as a hash |
| `links` | Content or storage key, expiry, password hash, limits and counters |
| `link_recipients` | People a link is shared with, their own limit and end date |
| `link_viewers` | Who has used a place on a per-person link. The ID is hashed per link, so rows from different links can't be matched up |
| `document_chunks` | Text passages and embeddings for document search |

Migrations are plain SQL files in `backend/migrations`. They run on startup inside one transaction, behind an advisory lock so two instances can't run them together. Add a new file for each change and leave old ones alone.

## Sessions

Login sets an HttpOnly cookie holding a signed JWT. The JWT contains only a session ID that points to a row in `sessions`.

A plain stateless JWT can't be cancelled: after logging out, a copied token would keep working until it expired. With the row, logging out, changing the password or "log out other devices" takes effect on the next request. It costs one query per logged-in request.

## Files

- Uploaded to Cloudinary as `authenticated`, so there is no public URL.
- Opening a link returns a download address that works for 5 minutes.
- Files are always sent as downloads and never displayed on the LinkVault domain, so an uploaded HTML file can't run scripts there.
- When a link expires or is deleted it stops opening immediately. The stored file is removed by a cleanup job that runs every 10 minutes and skips links deleted in the last 10, so a download already in progress can finish. Failed removals are retried on the next run.

## Document search

Only for text, PDF and Word links that the owner marks as searchable. Password-protected and one-time links can't be, and a database constraint enforces it.

1. The link is marked `pending`. A worker claims it with `FOR UPDATE SKIP LOCKED`, so the `links` table doubles as the job queue. Failed jobs are tried up to 3 times.
2. Text is extracted, split into passages of about 1000 characters with some overlap, and embedded with Gemini. PDF passages keep their page number.
3. A question runs two searches, by vector similarity and by keyword. Vectors handle rephrased questions and keywords handle names and codes. The two rankings are combined with reciprocal rank fusion.
4. Gemini gets the best 6 passages and has to say which ones it used. If it names none, the answer is shown as not found.

The ownership filter is inside the search query, so another user's passages are never candidates. There is no approximate vector index on purpose. Each search covers one user's documents, where an exact scan is fast, and an approximate index filters after searching and could miss results.

## Security

| Concern | What is done |
|---|---|
| XSS | React escapes shared text, a Content Security Policy only allows the site's own scripts, and login cookies are HttpOnly |
| CSRF | `SameSite=Lax` cookies, an `Origin` check and a required custom header |
| Password storage | bcrypt |
| Password guessing | Rate limits per IP and per account for logins, per IP and per link for link passwords |
| Google sign-in | `state`, `nonce`, PKCE and signature checks on the ID token |
| Reset and confirmation links | Stored as hashes, and they expire |
| SQL injection | Parameterised queries |

## Scaling

It runs as a single backend instance. To run several:

- Rate limit counters need to move from memory to a shared store such as Redis.
- Larger files should go straight from the browser to storage, because uploads currently pass through the backend's memory.

View limits, sessions, migrations and the job queue all rely on PostgreSQL, so they already work with more than one instance.
