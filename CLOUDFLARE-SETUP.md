# Make Asylium accounts work on Cloudflare Workers

The public website is static HTML/CSS/JS. The old `server.py` backend is for a Python host and does not run inside a Cloudflare Worker. This project now includes `worker.js`, a Cloudflare Worker API that implements the same `/api/*` endpoints used by `public/app.js`, with Cloudflare D1 for persistent users, applications, and sessions.

## Deploy once from the project folder

1. Install Node.js, then run `npm install -D wrangler`.
2. Log in: `npx wrangler login`.
3. Create the database: `npx wrangler d1 create asylium-distro`.
4. Copy the `database_id` returned by Cloudflare into `wrangler.toml`, replacing `REPLACE_WITH_YOUR_D1_DATABASE_ID`.
5. Create the tables: `npx wrangler d1 execute asylium-distro --remote --file=./schema.sql`.
6. Set the admin password as a Worker secret (do not put it in source code): `npx wrangler secret put ADMIN_PASSWORD`. Enter a new strong password of at least 10 characters.
7. Set the admin username: `npx wrangler secret put ADMIN_USER` and enter `asylium` (or use the default).
8. Deploy: `npx wrangler deploy`.

The deployment uses the same Worker name (`asylium-distro`) and should update the existing Worker only if you are logged into the Cloudflare account that owns it and that is the Worker name currently deployed. If the existing Worker has a different name, change `name` in `wrangler.toml` to its exact Worker name before deploying.

## Account flow

- The first API request creates the admin user from the `ADMIN_USER` and `ADMIN_PASSWORD` Worker secrets.
- Artists submit the existing Apply form. Applications are saved in D1.
- Admin signs in at `/login.html`, then reviews applications at `/admin.html`.
- Approving an application creates a client login. The admin page displays the generated username and temporary password once; share those securely with the client.
- Clients sign in at `/login.html` and can change their password in `/dashboard.html`.

## Important limitations

- This Worker backend does not send email yet. Approval credentials are shown in the admin panel for you to deliver securely. To automate email, connect an email provider (for example, Resend) and add its API key as a Worker secret.
- The dashboard's release/stream/royalty figures remain demo content; this account backend does not distribute music to stores or create real streaming statistics.
- The `server.py` + `.env` setup remains available for a separate Python host, but do not expose `.env` publicly. Rotate any password that has been shared in a chat or source archive.
