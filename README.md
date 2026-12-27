# LinkVault

LinkVault is a web app for sharing text and files through links that expire. You paste something or pick a file, choose how long it should live, and send the link. After that it is gone.

**Live:** https://linkvault-alpha.vercel.app
The API runs on Render's free tier and sleeps when idle, so the first load can take up to a minute.

## Features

- Share text, code or files up to 10 MB
- Expiry of up to one month, 10 minutes by default
- Password-protected links and one-time links
- View limits, counted per open or per person
- Share with specific people by email, each with their own view limit and end date
- Syntax highlighting with language detection
- QR code for every link
- Email and password login, or Google sign-in
- "My links" page to search, filter, manage and delete links
- Ask questions about your own documents and get answers with sources (optional, uses Gemini)

You don't need an account to create a basic link. Managing links from any device, sharing by email and asking questions do need one.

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

## Architecture

```mermaid
flowchart LR
  B[Browser] --> V[Vercel]
  V -->|"/api"| R[Express on Render]
  R --> P[(PostgreSQL)]
  R --> C[Cloudinary]
  R --> G["Google, Gemini, Brevo"]
```

Vercel serves the React app and forwards `/api` to the backend, so the browser only ever talks to one domain. That keeps the login cookie first-party and means the API needs no CORS setup.

The part that took the most care is the view limit. If a link allows 9 people and 10 open it at the same moment, exactly 9 should get in. [ARCHITECTURE.md](ARCHITECTURE.md) explains how that works, along with the schema, sessions, file handling and document search.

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

[SETUP.md](SETUP.md) covers environment variables, using a real PostgreSQL server and common problems. [DEPLOY.md](DEPLOY.md) covers Render and Vercel.

## Tests

```bash
cd backend && npm test
cd frontend && npm test
```

Backend tests run against the embedded database. CI runs the same tests on a real PostgreSQL server, which matters for the concurrency tests because the embedded one has a single connection.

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

## Known limitations

- 10 MB per file, which is what Cloudinary's free plan allows. Executables and scripts such as `.exe` and `.bat` are rejected.
- Files are stored privately but not end-to-end encrypted, so the server can read them.
- "Each person once" without login really means each browser. Someone using a private window counts as a new person.
- People you share with are not emailed. You send them the link yourself.
- Scanned PDFs can't be searched because there is no OCR.
- Rate limits are kept in memory, so running more than one backend instance would need a shared store such as Redis.

## Author

Abhinav Nagar

Started as a Design Lab assignment in February 2026 and reworked later that year.
