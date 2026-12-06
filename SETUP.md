# NETFIX AI — Setup & Access Guide (self-hosted PostgreSQL)

The app runs on your own server: Next.js 16 + **your PostgreSQL** + Better Auth.
There is **no Neon and no Vercel Blob dependency** any more — the database is any
PostgreSQL 14+ server and uploaded files are stored on the server's disk.

## 0. Windows: one-click setup

1. Double-click **`setup-windows.bat`** in the project folder (accept the
   administrator prompt). It installs whatever is missing — Node.js, pnpm, the
   pgvector extension (compiled from the official source with the Visual Studio
   C++ Build Tools, installed automatically) — then creates the database, writes
   `.env.local`, installs packages, creates all tables and the admin login.
2. Afterwards start the app any time with **`start-windows.bat`**.

Defaults: PostgreSQL found under `C:\Program Files\PostgreSQL\<newest>`, port
read from its `postgresql.conf` (fallback 5432), user `postgres`, password
`root@123` (asked again if wrong), database `NetfixAiNewSoft`.

## 0a. Windows Server: publish on IIS with HTTPS (vantacoreai.in)

Prerequisites: DNS `A @ -> 103.14.120.208` and `CNAME www -> vantacoreai.in`,
ports 80/443 open, win-acme extracted to
`C:\Users\Administrator\Downloads\win-acme.v2.2.9.1701.x64.pluggable`.

Copy the project to a permanent folder (e.g. `C:\Websites\vantacoreai-app`) and
double-click **`deploy-iis.bat`**. It runs the base setup above, then:

- writes production settings to `.env.local` (`BETTER_AUTH_URL=https://vantacoreai.in`,
  uploads in `C:\VantaCoreAI-Data\storage`)
- `pnpm build`, and a Windows service **VantaCoreAI** (WinSW) running
  `next start` on `127.0.0.1:3010`, auto-start and auto-restart
  (logs: `C:\VantaCoreAI-Data\logs`)
- installs IIS URL Rewrite + ARR if missing; IIS site **VantaCoreAI**
  (`C:\Websites\vantacoreai`, bindings vantacoreai.in + www) proxies to the service
- requests a Let's Encrypt certificate with win-acme, adds the https bindings,
  turns on http->https and www->apex redirects. Renewal is automatic.

If the service is already running and healthy, `deploy-iis.bat` leaves the app,
its build, the service XML and the database untouched and only checks/configures
IIS, ARR and SSL. After a code change run `deploy-iis.bat -Rebuild`
(setup, build, service restart). Every run writes a full log to
`C:\VantaCoreAI-Data\logs\deploy-<date>.log`.

### Module tables

The Property, GST and Email Intelligence modules have their own tables (74 in
`public`, 45 in the `gst` schema). `pnpm db:migrate` creates them too; on an
existing database run `pnpm db:modules` once. It only creates what is missing.
Totals afterwards: `public` 127, `gst` 45, `netfix_finance` 6.

### User rights (who may delete, export, print ...)

In the app: **Administration > User rights > Users**:
1. Add a user.
2. Open the user and set a login password. This activates them.
3. Use **Rights for ...** to give or take away View, Add, Edit, Delete, Approve, Export, Import, Print or Manage settings, per module.

Role rights are set under **Roles & permissions**. A user's own Allow / Deny wins over the role. The server enforces every right; a refused action returns a 403 with the reason. Users you add work on the same company data as you.

### Change the admin login

In the project folder, as administrator:

```bat
change-admin.bat new@email.com NewPassword
```

Renames the existing admin account in place (all its data stays), sets the new
password, signs out old sessions, updates `INITIAL_ADMIN_EMAIL`, `ADMIN_EMAIL`
and `ADMIN_PASSWORD` in `.env.local`, and restarts the VantaCoreAI service.

The two standard logins (Super administrator `manjesh3@gmail.com`, Administrator
`grk@marggroup.com`) are set in one go with **`setup-logins.bat`**. Other extra
logins: `node scripts/set-user.mjs --email=... --password=... --role=Administrator`.

## 0b. Manual quick start (local PostgreSQL)

Requirements: Node.js 20+, pnpm, PostgreSQL 14+ with the **pgvector** extension
(Windows: https://github.com/pgvector/pgvector#windows · Ubuntu: `apt install postgresql-16-pgvector`).

1. Create the database once: `CREATE DATABASE "NetfixAiNewSoft";`
2. `copy .env.example .env.local` (Linux/Mac: `cp`) and check `DATABASE_URL`:
   `postgresql://postgres:root%40123@localhost:5432/NetfixAiNewSoft`
   (`@` in the password must be written as `%40`). Set a long random `BETTER_AUTH_SECRET`.
3. `pnpm install`
4. `pnpm db:setup` — creates all tables (`db/migrations/*.sql`) and seeds the admin:
   **manjesh3@gmail.com / vohm@123**
5. `pnpm dev` → http://localhost:3000 (production: `pnpm build && pnpm start`)

| Command | What it does |
| --- | --- |
| `pnpm db:migrate` | Runs pending SQL migrations (idempotent, tracked in `schema_migrations`) |
| `pnpm db:seed` | Creates the admin, or resets its password if it exists |
| `pnpm db:seed -- --adopt-existing` | After restoring a Neon dump: renames the single existing account to the seed email so its data stays attached |
| `pnpm db:reset-password -- --password='New-Pass-123'` | Changes the admin password |

Email / Property / GST Intelligence tables are also created by the app itself on first use.

### Moving existing data from Neon (optional)

```bash
pg_dump "<neon direct connection string>" -Fc --no-owner --no-acl -f neon.dump
pg_restore -h localhost -p 5432 -U postgres -d NetfixAiNewSoft --no-owner --no-acl neon.dump
pnpm db:migrate
pnpm db:seed -- --adopt-existing
```

Old uploaded files: run once with the old token, it copies everything into `./storage`:
`BLOB_READ_WRITE_TOKEN=vercel_blob_rw_... node scripts/download-blob-files.mjs`

### File storage

Uploads are written under `STORAGE_DIR` (default `./storage`). Back this folder up
together with the database.

---

## 0c. Multi-organisation (Root Admin) upgrade

The data already in `DATABASE_URL` stays where it is and becomes organisation **1001, MARG Group**.
A separate master database, `SaaS_MasterDB`, holds the logins, the organisations, the plans and the billing.

1. Put these in `.env.local` on the server, **not** in Git:
   ```
   ROOT_ADMIN_EMAIL=<root admin email, not a MARG login>
   ROOT_ADMIN_INITIAL_PASSWORD=<temporary password>
   ```
2. Run `deploy-iis.bat -Rebuild` (or `pnpm db:migrate`, then `pnpm saas:bootstrap`, then `pnpm build`).
3. Sign in with the Root email. You must change the temporary password first.
4. Remove `ROOT_ADMIN_INITIAL_PASSWORD` from `.env.local`.

What to read next:
- Guide: `docs/user-guide/root-admin-and-organisation-guide.md`.
- Design and limits: `docs/erp-saas/phase-2-multi-organisation.md`.
- Tests: `docs/testing/saas-test-report.md`.

## 1. Environment variables

Set these in `.env.local` (template: `.env.example`).

| Variable | Purpose | Notes |
| --- | --- | --- |
| `DATABASE_URL` | PostgreSQL connection URL | e.g. `postgresql://postgres:root%40123@localhost:5432/NetfixAiNewSoft` |
| `BETTER_AUTH_URL` | Public URL of the app | `http://localhost:3000` locally |
| `STORAGE_DIR` | Folder for uploaded files | Default `./storage` |
| `BETTER_AUTH_SECRET` | Signs session tokens and seals the mailbox credential vault | Use 32+ random characters: `openssl rand -base64 32`. The current value is shorter than that — regenerate it |
| `INITIAL_ADMIN_EMAIL` | The only email allowed to create the first account | Consulted only while no user exists |
| `N8N_BASE_URL` | n8n instance origin for the OCR automation gateway | **Origin only** and **HTTPS** — `https://your-instance.app.n8n.cloud`. See `docs/n8n-ocr-gateway.md` |
| `N8N_WEBHOOK_SECRET` | Shared HMAC-SHA256 secret for both gateway webhooks | `openssl rand -hex 32`. Must equal the n8n Crypto credential's Hmac Secret |
| `APP_ORIGIN` | Public origin of this app, comma-separated if several | **Optional — production only.** Read solely by the finance CSRF allowlist, which already trusts the Vercel and v0 deployment hosts. Setting it enables strict mode and disables the x-forwarded-host fallback, so leave it unset in a v0 preview |

Without `N8N_BASE_URL` and `N8N_WEBHOOK_SECRET` the Financial Intelligence
"Send PDF to OCR" button reports that the gateway is not configured and
dispatches nothing. Wire up n8n with `docs/n8n-ocr-gateway.md` and the
importable workflow in `docs/n8n-netfix-ocr.workflow.json`.

The auth tables (`user`, `session`, `account`, `verification`) are created by
Better Auth on first use; the Email Intelligence schema is created lazily by its
API routes. No manual migration step is required.

## 2. First-time account setup (one-off)

1. Open the app. Without a session you are redirected to `/sign-in`.
2. When no account exists yet, `/sign-in` shows the setup form ("Set up the
   workspace"); the same form lives at `/sign-up`.
3. Register with exactly the `INITIAL_ADMIN_EMAIL` address, a display name, and a
   password of at least 8 characters. Any other email is rejected with
   "Workspace account setup is unavailable."
4. After the first account is created, sign-up closes permanently. Additional
   user accounts are not supported by design.
5. Store the password somewhere safe — the app deliberately has no password
   recovery, because no outbound email is configured.

## 3. Everyday sign-in

- Open the preview or deployment URL → `/sign-in` → work email + password.
- Sessions last 7 days and are refreshed daily while in use.
- Sign-in works on plain `http://localhost`. When `BETTER_AUTH_URL` is an
  `https://` address the session cookie is marked `Secure` automatically.

## 4. Lost password / locked out

There is no self-service recovery. Use the reset tool from the project directory
(or ask v0 to run it for you):

```bash
node scripts/reset-admin-password.mjs
```

- With no arguments it resets the password of `INITIAL_ADMIN_EMAIL` (or of the
  single account) to a generated 16-character temporary password, printed once.
- To choose the new password yourself, add `--password='Your-New-Password-123'`
  (8 characters minimum).
- To target a specific account, add `--email=account@example.com`.
- Effect: the stored credential hash is replaced and **every session for that
  user is deleted**, so all devices must sign in again with the new password.

Changing your password later is the same command with `--password`.

## 5. Security notes

- Access is logged: session rows record IP and user agent, and the Email
  Intelligence audit trail is append-only.
- Regenerating `BETTER_AUTH_SECRET` signs out every session and invalidates
  sealed mailbox credentials in the vault — plan a re-seal afterwards.
- Any temporary password delivered through v0 chat lives in the transcript;
  treat it as sensitive and rotate it with the reset script once signed in.

## Current access state

- Administrator login is created by `pnpm db:seed`: `manjesh3@gmail.com` /
  `vohm@123` (Administrator `grk@marggroup.com` is added by setup). Change the password after the first sign-in with
  `pnpm db:reset-password -- --password='...'`.
