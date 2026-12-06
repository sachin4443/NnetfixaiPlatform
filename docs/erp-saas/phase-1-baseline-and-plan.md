# NETFIX AI: multi-tenant SaaS ERP

## Phase 1: baseline assessment and implementation plan

Status date: 2026-12-06. This report covers the code on branch `claude/eloquent-euler-v9x3rp`.
It describes what exists today and what has been built and tested so far. It is a plan, not a claim of completion.

---

## 1. Technology stack (as found)

| Layer | What is used |
|---|---|
| Framework | Next.js 16.3.3 (App Router, Turbopack, `next build --webpack` fallback), React 19 |
| Language | TypeScript. `next.config.mjs` has `ignoreBuildErrors: true`, and `tsc` reports 26 errors that existed before this work (see §6). |
| Auth | better-auth 1.7 (email + password, sessions in PostgreSQL, 7-day sessions) |
| Database | PostgreSQL 18 on the server (16 in CI sandbox), pgvector 0.8.7, pgcrypto |
| ORM / SQL | drizzle-orm 0.45 + raw SQL. Migrations are in `db/migrations/*.sql` and tracked in `schema_migrations`. Module tables are created by `pnpm db:modules`. |
| Files | Local disk (`lib/storage.ts`, `STORAGE_DIR`), which replaced Vercel Blob |
| AI | `ai` SDK v7, models addressed as `openai/...` through the AI Gateway (needs `AI_GATEWAY_API_KEY`). RAG uses `text-embedding-3-small` with pgvector. |
| Office / PDF | `xlsx` (import/export), `jspdf` (PDF), `pdf-parse`, `mammoth` (DOCX text) |
| Hosting | Windows Server 2016, IIS reverse proxy (URL Rewrite + ARR) to the Node service `VantaCoreAI` on 127.0.0.1:3010, Let's Encrypt via win-acme |

## 2. Database (as found)

The database `NetfixAiNewSoft` has **178 tables** in three schemas:
- `public`: 127 tables
- `gst`: 45 tables
- `netfix_finance`: 6 tables

| Area | Tables (examples) | Data scoping |
|---|---|---|
| Auth | `user`, `account`, `session`, `verification` | per user |
| User rights | `user_rights_directory_users`, `user_rights_roles`, `user_rights_grants`; **new:** `user_rights_member_grants`, `user_rights_audit_log` | per workspace owner |
| Organisation master | `organization_master_companies`, 14 `organization_master_*` section tables, audit logs, import batches | `ownerUserId` |
| Legacy company data | `companies`, `company_bank_accounts`, `company_documents`, `company_gst_*`, `company_income_tax_documents` | **global** (no owner column) |
| Finance | `netfix_finance.*` (accounts, statements, vouchers ...) | `owner` |
| GST intelligence | `gst.*` (45 tables: notices, returns, reconciliation, RAG, audit ...) | `owner_user_id` + `company_id` |
| Property intelligence | 74 tables in `public` (land parcels, approvals, deeds, compliance ...) | `owner_user_id` + `company_id` |
| Email intelligence | 16 tables (mailboxes, messages, rules, audit ...) | per user |
| RAG | `rag_documents`, `rag_document_chunks` (vector) | `userId` |

**Key finding:** today there is **no organisation / tenant entity**. Every record belongs to the account that created it (`ownerUserId`), so each login is its own silo. The legacy company tables are not scoped at all.

## 3. Authentication and authorisation (as found, before this work)

- Sign-up is closed. Only the first user, matching `INITIAL_ADMIN_EMAIL`, may register. Other logins were created with scripts.
- The "super administrator" is whoever matches `INITIAL_ADMIN_EMAIL`. Several APIs hard-coded "only the super administrator may write".
- User Rights stored role × menu/module × action grants (View / Create / Edit / Update / Approve, with "Approve" labelled "Print / Download" in the UI). These grants **were not enforced**: only Email Intelligence checked one Deny. A user added in User Rights could not log in, and even with a login would have worked on an empty workspace of their own.
- The Audit trail and Access policies tabs showed **sample (fake) data**.

## 4. Modules (as found)

| Module (menu) | State |
|---|---|
| Home, Executive dashboard | Working, from live organisation data |
| Organisation master / report | Working CRUD, Excel/CSV/PDF export, Excel import with validation, document approval, audit log |
| Financial intelligence | Working: bank statements, OCR via n8n, vouchers, PDF |
| Email intelligence (V-INTEL MAIL) | Working: IMAP/OAuth mailboxes, rules, AI categorisation, audit |
| Property intelligence | Working CRUD, document analysis, reports, export |
| RAG knowledge base | Working: upload PDF/DOCX/TXT, chunk, embed, vector search. Needs an AI Gateway key. |
| GST intelligence | Backend (API + 45 tables + engines) exists, but **the UI is not wired into the menu**: `components/gst-intelligence/workspace.tsx` imports 8 view files that do not exist. The menu shows a generic placeholder. |
| Case management, Advocate workspace, Client portal, Legal research, Drafting studio, Income-tax intelligence, Document intelligence, OCR, Evidence matrix, Contradiction, Chronology, Limitation, AI reasoning menus, Vendor directory, Integrations, Security & audit, AI models, Settings | **Placeholder screens** (generic `WorkspaceView`, no backend) |
| User rights | Working: directory, roles, grants. Now enforced (see §5). |

## 5. Done in this phase (implemented and tested)

You asked for rights per user, for example "give this user Delete, that one Export, another one Print". This is built and tested:

1. **Nine actions** per menu/module: View, Add, Edit, Delete, Approve, Export, Import, Print, Manage settings.
   - Migration `0004` converts the old grants: Create → Add, Update merged into Edit, and the old "Print / Download" decisions are copied to Print and Export.
2. **Per-user Allow / Deny** on top of the user's role (`user_rights_member_grants`). Resolution order:
   1. the user's own Allow / Deny
   2. their role's grant
   3. the catalogue default
   4. Deny
3. **Server-side enforcement on every module API.** One rule table (`lib/access-control.ts` `apiRuleFor`) maps each API to a module and action:
   - GET = view, POST = add, PATCH/PUT = edit, DELETE = delete
   - `/export` = export, `/import` = import, finance PDF = print
   - settings routes = manage settings

   `requireApiUser` checks this for every route; Email Intelligence and RAG are included. Refusals return **403 with a plain reason**. Hiding a button is only a convenience on top of this.
4. **Shared workspace.** Users the owner adds now work on the owner's data, within their rights. Audit entries still record the real user's email.
5. User Rights screen:
   - **Create login / reset password** for a directory user (this activates them).
   - **Activate / Suspend.** Suspending signs the user out at once.
   - A **per-user rights grid** with "all / none" per action.
   - A 9-column role matrix.
   - A **real audit trail** of rights changes, logins and status changes. Passwords are never logged.
6. Delete, Export, Import and Print buttons are hidden for users without the right in these screens:
   - Organisation master (import, delete group company, section import/export)
   - Organisation report (print)
   - GST and Property record grids (delete)
   - Property reports (export PDF)
7. The hard-coded "only super administrator can modify / import / approve" checks were replaced by the rights system:
   - Approving a document needs **Approve**.
   - Changing users, roles and rights stays owner-only, to prevent privilege escalation.

Test evidence: `docs/testing/user-rights-test-report.md` (24/24 API tests passed, browser screenshots).

## 6. Known gaps and risks (baseline)

| # | Gap | Impact |
|---|---|---|
| G1 | No organisation/tenant model. A workspace = one owner account. | Blocks the SaaS hierarchy (Phase 2) |
| G2 | Legacy `companies*` tables have no owner/tenant column | Any signed-in user with the right can see all rows; fix in Phase 2 |
| G3 | Client-side exports (CSV/Excel/PDF built in the browser from loaded data) can only be hidden, not blocked by the server | A user with View can still copy what they can see. This is inherent; documented. |
| G4 | Record-level ("Conditional") rules are treated as Allow | Module-level enforcement only, for now |
| G5 | GST UI not wired; 8 view files missing; 26 pre-existing TypeScript errors (builds pass because `ignoreBuildErrors`) | Phase 4 |
| G6 | Many menus are placeholders (§4) | The requirement document lists them as existing; they have no backend yet |
| G7 | A suspended user can still sign in. Every API then refuses them (403), but the shell page still loads. | Block sign-in itself in Phase 3 |
| G8 | Text still says "Neon" in a few screens | Cosmetic |
| G9 | No automated test suite in the repo | Phase 7; this phase used a scripted API test |

## 7. Target architecture

```
                       +-----------------------------+
   Root Admin  ----->  |  SaaS_MasterDB (central)    |   organisations, plans, subscriptions,
                       |  registry only, no business |   invoices, provisioning status, schema
                       |  data                       |   version, root audit, support sessions
                       +--------------+--------------+
                                      | connection reference (secret stays on server)
           +--------------------------+--------------------------+
           v                          v                          v
   SaaS_ORG_1001 (MARG)       SaaS_ORG_1002              SaaS_ORG_1003 ...
   companies A, B, C          companies ...              (one PostgreSQL database
   users, employees, finance  (company_id on every       per organisation, same
   GST, documents, RAG        business row)              migrations, own backups)
```

- **Tenant resolution:** session → user → organisation (from the master registry) → that organisation's connection pool, cached per organisation. Company context is checked against the user's allowed companies on every request.
- **Provisioning:**
  1. Run `CREATE DATABASE` with a dedicated role that has `CREATEDB` (the app's normal role does not get it).
  2. Run all migrations and module DDL.
  3. Seed data and create the Organisation Admin.
  4. Verify connectivity and schema.
  5. Mark the organisation Ready.

  Every step is recorded, and a failed step can be retried.
- **Existing data:** today's database `NetfixAiNewSoft` becomes Organisation 1 (MARG). Nothing is copied or lost.
- **Root Administrator:**
  - Created from `ROOT_ADMIN_EMAIL` and `ROOT_ADMIN_INITIAL_PASSWORD` in `.env.local` / deployment secrets, never from Git.
  - Must change the password at first login.
  - Impersonation and support access always need a reason, are time-boxed, show a banner and are audited.

## 8. Phase plan

| Phase | Scope | Depends on |
|---|---|---|
| 2: Tenancy foundation | Master DB, organisation registry, Root Admin bootstrap (env secret, forced change), provisioning service with retry, per-org connection routing, `company_id` + permission checks on legacy tables, migrate MARG to Org 1 | Decision D1, D2 |
| 3: Administration | Root Admin dashboard, organisation CRUD (activate/suspend/archive), Org Admin portal, company CRUD and switcher, user CRUD with org/company assignment, 12 default roles (spec list), secure context switching + support access with audit | Phase 2 |
| 4: Business modules | Employees and departments; generic Excel import wizard (template → validate → preview → commit → error file); double-entry accounting (CoA, ledgers, vouchers, TB, P&L, BS) with reversal-only corrections; configurable approval chains; GST registers and GSTR-1/3B/2B reports (wire the existing GST engine and UI); Tally adapter (XML/HTTP); SMTP + templates + logs | Phase 3; external items E1–E4 |
| 5: Documents and AI | OCR for scans, structured JSON extraction, per-org/per-company RAG filtering, citations with page numbers | AI key E5 |
| 6: SaaS operations | Plans, limits and feature flags; subscription invoices and payments (manual first); storage accounting and limits; scheduled `pg_dump` per organisation with restore test; health monitoring | Phase 2 |
| 7: Testing | Automated API/tenant-isolation suite (Org A/B, companies A1/A2/B1/B2), security tests, UI tests at 3 viewports | All |
| 8: Documentation | Root Admin and Org Admin guides (Markdown + PDF) with real screenshots, architecture diagrams, test reports | All |

Each phase ends with a build, tests and an updated checklist. Nothing is marked done without test evidence.

## 9. Decisions and external items needed from you

| ID | Question / item |
|---|---|
| D1 | OK to keep `NetfixAiNewSoft` as Organisation 1 (MARG) and create `SaaS_MasterDB` next to it on the same PostgreSQL 18 server? |
| D2 | A PostgreSQL role with `CREATEDB` for provisioning. The app's daily role stays least-privilege. |
| D3 | Root Admin login: the document names `ssharma7650@gmail.com`. Today `manjesh3@gmail.com` is the workspace super administrator. Plan: ssharma becomes Root Admin (above all organisations), and manjesh stays MARG's Organisation Admin. The initial password goes in `.env.local` only. |
| E1 | GST: name of the GSP / ASP provider and sandbox credentials (otherwise: manual Excel import/export only) |
| E2 | Tally: version, and the host/port of a Tally instance with XML/HTTP enabled, for testing |
| E3 | SMTP: host, port, user, sender address |
| E4 | Payment gateway for SaaS billing (optional; manual payment recording first) |
| E5 | AI Gateway / OpenAI key for embeddings, extraction and the chatbot; an OCR choice for scanned PDFs (n8n OCR flow exists) |

## 10. Checklist

| Item | Status |
|---|---|
| Baseline analysis (this document) | Done |
| Granular rights (9 actions), per-user Allow/Deny, server enforcement, login/password/suspend from UI, real audit trail | **Done, tested** (24/24) |
| Shared workspace for added users | **Done, tested** |
| Organisation model, master DB, provisioning, Root Admin | Pending (Phase 2), needs D1–D3 |
| Root/Org dashboards, company switcher, support access | Pending (Phase 3) |
| Employees, Excel wizard, accounting, approvals, GST reports | Pending (Phase 4) |
| Tally, SMTP, GST provider | Blocked on E1–E3 for real-provider tests |
| RAG with OCR, JSON extraction, tenant filtering | Pending (Phase 5), needs E5 |
| Subscriptions, billing, storage, backups | Pending (Phase 6) |
| Test reports, user guides with screenshots | Pending (Phases 7–8) |
