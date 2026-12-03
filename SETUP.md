# NETFIX AI — Setup & Access Guide

A protected single-administrator workspace (Next.js 16 + Neon Postgres + Better Auth).
This guide covers environment setup, creating the administrator account, everyday
sign-in, and recovering access when the password is lost.

## 1. Environment variables

Set these in v0 (Settings → Vars) or the Vercel project environment; locally they
live in `.env.development.local`.

| Variable | Purpose | Notes |
| --- | --- | --- |
| `DATABASE_URL` | Neon Postgres connection string (pooled) | Provided by the Neon integration |
| `BETTER_AUTH_SECRET` | Signs session tokens and seals the mailbox credential vault | Use 32+ random characters: `openssl rand -base64 32`. The current value is shorter than that — regenerate it |
| `INITIAL_ADMIN_EMAIL` | The only email allowed to create the first account | Consulted only while no user exists |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob for organisation-master files and sealed credentials | Provided by the Blob integration |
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
   password of at least 12 characters. Any other email is rejected with
   "Workspace account setup is unavailable."
4. After the first account is created, sign-up closes permanently. Additional
   user accounts are not supported by design.
5. Store the password somewhere safe — the app deliberately has no password
   recovery, because no outbound email is configured.

## 3. Everyday sign-in

- Open the preview or deployment URL → `/sign-in` → work email + password.
- Sessions last 7 days and are refreshed daily while in use.
- Sign-in only works over HTTPS (the v0 preview or a Vercel deployment). The
  development session cookie is `Secure`, so plain `http://localhost` cannot
  carry it.

## 4. Lost password / locked out

There is no self-service recovery. Use the reset tool from the project directory
(or ask v0 to run it for you):

```bash
node --env-file=.env.development.local scripts/reset-admin-password.mjs
```

- With no arguments it resets the password of `INITIAL_ADMIN_EMAIL` (or of the
  single account) to a generated 16-character temporary password, printed once.
- To choose the new password yourself, add `--password='Your-New-Password-123'`
  (12 characters minimum).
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

## Current access state (2026-11-19)

- Administrator account: `quantuminterfaceai@gmail.com` ("Manjesh"), created
  2026-11-13. One-time sign-up is therefore closed.
- The password was reset on 2026-11-19 with `scripts/reset-admin-password.mjs`;
  the temporary password was handed over in v0 chat. Sign in at `/sign-in`, then
  rotate it to a password of your own.
