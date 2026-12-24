# LinkVault

Share text and files through links that expire. Shared code is recognised and coloured in 21 languages. A link can have a password, a view limit, or open exactly once. It can also be limited to specific people, each with their own view limit and end date. Signed-in users can also ask questions about their own documents and get answers with sources.

**Live:** https://linkvault-alpha.vercel.app

## How it works

```mermaid
flowchart LR
  B[Browser] -->|site and /api| V[Vercel]
  V -->|proxies /api| R[Express API on Render]
  R --> P[(Postgres + pgvector)]
  R -->|private upload| C[Cloudinary]
  B -->|5-minute signed URL| C
  R -->|sign-in| O[Google]
  R -.->|only searchable links| G[Gemini API]
```

| Part | Choice | Reason |
|---|---|---|
| View limits | A row lock, checks and counts in one transaction | Checking and counting separately lets simultaneous visitors through. |
| Opening a link | `GET` describes it, `POST` opens it | Chat apps fetch links to build previews. A `GET` that counted views would use up one-time links. |
| Files | Private objects, signed URLs valid for 5 minutes | A permanent file URL would outlive the link's expiry. |
| Login | A signed cookie that points to a session row | The signature rejects forgeries without a query. The row lets logout, a password change or "log out other devices" end a login at once, which a JWT alone cannot do. |
| Background work | A Postgres queue using `FOR UPDATE SKIP LOCKED` | Survives restarts and supports several workers without running Redis for a few jobs a day. |
| Vectors | pgvector in the same database | Deleting a link and its embeddings is one transaction, and access rules are ordinary SQL. |

## What a view limit counts

| Setting | "9" means | Who is the same person |
|---|---|---|
| Every open | 9 opens | Nobody: a reload counts again |
| Each person once | 9 browsers | The same browser, through a signed HttpOnly cookie |
| Each person once, login required | 9 confirmed accounts | The same account, on any device |

- Someone who already has a place can come back even when the link is full, until it expires.
- Counting browsers needs no login, but a private window or a second device takes another place. It can never let in more browsers than the limit. For a strict count of people, require login. Links for specific people always count accounts.
- A visitor without cookies is refused, because every reload would take someone's place.
- A limit on a listed person counts that person's opens, next to the limit on people.
- Wrong passwords, refused visitors and the owner are never counted.

## Ten people open a link with nine places at the same moment

Each open is one transaction:

1. `SELECT ... FOR UPDATE` locks the link's row. Postgres gives it to one request and the others wait.
2. It checks expiry, identity, the person's own limit and whether they are new. The primary key `(link_id, viewer)` means one person cannot be added twice from two tabs.
3. It counts the open and commits, or rolls everything back.
4. The next request gets the lock, and Postgres **reads the row again**, so it decides on the latest count. The tenth person sees 9 of 9 and is refused.

A one-time link works the same way: the first request erases the content, and the second finds nothing. A `CHECK` constraint also refuses a tenth person if the code ever has a bug. Every change to who has access locks the link row first, so opening, editing and deleting cannot deadlock. A request that waits more than 5 seconds gets a "busy" answer and nothing is counted.

There is no Redis lock. The lock has to protect rows in Postgres, and Postgres releases it on commit or if the server crashes. A Redis lock can expire while its holder is still working, and could not commit together with the count.

A one-time link is opened **at most** once. If the network drops after the content is erased but before it arrives, it is lost, because showing a secret twice is the worse failure.

## Sharing with specific people

- A person must log in with the listed email **and** that email must be confirmed, by Google or by an emailed link. Without this check, anyone could register your friend's address and open the link.
- Views and end dates are optional and set per person. The owner can change or remove access at any time, and it applies to the next open. A file download already started from a 5-minute link is not interrupted.
- Removing the last person leaves the link private. Making it public is a separate choice.
- Someone who is not invited is refused before the password step and never learns who is listed.
- If someone registered an address without confirming it, the real owner signing in with Google (or resetting the password) takes the account over and closes every earlier way in.

## Web security

| Attack | Protection |
|---|---|
| XSS | React escapes shared text. A Content Security Policy allows only this site's own scripts. The login cookie is HttpOnly, so a script could not read it anyway. Files always download and never open on this site. |
| CSRF | `SameSite=Lax` cookie, an `Origin` check, and a custom header that other sites cannot send without permission the API never gives. |
| Forged or stolen tokens | Fixed algorithm, issuer, purpose and expiry. Logging out makes a copied cookie useless. `__Host-` cookie in production. |
| OAuth attacks | `state`, `nonce` and PKCE. The Google token's signature is checked. Return addresses are limited to this site. |
| Password guessing | Limits by address, by account and by link. |

## Asking questions about documents

Off by default for every link, and hidden completely when the server has no `GEMINI_API_KEY`.

1. The owner makes a text, PDF or Word link searchable. A worker extracts the text, splits it by page, embeds it and stores the passages.
2. A question runs a meaning search and a keyword search over **that user's active links only**. The access filter is inside the query, so a passage the user may not read is never a candidate. The two rankings are merged with reciprocal rank fusion.
3. The model answers from the top passages and must name the ones it used. An answer that cites nothing real is shown as "not found".
4. When a link is deleted or expires, its passages and embeddings go too.

Password-protected and one-time links cannot be made searchable. A database constraint enforces this as well as the API.

## Run it locally

Needs Node 20.19 or newer. No database install and no accounts are required: it uses an embedded Postgres and stores files on disk.

```bash
cd backend  && cp .env.example .env && npm install && npm run dev
cd frontend && npm install && npm run dev      # http://localhost:5173
```

Add `GEMINI_API_KEY` to `backend/.env` to try document search. Password reset and email confirmation links are printed in the backend console.

## Tests

```bash
cd backend
npm test                                                    # embedded Postgres with pgvector
TEST_DATABASE_URL=postgresql://... npm run test:postgres    # a real server. This WIPES that database.
npm run eval                                                # answer quality on the real Gemini API
cd ../frontend && npm test                                  # language detection
```

The tests cover simultaneous opens, counting people, per-person limits, Google sign-in, account takeover attempts, Cloudinary deletion, link ownership, password guessing, session revocation, upgrading a v1 database, and keeping users' documents apart. They use a stand-in for Gemini, so they check the pipeline and access rules. `npm run eval` measures answer quality.

## Limits

- Rate-limit counters are in memory, which is right for one instance. Running several is when Redis becomes worth adding.
- Links last at most one month.
- Recipients are not emailed. The owner sends the link.
- Cleanup runs while the server is awake. On a sleeping free server, expired files are unreachable at once but leave Cloudinary the next time it wakes.
- Files are limited to 10 MB, Cloudinary's free limit for raw files. Programs and scripts such as `.exe` and `.bat` are refused.
- Downloads pass through the API, which keeps file names and hides storage addresses but uses its bandwidth.
- Scanned PDFs are not searchable because there is no OCR.
- Files are not end-to-end encrypted. The server can read what it stores.
- Render's free server sleeps after 15 minutes, so the first request afterwards can take about a minute.

Deployment steps are in [DEPLOY.md](DEPLOY.md).
