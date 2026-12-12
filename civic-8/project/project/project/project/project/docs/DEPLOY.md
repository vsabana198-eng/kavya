# Deploying CivicLadder (Render, free tier)

The app is one service: Express serves the API and the built frontend on the same
port. No database server is needed — data lives in a SQLite file on disk.

## 1. Create the service

1. Push this repo (or just the `finale` branch) to GitHub.
2. In Render: **New → Blueprint**, pick the repo/branch. `render.yaml` in the root
   is detected and fills in most things.
3. Confirm the settings (already in `render.yaml`):
   - **Build:** `npm ci && npm run build`
   - **Start:** `npm start`
   - **Health check path:** `/api/health`
   - **Env vars:** `OFFICER_PIN` (auto-generated — read the value in the dashboard,
     you need it for the officer console), `SEED=1`, `FILE_LIMIT_PER_HOUR=5`.

### Finale branch

Deploy the `finale` branch as a **separate service** (New → Blueprint on that
branch, or Blueprint → Environment → change Branch). Keep the main branch service
untouched so the demo data and URLs stay stable. Give the finale service its own
`OFFICER_PIN`.

## 2. Free-tier caveat: the data resets

On the free plan the disk is **ephemeral**: every deploy or restart wipes
`/var/data`, so filed complaints disappear. This is fine for a demo because:

- `SEED=1` re-seeds labelled sample data on an empty DB, so the app never looks
  broken.
- A persistent disk (or a paid plan) keeps data across restarts if you need that.

Say "data resets on redeploy" in any demo, and don't file something you need to
keep.

## 3. Keep it awake: UptimeRobot ping

Free Render services spin down after 15 idle minutes; the first visitor then waits
~50 seconds. To avoid that:

1. Create a free account at uptimerobot.com.
2. **Add New Monitor → HTTP(s)**, URL: `https://YOUR-SERVICE.onrender.com/api/health`,
   interval: **5 minutes**.
3. The deep health check is cheap and is never rate-limited.

## 4. Verify the deploy

Run these against `https://YOUR-SERVICE.onrender.com`:

1. `GET /api/health` → JSON with `"ok": true`, a `version`, `uptimeSec` and a
   `db.complaints` count (sample data present if `SEED=1`).
2. Open `/` → file a complaint by voice or text → note the `CL-####` id.
3. Open `/officer` → sign in with the `OFFICER_PIN` from the dashboard →
   acknowledge and resolve that id.
4. Reload `/` → the complaint still shows, now marked resolved and asking
   "Was it fixed?".
5. Offline test (real device, Chrome/Android): load the site once, turn on
   aeroplane mode, file a complaint → it is queued; go back online → it sends
   itself and keeps the same id.
6. "New version" banner: with the site open, deploy a new commit → within a
   minute a "New version, tap to refresh" bar appears; tapping it loads the new
   version. It never appears on a first visit.
