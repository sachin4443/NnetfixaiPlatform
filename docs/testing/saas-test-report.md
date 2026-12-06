# Phase 2 test report: multi-organisation SaaS, Root Admin, SMTP, Tally

Automated end-to-end test `scripts/tests/saas-api.test.mjs`: real HTTP calls to the
running app and real PostgreSQL (the master database and each organisation's own database).

| Run | Server | Date (UTC) | Result |
|---|---|---|---|
| 1 | `next dev` | 2026-12-06T05:31:20 | **83/83 passed** (includes the Root first-login password change) |
| 2 | production build (`next build` + `next start`) | 2026-12-06T05:34:40 | **81/81 passed** (Root had already changed the temporary password, so SA-02/03 do not apply) |

Regression: the earlier rights test (`scripts/tests/user-rights-api.test.mjs`) also passed **24/24**
against the production build, after the logins were moved to the master database.

## What is real and what is simulated

- **Real**: Next.js app, PostgreSQL 16, creation of a new organisation database (`CREATE DATABASE`),
  migrations, logins, sessions, rights, encryption, audit, billing calculations.
- **Simulated (mock servers in `scripts/tests/`)**:
  - `mock-smtp.mjs` is a plain SMTP sink.
    It checks that mail is really handed over through SMTP. It is not delivery to a real mailbox.
  - `mock-tally.mjs` answers the same XML requests as TallyPrime and Tally.ERP 9.
    It sends the banner of each edition. In ERP 9 mode it refuses TDL collection requests and answers in UTF-16.
  - **No real Tally installation was available, so no test ran against one.**
    Test against your own TallyPrime / ERP 9 before relying on the sync.
    Settings → Integrations & data sources → Tally → Test.
- Bugs found by these runs and fixed:
  - Saving SMTP settings a second time failed with HTTP 500 (unused SQL parameters).
  - In production, sign-in is rate-limited (HTTP 429).
    This is the intended security behaviour; the tests now wait and retry.

## Run 1 (dev server)

| ID | Scenario | Expected | Actual | Result |
|---|---|---|---|---|
| SA-01 | Root signs in with the temporary password | 200 | 200 | PASS |
| SA-02 | Root APIs refused until the temporary password is changed | 403 | 403 (Change your temporary password before continuing.) | PASS |
| SA-03 | Root changes the temporary password | 200 | 200 | PASS |
| SA-04 | Root dashboard figures | 200 | 200 | PASS |
| SA-05 | Root without a support session cannot read organisation data | 403 | 403 (Open an organisation from the Root Admin console (with a reason) to work inside it.) | PASS |
| SA-06 | No session: root API refused | 401 | 401 (Please sign in again.) | PASS |
| SA-07 | MARG Organisation Administrator signs in (logins moved to master DB) | 200 | 200 | PASS |
| SA-08 | MARG sees its existing group companies | 200 | 200 | PASS |
| SA-09 | MARG profile is organisation 1001 | 1001 | 1001 | PASS |
| SA-10 | Organisation user cannot call Root APIs | 403 | 403 (Only the Root Administrator can do this.) | PASS |
| SA-11 | Root creates an organisation on the Free plan (pending activation) | 201 | 201 | PASS |
| SA-12 | New organisation: own database, provisioned Ready, status Pending activation | saas_org_1005\|Ready\|Pending activation | saas_org_1005\|Ready\|Pending activation | PASS |
| SA-13 | New organisation database has the full schema (same table count as MARG) | 133 | 133 | PASS |
| SA-14 | New organisation starts empty (no MARG data copied) | 0 | 0 | PASS |
| SA-15 | Duplicate organisation code refused | 409 | 409 (Organisation code ACME076790 is already used.) | PASS |
| SA-16 | An email that already belongs to another organisation is refused | 409 | 409 (<MARG administrator email> already has a login in another organisation (or is the Root login). Use another email.) | PASS |
| SA-17 | Acme administrator signs in with the temporary password | 200 | 200 | PASS |
| SA-18 | Business APIs refused until the password is changed | 403 | 403 (Change your temporary password before continuing.) | PASS |
| SA-19 | Acme administrator sets an own password | 200 | 200 | PASS |
| SA-20 | Pending activation: organisation data refused | 403 | 403 (Organisation Acme Test 076790 is waiting for activation by the platform administrator.) | PASS |
| SA-21 | Refusal says it waits for activation | contains "activation" | Organisation Acme Test 076790 is waiting for activation by the platform administrator. | PASS |
| SA-22 | Deactivating without a reason is refused | 400 | 400 (Give a reason for this change.) | PASS |
| SA-23 | Root activates the organisation | 200 | 200 | PASS |
| SA-24 | Activated: Acme administrator reads its profile | 200 | 200 | PASS |
| SA-25 | Acme profile: Free plan, limit 3 users | Free\|3 | Free\|3 | PASS |
| SA-26 | Acme creates a group company | 200\|201 | 201 | PASS |
| SA-27 | Acme's record is stored in Acme's database only | 1\|0 | 1\|0 | PASS |
| SA-28 | MARG cannot see Acme's record | not listed | not listed | PASS |
| SA-29 | Acme cannot see MARG's records | not listed | not listed | PASS |
| SA-30 | MARG data unchanged by the new organisation | same size | same size | PASS |
| SA-31 | Acme cannot open a MARG-only support context (root only) | 403 | 403 (Only the Root Administrator can do this.) | PASS |
| SA-32 | Login for user 2 of 3 (Free plan) | 200\|201 | 201 | PASS |
| SA-33 | Login for user 3 of 3 | 200\|201 | 201 | PASS |
| SA-34 | Login for a 4th user refused by the plan limit | 402 | 402 (The subscription allows 3 active users and all are in use. Ask the platform administrator to upgrade the plan.) | PASS |
| SA-35 | Acme member signs in | 200 | 200 | PASS |
| SA-36 | Acme member works in Acme (rights from Acme User Rights) | 200 | 200 | PASS |
| SA-37 | Support session needs a real reason | 400 | 400 (Give a reason (at least 5 characters).) | PASS |
| SA-38 | Root opens Acme with a reason | 200 | 200 | PASS |
| SA-39 | In the support session Root sees Acme | Acme Test 076790 | Acme Test 076790 | PASS |
| SA-40 | Support session recorded in the platform audit log | true | true | PASS |
| SA-41 | Root returns to the console | 200 | 200 | PASS |
| SA-42 | Ended support session no longer opens Acme | 403 | 403 (Open an organisation from the Root Admin console (with a reason) to work inside it.) | PASS |
| SA-43 | Root saves the platform SMTP server | 200 | 200 | PASS |
| SA-44 | SMTP password never returned by the API | absent | absent | PASS |
| SA-45 | SMTP password stored encrypted | v1:… not plain | v1: | PASS |
| SA-46 | Platform test email is delivered | 200 | 200 | PASS |
| SA-47 | Mock SMTP received the test email | 1 | 1 | PASS |
| SA-48 | Acme without own SMTP falls back to the platform server | true | true | PASS |
| SA-49 | Acme administrator saves its own SMTP server | 200 | 200 | PASS |
| SA-50 | Acme test email through its own server | 200 | 200 | PASS |
| SA-51 | Email used Acme sender | accounts@acme.test | <accounts@acme.test> | PASS |
| SA-52 | Root can see / fill the SMTP of an organisation | 127.0.0.1 | 127.0.0.1 | PASS |
| SA-53 | Acme member (no Manage settings) cannot change SMTP | 403 | 403 (Only the Organisation Administrator (or a user with Manage settings) can change this.) | PASS |
| SA-54 | Test with the SMTP server down reports the failure (no fake success) | 502 | 502 (connect ECONNREFUSED 127.0.0.1:2526) | PASS |
| SA-55 | Failed email recorded in the email log | true | true | PASS |
| SA-56 | Acme adds a Tally connection (TallyPrime mock) | 201 | 201 | PASS |
| SA-57 | Detected TallyPrime with collection requests | TallyPrime\|collection | TallyPrime\|collection | PASS |
| SA-58 | TallyPrime sync: 3 ledgers, 2 vouchers | 3\|2 | 3\|2 | PASS |
| SA-59 | Second sync updates, no duplicates | 3\|2 | 3\|2 | PASS |
| SA-60 | GSTIN read from TallyPrime GST details | 27ABCDE1234F1Z5 | 27ABCDE1234F1Z5 | PASS |
| SA-61 | Acme adds a Tally.ERP 9 connection | 201 | 201 | PASS |
| SA-62 | Detected Tally.ERP 9, fell back to legacy requests (UTF-16 reply) | Tally.ERP 9\|legacy | Tally.ERP 9\|legacy | PASS |
| SA-63 | Tally.ERP 9 sync: 3 ledgers, 2 vouchers | 3\|2 | 3\|2 | PASS |
| SA-64 | ERP 9 voucher lines and amount parsed | 3\|-25000 | 3\|-25000 | PASS |
| SA-65 | Tally not running: sync reports failure honestly | 502 | 502 (Cannot reach Tally at 127.0.0.1:9101. Is Tally open with "Enable ODBC / Tally as server" on this port? (fetch failed)) | PASS |
| SA-66 | Failed sync recorded in history | failed | failed | PASS |
| SA-67 | Acme's Tally data is not in MARG's database | 0 | 0 | PASS |
| SA-68 | MARG cannot read Acme's Tally connection by id | 404 | 404 (Connection not found.) | PASS |
| SA-69 | Free plan cannot be invoiced | 409 | 409 (This organisation is on a free plan; there is nothing to invoice.) | PASS |
| SA-70 | Root moves Acme to Starter (yearly) | 200 | 200 | PASS |
| SA-71 | Invoice created for the next period | 201 | 201 | PASS |
| SA-72 | Invoice total = Starter yearly + 18% GST | 58988.2 | 58988.2 | PASS |
| SA-73 | A Pending payment does not mark the invoice paid | Pending | Pending | PASS |
| SA-74 | A Confirmed payment marks it Paid | Paid | Paid | PASS |
| SA-75 | Paid invoice extends the subscription to the end of the period | 2027-12-31 | 2027-12-31 | PASS |
| SA-76 | Root suspends Acme with a reason | 200 | 200 | PASS |
| SA-77 | Suspended: Acme sessions are signed out | 401 | 401 (Please sign in again.) | PASS |
| SA-78 | Suspended: signing in again does not give access | 403 | 403 (Organisation Acme Test 076790 is suspended. Contact the platform administrator.) | PASS |
| SA-79 | Expired paid subscription blocks access | 403 + expired | 403 (The subscription of Acme Test 076790 expired on 2026-12-05. Contact the platform administrator to renew.) | PASS |
| SA-80 | Failed login recorded for monitoring | true | true | PASS |
| SA-81 | Platform audit has the organisation creation | organization_created | organization_status_changed,organization_status_changed,payment_recorded,payment_recorded,invoice_created,organization_subscription_changed,smtp_settings_saved,support_session_ended,support_session_started,support_session_started,organization_status_changed,password_changed,organization_provisioned,organization_created | PASS |
| SA-82 | No password in the audit log | none | none | PASS |
| SA-83 | Organisation list search finds Acme | 1 | 1 | PASS |

## Run 2 (production build)

| ID | Scenario | Expected | Actual | Result |
|---|---|---|---|---|
| SA-01 | Root signs in | 200 | 200 | PASS |
| SA-04 | Root dashboard figures | 200 | 200 | PASS |
| SA-05 | Root without a support session cannot read organisation data | 403 | 403 (Open an organisation from the Root Admin console (with a reason) to work inside it.) | PASS |
| SA-06 | No session: root API refused | 401 | 401 (Please sign in again.) | PASS |
| SA-07 | MARG Organisation Administrator signs in (logins moved to master DB) | 200 | 200 | PASS |
| SA-08 | MARG sees its existing group companies | 200 | 200 | PASS |
| SA-09 | MARG profile is organisation 1001 | 1001 | 1001 | PASS |
| SA-10 | Organisation user cannot call Root APIs | 403 | 403 (Only the Root Administrator can do this.) | PASS |
| SA-11 | Root creates an organisation on the Free plan (pending activation) | 201 | 201 | PASS |
| SA-12 | New organisation: own database, provisioned Ready, status Pending activation | saas_org_1008\|Ready\|Pending activation | saas_org_1008\|Ready\|Pending activation | PASS |
| SA-13 | New organisation database has the full schema (same table count as MARG) | 133 | 133 | PASS |
| SA-14 | New organisation starts empty (no MARG data copied) | 0 | 0 | PASS |
| SA-15 | Duplicate organisation code refused | 409 | 409 (Organisation code ACME266538 is already used.) | PASS |
| SA-16 | An email that already belongs to another organisation is refused | 409 | 409 (<MARG administrator email> already has a login in another organisation (or is the Root login). Use another email.) | PASS |
| SA-17 | Acme administrator signs in with the temporary password | 200 | 200 | PASS |
| SA-18 | Business APIs refused until the password is changed | 403 | 403 (Change your temporary password before continuing.) | PASS |
| SA-19 | Acme administrator sets an own password | 200 | 200 | PASS |
| SA-20 | Pending activation: organisation data refused | 403 | 403 (Organisation Acme Test 266538 is waiting for activation by the platform administrator.) | PASS |
| SA-21 | Refusal says it waits for activation | contains "activation" | Organisation Acme Test 266538 is waiting for activation by the platform administrator. | PASS |
| SA-22 | Deactivating without a reason is refused | 400 | 400 (Give a reason for this change.) | PASS |
| SA-23 | Root activates the organisation | 200 | 200 | PASS |
| SA-24 | Activated: Acme administrator reads its profile | 200 | 200 | PASS |
| SA-25 | Acme profile: Free plan, limit 3 users | Free\|3 | Free\|3 | PASS |
| SA-26 | Acme creates a group company | 200\|201 | 201 | PASS |
| SA-27 | Acme's record is stored in Acme's database only | 1\|0 | 1\|0 | PASS |
| SA-28 | MARG cannot see Acme's record | not listed | not listed | PASS |
| SA-29 | Acme cannot see MARG's records | not listed | not listed | PASS |
| SA-30 | MARG data unchanged by the new organisation | same size | same size | PASS |
| SA-31 | Acme cannot open a MARG-only support context (root only) | 403 | 403 (Only the Root Administrator can do this.) | PASS |
| SA-32 | Login for user 2 of 3 (Free plan) | 200\|201 | 201 | PASS |
| SA-33 | Login for user 3 of 3 | 200\|201 | 201 | PASS |
| SA-34 | Login for a 4th user refused by the plan limit | 402 | 402 (The subscription allows 3 active users and all are in use. Ask the platform administrator to upgrade the plan.) | PASS |
| SA-35 | Acme member signs in | 200 | 200 | PASS |
| SA-36 | Acme member works in Acme (rights from Acme User Rights) | 200 | 200 | PASS |
| SA-37 | Support session needs a real reason | 400 | 400 (Give a reason (at least 5 characters).) | PASS |
| SA-38 | Root opens Acme with a reason | 200 | 200 | PASS |
| SA-39 | In the support session Root sees Acme | Acme Test 266538 | Acme Test 266538 | PASS |
| SA-40 | Support session recorded in the platform audit log | true | true | PASS |
| SA-41 | Root returns to the console | 200 | 200 | PASS |
| SA-42 | Ended support session no longer opens Acme | 403 | 403 (Open an organisation from the Root Admin console (with a reason) to work inside it.) | PASS |
| SA-43 | Root saves the platform SMTP server | 200 | 200 | PASS |
| SA-44 | SMTP password never returned by the API | absent | absent | PASS |
| SA-45 | SMTP password stored encrypted | v1:… not plain | v1: | PASS |
| SA-46 | Platform test email is delivered | 200 | 200 | PASS |
| SA-47 | Mock SMTP received the test email | 1 | 1 | PASS |
| SA-48 | Acme without own SMTP falls back to the platform server | true | true | PASS |
| SA-49 | Acme administrator saves its own SMTP server | 200 | 200 | PASS |
| SA-50 | Acme test email through its own server | 200 | 200 | PASS |
| SA-51 | Email used Acme sender | accounts@acme.test | <accounts@acme.test> | PASS |
| SA-52 | Root can see / fill the SMTP of an organisation | 127.0.0.1 | 127.0.0.1 | PASS |
| SA-53 | Acme member (no Manage settings) cannot change SMTP | 403 | 403 (Only the Organisation Administrator (or a user with Manage settings) can change this.) | PASS |
| SA-54 | Test with the SMTP server down reports the failure (no fake success) | 502 | 502 (connect ECONNREFUSED 127.0.0.1:2526) | PASS |
| SA-55 | Failed email recorded in the email log | true | true | PASS |
| SA-56 | Acme adds a Tally connection (TallyPrime mock) | 201 | 201 | PASS |
| SA-57 | Detected TallyPrime with collection requests | TallyPrime\|collection | TallyPrime\|collection | PASS |
| SA-58 | TallyPrime sync: 3 ledgers, 2 vouchers | 3\|2 | 3\|2 | PASS |
| SA-59 | Second sync updates, no duplicates | 3\|2 | 3\|2 | PASS |
| SA-60 | GSTIN read from TallyPrime GST details | 27ABCDE1234F1Z5 | 27ABCDE1234F1Z5 | PASS |
| SA-61 | Acme adds a Tally.ERP 9 connection | 201 | 201 | PASS |
| SA-62 | Detected Tally.ERP 9, fell back to legacy requests (UTF-16 reply) | Tally.ERP 9\|legacy | Tally.ERP 9\|legacy | PASS |
| SA-63 | Tally.ERP 9 sync: 3 ledgers, 2 vouchers | 3\|2 | 3\|2 | PASS |
| SA-64 | ERP 9 voucher lines and amount parsed | 3\|-25000 | 3\|-25000 | PASS |
| SA-65 | Tally not running: sync reports failure honestly | 502 | 502 (Cannot reach Tally at 127.0.0.1:9101. Is Tally open with "Enable ODBC / Tally as server" on this port? (fetch failed)) | PASS |
| SA-66 | Failed sync recorded in history | failed | failed | PASS |
| SA-67 | Acme's Tally data is not in MARG's database | 0 | 0 | PASS |
| SA-68 | MARG cannot read Acme's Tally connection by id | 404 | 404 (Connection not found.) | PASS |
| SA-69 | Free plan cannot be invoiced | 409 | 409 (This organisation is on a free plan; there is nothing to invoice.) | PASS |
| SA-70 | Root moves Acme to Starter (yearly) | 200 | 200 | PASS |
| SA-71 | Invoice created for the next period | 201 | 201 | PASS |
| SA-72 | Invoice total = Starter yearly + 18% GST | 58988.2 | 58988.2 | PASS |
| SA-73 | A Pending payment does not mark the invoice paid | Pending | Pending | PASS |
| SA-74 | A Confirmed payment marks it Paid | Paid | Paid | PASS |
| SA-75 | Paid invoice extends the subscription to the end of the period | 2027-12-31 | 2027-12-31 | PASS |
| SA-76 | Root suspends Acme with a reason | 200 | 200 | PASS |
| SA-77 | Suspended: Acme sessions are signed out | 401 | 401 (Please sign in again.) | PASS |
| SA-78 | Suspended: signing in again does not give access | 403 | 403 (Organisation Acme Test 266538 is suspended. Contact the platform administrator.) | PASS |
| SA-79 | Expired paid subscription blocks access | 403 + expired | 403 (The subscription of Acme Test 266538 expired on 2026-12-05. Contact the platform administrator to renew.) | PASS |
| SA-80 | Failed login recorded for monitoring | true | true | PASS |
| SA-81 | Platform audit has the organisation creation | organization_created | organization_status_changed,organization_status_changed,payment_recorded,payment_recorded,invoice_created,organization_subscription_changed,smtp_settings_saved,support_session_ended,support_session_started,support_session_started,organization_status_changed,password_changed,organization_provisioned,organization_created | PASS |
| SA-82 | No password in the audit log | none | none | PASS |
| SA-83 | Organisation list search finds Acme | 1 | 1 | PASS |

## How to run

```bash
pnpm build && PORT=3000 pnpm start
ROOT_EMAIL=... ROOT_PASSWORD=... ROOT_TEMP_PASSWORD=... MARG_EMAIL=... MARG_PASSWORD=... node scripts/tests/saas-api.test.mjs
```
Each run creates a new test organisation (`ACME<number>`, database `saas_org_<n>`). Remove them afterwards
on a test server only: Root Admin → Organisations → Archive; drop the database with `DROP DATABASE`.
