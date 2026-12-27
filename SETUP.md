# Local setup

## Requirements

Node.js 20.19 or newer. Everything else is optional in development.

## Start it

```bash
cd backend
cp .env.example .env
npm install
npm run dev
```

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. The dev server forwards `/api` to the backend on port 3000.

By default the backend uses an embedded PostgreSQL stored in `backend/.data`, and uploaded files go to `backend/.uploads`. Delete both folders to start fresh. Password reset and confirmation emails are printed in the backend terminal.

## Environment variables

These go in `backend/.env`. The frontend needs none.

| Variable | Default | Notes |
|---|---|---|
| `NODE_ENV` | `development` | Set to `production` on the server |
| `PORT` | `3000` | |
| `DATABASE_URL` | `pglite:.data` | A `postgresql://` address to use a real server |
| `DATABASE_SSL` | off locally, `verify` in production | `no-verify` for self-signed certificates |
| `JWT_SECRET` | dev value | Required in production, at least 32 characters |
| `FRONTEND_URL` | `http://localhost:5173` | Comma-separated if there are several |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | empty | Files are stored on disk without them |
| `MAX_FILE_SIZE` | `10485760` | In bytes |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | empty | Google sign-in |
| `BREVO_API_KEY`, `MAIL_FROM` | empty | Sending email |
| `GEMINI_API_KEY` | empty | Document search |
| `GEMINI_CHAT_MODEL`, `GEMINI_EMBED_MODEL` | see `.env.example` | |

Features without keys are hidden in the interface.

To generate a JWT secret:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

## Using your own PostgreSQL

Version 14 or newer. Create a database and point `DATABASE_URL` at it:

```bash
createdb linkvault
```

```
DATABASE_URL=postgresql://postgres:password@localhost:5432/linkvault
```

Tables are created when the backend starts. `npm run migrate` does the same without starting the server. Document search needs the `vector` extension. Without it, everything else still works.

## Google sign-in

Create an OAuth client of type "Web application" in [Google Cloud Console](https://console.cloud.google.com/auth/clients), add this redirect URI and put the client ID and secret in `.env`:

```
http://localhost:5173/api/auth/google/callback
```

## Tests

```bash
cd backend
npm test

cd ../frontend
npm test
npm run lint
```

To run the backend tests on a real server, use an empty database, because **the tests wipe it**:

```bash
TEST_DATABASE_URL=postgresql://postgres:password@localhost:5432/linkvault_test npm run test:postgres
```

`npm run eval` in `backend` checks document search answers against the real Gemini API, so it needs a key.

## Common problems

**Port 3000 is already in use.** Another backend is still running. Stop it, or change `PORT` and the proxy target in `frontend/vite.config.js`.

**"Request blocked: it did not come from the LinkVault site".** `FRONTEND_URL` doesn't match the address in your browser. `localhost` and `127.0.0.1` count as different.

**Google shows `redirect_uri_mismatch`.** The URI in Google Cloud has to match the one above exactly.

**Uploads fail with Cloudinary keys set.** Check the three values for extra spaces, or leave them empty to store files on disk.
