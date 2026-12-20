# Asylium Distro — Cloudflare Worker build

This package combines the redesigned 3D dashboard with Cloudflare Workers and D1. No Python server is required.

## Deploy
1. Install Node.js 20+ and run `npm install`.
2. `npx wrangler login`
3. Create D1: `npx wrangler d1 create steep-bonus-e72f`
4. Paste the returned database ID into `wrangler.toml` replacing `REPLACE_WITH_YOUR_D1_DATABASE_ID`.
5. Initialize tables: `npx wrangler d1 execute steep-bonus-e72f --remote --file=./schema.sql`
6. Set a NEW admin password: `npx wrangler secret put ADMIN_PASSWORD` (10+ characters).
7. Deploy: `npx wrangler deploy`

The Worker name remains `steep-bonus-e72f`. Keep existing domain/route settings in Cloudflare. The schema uses IF NOT EXISTS so existing users/applications/sessions are preserved.

Dashboard includes real empty-state catalog, releases, store delivery status, and private API keys. Import endpoint: POST `/api/releases/bulk` with `Authorization: Bearer asy_...` and JSON `{"releases":[{"external_id":"label-001","title":"Song","artist":"Artist","tracks":[{"title":"Song"}],"stores":["Spotify"]}]}`.

Store delivery statuses are recorded by admin/API; actual audio delivery to DSPs requires a delivery-partner integration. Never commit secrets.
