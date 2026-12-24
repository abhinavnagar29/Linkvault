# Deploying LinkVault

Deploy the backend first, then the frontend. The old frontend stops working once the new backend is live, so do both in one sitting.

## Before upgrading the existing deployment

- **Back up the database.** The first start changes the tables in place and erases the text of links that were already deleted. Rolling back to v1 needs the backup.
- Everyone has to log in again.
- Anonymous links made before the upgrade still open, but can no longer be deleted or claimed by anyone, because nothing proves who made them. They expire as usual.

## Put the code on GitHub

Render and Vercel deploy from GitHub. Clone your existing LinkVault repository into a new folder, work on a branch, and replace its files with these. The old version stays in the history.

```powershell
git clone https://github.com/YOUR-NAME/YOUR-REPO.git linkvault-repo
cd linkvault-repo
git checkout -b v2
git rm -r -q .
robocopy "PATH\TO\linkvault-v2" . /E /XD node_modules dist .data .uploads .git /XF .env
git add -A
git status
```

`robocopy` reports success with exit codes 0 to 7. Check that `git status` lists no `.env`, then:

```powershell
git commit -m "LinkVault v2"
git push -u origin v2
```

GitHub runs the tests. Merge `v2` into `main` only when you are ready to go live, because Render and Vercel deploy `main` automatically. **If a `.env` was ever committed in the old repository, replace those keys**, since history keeps them.

## 1. Database

Any Postgres 14 or newer works. Document search also needs the `vector` extension, which [Neon](https://neon.tech) and Supabase include. Without it the app still runs and hides that feature.

Render's own free Postgres is deleted soon after 30 days, so use another provider for anything you want to keep.

## 2. Backend on Render

**Existing service:** check the root directory is `backend`, then set:

| Setting | Value |
|---|---|
| Build command | `npm ci --omit=dev` |
| Start command | `npm start` |
| Health check path | `/health` |

**New service:** choose New > Blueprint and pick this repository. `render.yaml` fills these in.

Environment variables:

| Name | Required | Value |
|---|---|---|
| `NODE_ENV` | yes | `production` |
| `DATABASE_URL` | yes | Connection string from your provider |
| `JWT_SECRET` | yes | 32 or more random characters. The server refuses to start with less. |
| `FRONTEND_URL` | yes | `https://linkvault-alpha.vercel.app`. Separate several with commas. |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | for files | From the Cloudinary dashboard |
| `DATABASE_SSL` | sometimes | `no-verify` if the log reports a self-signed certificate, as Render Postgres does |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | see below | Turns on Google sign-in |
| `GEMINI_API_KEY` | no | Turns on document search |
| `BREVO_API_KEY`, `MAIL_FROM` | no | Turns on password reset, email confirmation and email changes. `MAIL_FROM` must be a sender verified in Brevo. |

Sharing with specific people needs Google sign-in, Brevo or both, because it depends on confirmed emails. With neither, the option is hidden.

### Google sign-in

1. In [Google Cloud Console](https://console.cloud.google.com/auth/clients), create a project, fill in the consent screen as **External**, and create an OAuth client of type **Web application**.
2. Add this authorised redirect URI, using the site address and not the Render one:
   `https://linkvault-alpha.vercel.app/api/auth/google/callback`
   For local use, also add `http://localhost:5173/api/auth/google/callback`.
3. Copy the client ID and secret into Render.
4. Publish the app from the consent screen. While it is in testing, only listed test users can sign in. The basic `openid email` scopes need no review.

If `FRONTEND_URL` lists several addresses, Google sign-in uses the first.

Open `https://YOUR-SERVICE.onrender.com/health/ready`. It lists which features are on.

## 3. Frontend on Vercel

1. Set the root directory to `frontend`. Vercel detects Vite. No environment variables are needed.
2. If your Render address is not `linkvault-backend-dlzj.onrender.com`, change it in `frontend/vercel.json`.
3. Deploy.

Preview deployments can load pages but not log in or upload, because the backend accepts writes only from `FRONTEND_URL`.

## 4. Check it

- [ ] Open `https://linkvault-alpha.vercel.app/api/config`. It must show JSON. If it shows "Just a moment", Render's bot protection is stopping Vercel, and the site cannot work through this proxy until that is solved.
- [ ] Register, reload the page, and you are still logged in
- [ ] Share a one-time text link and open it in a private window. Reloading says it is gone.
- [ ] Paste some code and open the link. It is coloured, and the Syntax button turns that off.
- [ ] Upload a file close to 10 MB, then download it. If it fails with 413, Vercel limits uploads through its proxy: set `MAX_FILE_SIZE` on Render to a lower number of bytes, such as `4000000`, and the site shows the new limit.
- [ ] After 20 idle minutes, open the site. It says the server is waking up and then works.
- [ ] Delete a file link. The file leaves Cloudinary 10 to 20 minutes later, while the server is awake.
- [ ] Sign in with Google, share a link with a second address of yours, and open it from that account
- [ ] Share a link for 1 person, open it twice in one browser, then in a private window, which must be refused
- [ ] The downloaded file keeps its original name
- [ ] In Cloudinary, the file's delivery type is `authenticated`
- [ ] If Gemini is on: make a PDF searchable and ask about it

## If something is wrong

| What you see | Cause |
|---|---|
| Render log: `Invalid configuration` | It lists the missing variables |
| `Request blocked: it did not come from the LinkVault site` | `FRONTEND_URL` is not exactly the address in the browser |
| Pages load, but nothing else works | The Render address in `frontend/vercel.json` is wrong |
| `redirect_uri_mismatch` from Google | The redirect URI is not exactly the one above |
| "Only specific people" is missing | Set up Google sign-in or Brevo |
| File sharing is not available | A Cloudinary variable is missing |
