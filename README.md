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
