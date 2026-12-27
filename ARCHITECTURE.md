# Architecture

Sections 1 to 3 follow a link from upload to deletion, which is the core of the app. The rest (view limits, sharing by email, sessions, document search) is built on the same `links` table. To run the project, see [SETUP.md](SETUP.md).

## The pieces

| Piece | Job |
|---|---|
| React app (Vercel) | Upload form, link page, "My links", account pages |
| Express API (Render) | Every rule: validation, access checks, counting, login |
| PostgreSQL (Neon) | Users, links, shared text, sessions |
| Cloudinary | Uploaded files |
| Cleanup job | Erases what has expired. Runs inside the API process |

The browser never calls Render directly. `frontend/vercel.json` forwards `/api` there, so the login cookie belongs to the site's own domain and there is no CORS to configure.

The upload form checks file size and dates before sending, but only to save the user a wait. `middleware/validate.js` checks everything again.

## 1. Creating a link

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant C as Cloudinary
  participant D as PostgreSQL
  B->>A: POST /upload
  A->>A: Validate, create ID, hash password
  opt It is a file
    A->>C: Upload privately
  end
  A->>D: Insert link
  A-->>B: Link ID
```

Text is stored in the `links` table itself. Files go to Cloudinary, and the table keeps only the name, size and storage key. If the insert fails after a file was uploaded, the file is removed again.

The ID is 10 random characters from nanoid's 64-character alphabet, about 10^18 combinations, so links can't be found by guessing. Link passwords are hashed with bcrypt.

A link made without an account belongs to nobody, so the API also returns a random management token. The browser keeps it and the database stores only its hash. You need it to delete the link later or to move it into an account after logging in. Otherwise anyone who received the link could delete it.

## 2. Opening a link

There are two calls:

1. `GET /content/:id` returns what the page needs to draw itself, such as the type and whether a password is required. It does not count as a view.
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

The owner can always open their own link, and it isn't counted.

Text comes back in the response. For a file, the response has a download address that works for 5 minutes. The API fetches the file from Cloudinary and passes it on. Signed Cloudinary URLs would save that trip, but downloads through them arrived as `file.pdf` instead of `report.pdf`. Files are always sent as downloads and never displayed on the LinkVault domain, so an uploaded HTML file can't run scripts there.

## 3. Expiring and deleting

Expiry is checked every time a link is opened, so a link stops working at its exact end time whether or not any job has run.

Cleaning up is separate. When a link is deleted, its text, recipients and viewer records are erased at once. Expired links get the same treatment from the cleanup job, which runs every 10 minutes. Stored files are removed at least 10 minutes after that, so a download that is already allowed can finish. If Cloudinary fails, the key is kept and the next run tries again.

The row itself stays, without the content, so an old link can say it has expired instead of that it never existed.

## 4. View limits

When creating a link you choose what the limit counts:

| Option | Counts | Same person means |
|---|---|---|
| Every open | each open, including reloads | not tracked |
| Each person once | browsers | same signed cookie |
| Each person once, login required | confirmed accounts | same account on any device |

### Handling simultaneous opens

Reading the count, comparing it and then adding one is not enough. Two requests can both read 8, both see room, and a link for 9 people lets in 10.

So `claimView` in [services/access.js](backend/services/access.js) does everything in one transaction that starts with:

```sql
SELECT * FROM links
WHERE id = $1 AND deleted_at IS NULL AND expires_at > now()
FOR UPDATE
```

1. `FOR UPDATE` locks the link row. Other requests for the same link wait here.
2. Expiry, identity, the person's own limit and the link limit are checked on the locked row.
3. For per-person counting, a row goes into `link_viewers`. Its primary key is `(link_id, viewer)`, so the same person opening two tabs is counted once.
4. Counters are updated and the transaction commits. The next request gets the lock, sees the new count and decides on that.

If any check fails, the whole thing rolls back. A `CHECK` constraint on `links` also stops the people count from going over the limit, in case the code ever gets it wrong.

One-time links use the same path. The first request marks the link as deleted and erases its text in the same transaction, and the next one finds nothing.

Requests give up after waiting 5 seconds for a lock and return 503. Nothing has been counted at that point, so retrying is safe.

I left Redis out of this. The count lives in PostgreSQL, and a row lock is released on commit or when the connection drops. A Redis lock can expire while the request holding it is still working, and it can't be committed together with the count.

One case is not covered: if the connection drops after a one-time link is erased but before the response arrives, the content is lost. Handling it would mean sometimes showing a secret twice, so I left it.

## 5. Sharing with specific people

A restricted link has a list of emails in `link_recipients`. To open it, a person has to be logged in with a listed email, and that email must be confirmed through Google or a link sent to it. Without the confirmation step, anyone could register with a friend's address and read what was meant for them.

`restricted` is its own column, not "has any recipients". Otherwise removing the last person would quietly make the link public.

Someone who isn't invited is turned away before the password step and can't see who else is on the list.

## 6. Accounts and sessions

A link made while logged in has a `user_id`. "My links", sharing by email and document search all need one. People sign up with an email and password, or with Google.

Login sets an HttpOnly cookie holding a signed JWT. The JWT contains only a session ID that points to a row in `sessions`.

A plain stateless JWT can't be cancelled: after logging out, a copied token would keep working until it expired. With the row, logging out, changing the password or "log out other devices" takes effect on the next request. It costs one query per logged-in request.

## 7. Document search

Links with an owner can also be asked questions. This works only for text, PDF and Word links that the owner marks as searchable. Password-protected and one-time links can't be, and a database constraint enforces it.

1. The link is marked `pending`. A worker claims it with `FOR UPDATE SKIP LOCKED`, so the `links` table doubles as the job queue. Failed jobs are tried up to 3 times.
2. Text is extracted, split into passages of about 1000 characters with some overlap, and embedded with Gemini. PDF passages keep their page number.
3. A question runs two searches, by vector similarity and by keyword. Vectors handle rephrased questions and keywords handle names and codes. The two rankings are combined with reciprocal rank fusion.
4. Gemini gets the best 6 passages and has to say which ones it used. If it names none, the answer is shown as not found.

The ownership filter is inside the search query, so another user's passages are never candidates. There is no approximate vector index on purpose. Each search covers one user's documents, where an exact scan is fast, and an approximate index filters after searching and could miss results.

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
