# Deployment

The live version uses Neon for the database, Render for the backend and Vercel for the frontend. Pushing to `main` deploys both.

## Database

Create a PostgreSQL database on [Neon](https://neon.tech) and copy the connection string. Neon includes pgvector, which document search needs. Tables are created on the first start.

## Backend (Render)

Create a Blueprint from the repository. `render.yaml` has the settings, and Render asks for the variables. To set it up by hand, use:

| Setting | Value |
|---|---|
| Root directory | `backend` |
| Build command | `npm ci --omit=dev` |
| Start command | `npm start` |
| Health check path | `/health` |

Variables needed in production:

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `DATABASE_URL` | From Neon |
| `JWT_SECRET` | At least 32 random characters |
| `FRONTEND_URL` | The Vercel address, for example `https://linkvault-alpha.vercel.app` |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | From the Cloudinary dashboard |

The server refuses to start if `DATABASE_URL`, `JWT_SECRET` or `FRONTEND_URL` is missing, or if the secret is too short. The log says which.

The optional ones are listed in [SETUP.md](SETUP.md#environment-variables).

### Google sign-in

Add the production redirect URI to the OAuth client. It uses the site address, not the Render one:

```
https://linkvault-alpha.vercel.app/api/auth/google/callback
```

Publish the app in Google Cloud, otherwise only listed test users can sign in.

### Email

`MAIL_FROM` must be a sender confirmed in Brevo. Brevo can block API calls from unknown IP addresses, so add Render's outbound addresses under Authorized IPs.

Sharing with specific people needs Google sign-in or email to be set up, since it relies on confirmed addresses.

## Frontend (Vercel)

1. Import the repository and set the root directory to `frontend`.
2. In `frontend/vercel.json`, change the `/api` destination to your Render address.
3. Deploy. There are no environment variables.

Preview deployments can load pages but can't log in or upload, because the backend only accepts writes from `FRONTEND_URL`.

## After deploying

`/api/config` on the live site shows which features are on. Then check:

- [ ] Register, reload, still logged in
- [ ] A one-time link opens once
- [ ] A file uploads, and downloads with its original name
- [ ] Google sign-in works
- [ ] "Forgot password" sends an email
- [ ] A deleted file is gone from Cloudinary after about 20 minutes

## Troubleshooting

| Problem | Likely cause |
|---|---|
| `Invalid configuration` in the Render log | A required variable is missing |
| Certificate error in the log | Set `DATABASE_SSL=no-verify` if the provider uses a self-signed certificate |
| Pages load but every request fails | Wrong backend address in `frontend/vercel.json` |
| "Request blocked" when saving anything | `FRONTEND_URL` doesn't match the site address |
| Emails don't arrive | Look for `Email failed` in the log, then check the sender and Authorized IPs in Brevo |
| Files disappear late | Cleanup only runs while the free server is awake |
