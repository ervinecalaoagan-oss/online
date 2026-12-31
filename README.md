# Virtual Government Assistant: online application system

## Two separate links
- **Apply (no login):** `http://localhost:3000/` Anyone can fill out the form. After submitting they get a reference number to track their status.
- **Administrator (login required):** `http://localhost:3000/admin` Only you have the password. See every application, open its details, change its status, add remarks, or remove it.

When hosted online it is the same: `your-domain.com/` and `your-domain.com/admin`.

## Easiest way to run it (Windows)
Install Node.js first (nodejs.org, the LTS version). Then:
- **start-background.bat**: runs the system in the background (no window) and opens both pages. You can close its window and the system keeps running.
- **stop.bat**: stops the system.
- **auto-start-on-login.bat**: the system starts by itself whenever you turn on the computer. **remove-auto-start.bat** undoes this.
- **start.bat**: runs the system in a visible window. It stops when you close the window.
- Errors are logged in `data/server.log`.

Never double-click index.html directly. The server must be running.

The system stops when the computer is off or asleep or has no network. For 24/7 access it needs to be hosted (see below).

## Admin login
Default on first run: username `administrator`, password `P@ssw0rd`. **Change it right away** in the Account tab of the admin page. You can also set it before the first run:
```
ADMIN_USER=your_username ADMIN_PASS=a_long_password node server.js
```
(This only works while there is no admin yet in `data/db.json`.)

## Spam protection
Because applying is open to everyone, each device/IP is limited to 10 applications per hour and there is a hidden trap for bots. Fake applications can still get through, so review what arrives.

## Hosting online

### Option A: Cloudflare Workers (Wrangler + D1)
This folder is ready for Cloudflare Workers using `wrangler.toml`, `src/worker.js`, `schema.sql`, and the static files in `public/`.

Run these commands inside the `mj` folder:
```bash
# 1. Log in to Cloudflare
npx wrangler login

# 2. Create the D1 database and copy the returned database_id into wrangler.toml
npx wrangler d1 create mj-assistance-db

# 3. Create the database tables in Cloudflare
npm run cf:db:init:remote

# 4. Set a strong session secret (paste a long random string when prompted)
npx wrangler secret put SECRET

# Optional: custom initial admin credentials (only used before the first admin is created)
# npx wrangler secret put ADMIN_USER
# npx wrangler secret put ADMIN_PASS

# 5. Deploy
npm run cf:deploy
```

To test locally with Wrangler:
```bash
# Copy .dev.vars.example to .dev.vars and set SECRET
npm run cf:db:init
npm run cf:dev
```
Note: On Windows PowerShell, use `npm.cmd` and `npx.cmd` if script execution is disabled.

Your existing local Node.js server (`server.js` and the `.bat` files) still works as before. Local data in `data/db.json` is separate from Cloudflare D1.

### Option B: VPS / Railway / Render
You need hosting with **HTTPS and permanent storage**.
1. **VPS** (DigitalOcean, Vultr, Contabo): the most reliable. Upload the folder, run it with `pm2` or `systemd`, and add HTTPS with Caddy or Nginx.
2. **Railway or Render**: possible, but you need a persistent disk and `DATA_DIR` must point to it. Without one, data is erased on every restart.

| Environment variable | Purpose |
|---|---|
| `PORT` | server port (default 3000) |
| `DATA_DIR` | database folder |
| `COOKIE_SECURE=1` | set when using HTTPS |
| `TRUST_PROXY=1` | set when behind a proxy |
| `SECRET` | optional |

## Backup
Copy the whole `data/` folder regularly. That is your database.

## Privacy
The form collects personal information. Use HTTPS, keep the admin password private, and protect the data (Data Privacy Act, RA 10173).
