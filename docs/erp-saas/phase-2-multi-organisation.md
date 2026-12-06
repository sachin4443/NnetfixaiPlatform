# Phase 2: multi-organisation SaaS, Root Admin, SMTP and Tally

## What changed

```
                       ┌────────────────────────── SaaS_MasterDB ───────────────────────────┐
 sign-in ─────────────►│ logins (user/account/session), login_events, organizations,         │
                       │ organization_members, subscription_plans, support_sessions,         │
                       │ smtp_settings (encrypted), email_log, platform_invoices/payments,   │
                       │ platform_audit_log, platform_settings                               │
                       └──────────────┬──────────────────────────────────────────────────────┘
                                      │ organisation of the signed-in user (or Root support session)
             ┌────────────────────────┼──────────────────────────┐
             ▼                        ▼                          ▼
     NetfixAiNewSoft          saas_org_1002              saas_org_100n
     (MARG Group, #1001:      (new organisation:         …
      all existing data)       empty, same schema)
```

- **Existing data = MARG Group, organisation 1001.**
  - The database in `DATABASE_URL` is registered as-is.
  - Nothing is moved or copied out of it.
  - Its owner (`INITIAL_ADMIN_EMAIL`) is the Organisation Administrator.
- **Root Administrator.**
  - Has a separate login, stored only in the master database.
  - Is not a member of any organisation.
  - Sees the Root console: dashboard, organisations, plans, billing, email, audit.
  - Can only see an organisation's business data by opening a **support session**:
    - a reason is required;
    - it lasts at most 8 hours;
    - it is audited;
    - a banner is shown with "Return to Root Admin".
- **Every API request is routed to the caller's organisation database.**
  - The routing uses AsyncLocalStorage (`lib/db/tenant-context.ts`, `withTenant()` around all route handlers).
  - `db` and `pool` resolve per request.
  - A route that is not wrapped refuses to run rather than guess.
- **Creating an organisation** (Root → Organisations → New organisation):
  1. Profile.
  2. Plan: **Free** or a paid plan. Billing is monthly or yearly; start and expiry default to one cycle.
  3. **Activate now** or leave it in *Pending activation*, to be activated later by the Root Administrator.
  4. Organisation Administrator with a temporary password.
  5. The app creates the database `saas_org_<number>`, applies all migrations and module tables, creates the administrator login and verifies.
  6. Every step is logged. A failure is shown together with **Retry setup**.
- **Status.**
  - Statuses: Pending activation / Active / Suspended / Inactive / Archived.
  - Anything other than Active signs every user of that organisation out at once and blocks them.
  - An expired paid subscription blocks access with a clear message.
  - Free plans do not expire.
- **Plan limits.**
  - Active users per plan are enforced when a login is created or re-activated (HTTP 402 with an explanation).
  - Companies and storage are shown under usage and warned about at 80%.
- **First sign-in.** Logins created with a temporary password (Root, Organisation Administrators) must set their own password before anything else works.
- **Billing** (platform invoices to organisations).
  - Invoice = plan price for the cycle + GST %.
  - Payments can be Pending, Failed or Confirmed. Only **Confirmed** payments count.
  - A fully paid invoice extends the subscription to the end of the invoiced period.
  - Invoices can be printed as PDF.
- **SMTP.**
  - The platform server is set by Root. Each organisation can set its own server: in Settings → Integrations → Email, or Root can set it for them.
  - Passwords are encrypted with AES-256-GCM, using a key derived from `BETTER_AUTH_SECRET`. They are never returned or logged.
  - Test email, email log and retry are included. A failure is reported, never a fake success.
- **Tally** (Integrations & data sources → Tally).
  - XML over HTTP to TallyPrime or Tally.ERP 9. The edition is detected automatically:
    - TallyPrime and ERP 9 Release 6 answer TDL collection requests;
    - older ERP 9 versions get the legacy "Export Data" request;
    - UTF-16 replies are decoded.
  - Ledgers (with GSTIN, balances) and vouchers (with ledger lines) are stored in the organisation's database.
  - Records are matched by Tally GUID, so a re-sync updates them instead of duplicating.
  - Sync history is kept.
  - Rights: **Manage settings** to add, edit or delete a connection; **Import** to test or sync.

## Files

| Area | Files |
|---|---|
| Master DB | `db/master-migrations/0001_master_registry.sql`, `lib/db/master.ts` |
| Tenant routing | `lib/db/tenant-context.ts`, `lib/db/index.ts`, `lib/saas/tenant.ts`, `lib/require-api-user.ts`, `lib/access-control.ts` |
| Provisioning | `lib/saas/provision.ts`, `lib/saas/migrations.ts`, `lib/saas/logins.ts` |
| Root APIs | `app/api/root/*`, `app/api/context`, `lib/saas/root-api.ts`, `lib/saas/organizations.ts` |
| Organisation self-service | `app/api/organization/profile`, `app/api/organization/smtp`, `app/api/account/password` |
| SMTP | `lib/saas/mailer.ts` |
| Tally | `db/migrations/0005_tally_integration.sql`, `lib/tally/*`, `app/api/integrations/tally/*` |
| UI | `components/saas/*`, `app/page.tsx` |
| Setup | `scripts/saas-bootstrap.mjs` (also run by `setup-windows.ps1` / `deploy-iis.bat -Rebuild`) |
| Tests | `scripts/tests/saas-api.test.mjs`, `mock-tally.mjs`, `mock-smtp.mjs`, `saas-screens.cjs` |

## Upgrading the live server

1. Add to `.env.local` on the server (never commit them):
   ```
   ROOT_ADMIN_EMAIL=<root admin email>
   ROOT_ADMIN_INITIAL_PASSWORD=<temporary password>
   ```
   The Root email must not be a login of MARG.
2. Run `deploy-iis.bat -Rebuild`. It runs the migrations, creates `SaaS_MasterDB`, copies the existing logins into it, registers MARG as organisation 1001, creates the Root login, builds and restarts.
3. Sign in with the Root email and temporary password, then set a new password.
4. Remove `ROOT_ADMIN_INITIAL_PASSWORD` from `.env.local`.

Existing MARG users keep their passwords. The old login tables in the MARG database are no longer used (they are not deleted).

## Known limits (honest list)

- n8n callbacks without a signed-in user (`/api/n8n/callback`, `/api/email-intelligence/n8n/callback`) still write to the default database (MARG). They are not yet organisation-aware.
- Tally:
  - Tested only against mock servers. Test it against your own Tally first.
  - Sync is started by hand (Sync button); there is no schedule yet.
  - The data is read-only, and nothing is written back to Tally.
  - Synced ledgers are not yet posted into the double-entry accounting module.
  - A Tally connection may point at any host the server can reach. Only users with Manage settings can add one.
- One login belongs to one organisation. Moving a user between organisations is not supported yet.
- Organisation databases are not dropped on Archive. That is deliberate, to avoid data loss; remove them manually if you really need to.
- Phases still to do from the requirements file:
  - employee master;
  - Excel import wizard for all masters;
  - double-entry accounting with approvals;
  - GST reports UI (8 view files are missing);
  - RAG with OCR and organisation filtering;
  - backups and restore per organisation;
  - full user guide for every module.
