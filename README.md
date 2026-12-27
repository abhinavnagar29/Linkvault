# LinkVault

Share text and files through links that expire, with view limits that hold even when everyone clicks at once.

**Live:** https://linkvault-alpha.vercel.app

If you send someone a password on WhatsApp, it is still in the chat next year. With LinkVault you paste the password, get a link and send that. The link can stop working after 10 minutes, after one view, or after 9 people have opened it, and forwarding it doesn't bring it back.

## Highlights

- **Exact view limits under load.** 100 browsers raced for 9 places, five times over. Exactly 9 got in every time. Row locks in PostgreSQL do the work, with a database constraint behind them.
- **One-time means one time.** When 10 people open a one-time link together, one gets the content and nine are told it is gone.
- **Sharing by verified identity.** A link can be limited to specific people, each with their own view limit and end date. Knowing the address is not enough: it has to be confirmed through Google or email.
- **Logins that can be revoked.** Logging out or changing the password ends a session on the server, so a copied cookie stops working.
- **Private document search.** Ask questions about your own PDFs, Word files and notes. Search combines pgvector similarity with PostgreSQL full-text ranking, and every answer has to cite its source.
- **Tested where it counts.** Over 90 automated tests cover races, account takeover, password guessing, CSRF and upgrades. CI runs them on every push to `main`, against a real PostgreSQL server.

## What happens to a link

1. You paste text or pick a file (up to 10 MB) and choose when it expires. You can also add a password, a view limit or one-time view.
2. The backend stores text in PostgreSQL and files in Cloudinary, and gives you a link like `/view/V1StGXR8_Z` with a QR code.
3. Whoever has the link opens it. The backend checks expiry, views left and the password before it sends anything.
4. At the end date, or when you delete it, the text or file is erased. One-time text is erased in the same transaction that reads it.

You can do all of this without an account.

## Features

- Expiry of 10 minutes, 1 hour, 1 day, 1 week, or any date within a month
- Link passwords and one-time links
- View limits that count every open, or each person once
- Links that only certain email addresses can open, each with its own view limit and end date
- Code is detected and highlighted (21 languages)
- Email login and Google sign-in
- "My links" page to search, filter, change access and delete
- Ask questions about your own PDFs, Word files and text, using Gemini

## Architecture

```mermaid
flowchart LR
  B[Browser] --> V[Vercel]
  V -->|"/api"| R[Express on Render]
  R --> P[(PostgreSQL)]
  R --> C[Cloudinary]
  R --> G["Google, Gemini, Brevo"]
```

Google, Gemini and Brevo are optional. Without their keys, sign-in with Google, document questions and emails are switched off and hidden.

[ARCHITECTURE.md](ARCHITECTURE.md) follows a link through the code and shows how the view limit lets in exactly 9 of 10 people who arrive together.

## How it does it

### 9 places, 10 people, same moment

Every open runs in one transaction that locks the link's row first:

```sql
SELECT * FROM links WHERE id = $1 AND deleted_at IS NULL AND expires_at > now() FOR UPDATE;
INSERT INTO link_viewers (link_id, viewer) VALUES ($1, $2) ON CONFLICT DO NOTHING;
UPDATE links SET view_count = view_count + 1, viewer_count = viewer_count + $2 WHERE id = $1;
```

PostgreSQL hands the lock to one request at a time, and each one sees the count the previous one left. The tenth person finds 9 of 9 and the transaction rolls back. The primary key on `link_viewers` makes a person with four tabs open count once, and someone who already has a place can come back.

### Links that survive chat previews

WhatsApp and Slack open every link to build a preview, which would burn a one-time link before anyone read it. Here `GET` only describes the link. The content comes from a separate `POST`, and that is the only call that uses a view.

### Files with no public address

Files are stored in Cloudinary as private objects. Opening a link gives a signed download address that works for 5 minutes, and the API sends the file under its original name. A cleanup job erases expired files and retries any deletion that fails.

### Logins that end when you say so

The login cookie is a signed token holding only a session ID. The signature rejects forgeries without touching the database, and the session row makes logout, password changes and "log out other devices" take effect on the next request. The cookie is HttpOnly, and writes also need the right `Origin` and a custom header, which stops other sites from acting for a logged-in user.

### Answers that come from your documents

A background worker splits a document into passages, embeds them with Gemini and stores them next to the link. A question runs a vector search for meaning and a full-text search for exact names and codes, then merges both rankings. The query only ever looks at documents the user owns, and an answer that cites no passage is shown as "not found". The job queue is PostgreSQL too, using `FOR UPDATE SKIP LOCKED`.

## Tech stack

| Layer | Used |
|---|---|
| Frontend | React 19, Vite, Tailwind CSS 4, Axios |
| Backend | Node.js, Express 4 |
| Database | PostgreSQL with pgvector |
| File storage | Cloudinary (local disk in development) |
| Auth | Cookie sessions, bcrypt, Google OAuth |
| Email | Brevo |
| Hosting | Vercel, Render, Neon |

## Running locally

You need Node.js 20.19 or newer. PostgreSQL and Cloudinary are not needed for development: the backend falls back to an embedded database and saves files to disk.

```bash
git clone https://github.com/abhinavnagar29/Linkvault.git
cd Linkvault

# terminal 1
cd backend
cp .env.example .env
npm install
npm run dev

# terminal 2
cd frontend
npm install
npm run dev
```

Open http://localhost:5173.

Environment variables are listed in `backend/.env.example`. Password reset and confirmation emails are printed in the backend terminal when Brevo is not configured.

## Tests

```bash
cd backend && npm test
cd frontend && npm test
```

`npm test` uses the embedded database, which has a single connection, so requests never really overlap. CI runs the same tests on PostgreSQL 17, where they do.

## API

All routes are under `/api`. Requests that change something must come from the site itself and carry an `X-Requested-With: linkvault` header.

| Method | Route | Purpose |
|---|---|---|
| POST | `/upload` | Create a text or file link |
| GET | `/content/:id` | Link details, does not use a view |
| POST | `/content/:id/open` | Open the link, uses a view |
| GET | `/links` | Your links |
| DELETE | `/links/:id` | Delete a link |
| PUT | `/links/claim` | Move links made while logged out into your account |
| PUT | `/links/:id/searchable` | Turn document search on or off for a link |
| GET, PUT | `/links/:id/access` | See or change who can open a link |
| POST | `/links/:id/recipients` | Add a person or change their limits |
| DELETE | `/links/:id/recipients/:recipientId` | Remove a person |
| POST | `/ask` | Ask a question about your documents |
| POST | `/auth/register`, `/auth/login`, `/auth/logout` | Account basics |
| GET | `/auth/me`, `/auth/google` | Current user, start Google sign-in |
| POST | `/auth/forgot-password`, `/auth/reset-password` | Password reset |
| POST | `/auth/send-verification`, `/auth/verify-email` | Confirm an email address |
| GET | `/profile` | Account details |
| PUT | `/profile/email`, `/profile/password` | Change email or password |
| DELETE | `/profile/sessions` | Log out other devices |

## Project structure

```
backend/
  config/       environment variables
  db/           connection pool and migration runner
  middleware/   auth, validation, rate limits, errors
  migrations/   SQL, applied on startup
  routes/       one file per resource
  services/     access rules, storage, sessions, email, search
  tests/
  eval/         answer quality check for document search
frontend/
  src/pages/
  src/components/
  src/contexts/
  src/utils/
```

## Author

Abhinav Nagar

Started as a Design Lab assignment in February 2026 and reworked later that year.
