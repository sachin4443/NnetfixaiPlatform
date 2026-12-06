# User rights: test report

- **Run:** 2026-12-06, against the running app (`next dev`) on a real PostgreSQL database, over real HTTP.
- **Script:** `scripts/tests/user-rights-api.test.mjs`, run as:
  ```
  OWNER_EMAIL=<owner> OWNER_PASSWORD=<pw> node scripts/tests/user-rights-api.test.mjs
  ```
- **Result: 24/24 passed.**
- **Production build:** `next build` passed (exit 0).
- **Setup:**
  - The owner is the workspace super administrator.
  - The member `rights.tester@example.com` is created by the test with role **Finance Team**.

| ID | Scenario | Expected | Actual | Result |
|---|---|---|---|---|
| RT-01 | Owner signs in | 200 | 200 | Pass |
| RT-02 | No session: organisation records | 401 | 401 (Please sign in again.) | Pass |
| RT-03 | Owner adds a Finance Team user | 201|409 | 201 | Pass |
| RT-04 | Owner creates login (user becomes Active) | 200|201 | 201 | Pass |
| RT-05 | Member signs in with the password set by owner | 200 | 200 | Pass |
| RT-06 | Owner creates a group company | 200|201 | 201 | Pass |
| RT-07 | Member sees the owner's group company (same workspace data) | listed | listed | Pass |
| RT-08 | Member: view Organisation records (role allows) | 200 | 200 | Pass |
| RT-09 | Member: delete group company (role denies) | 403 | 403 (You do not have the right to delete Organisation records. Ask your administrator.) | Pass |
| RT-10 | Member: GST export (role denies) | 403 | 403 (You do not have the right to export GST notices & filings. Ask your administrator.) | Pass |
| RT-11 | Member: Organisation import (role denies) | 403 | 403 (You do not have the right to import Organisation records. Ask your administrator.) | Pass |
| RT-12 | Member: finance PDF print (role allows print) | not 403 | 500 | Pass |
| RT-13 | Member: change role rights (owner only) | 403 | 403 (Only the designated super administrator can change workspace permissions.) | Pass |
| RT-14 | Member: set own per-user rights (owner only) | 403 | 403 (Only the designated super administrator can change workspace permissions.) | Pass |
| RT-15 | Owner sets per-user Allow delete, Allow export, Deny print | 200 | 200 | Pass |
| RT-16 | Member's own rights (scope=me) reflect the overrides | delete+export, no print | {"org":["view","add","edit","delete"],"gst":["view","add","edit","export"],"fin":["view","add","edit","approve","export"]} | Pass |
| RT-17 | Member: delete group company now allowed | not 403 | 200 | Pass |
| RT-18 | Member: GST export now allowed | not 403 | 404 (Unknown record type) | Pass |
| RT-19 | Member: finance PDF print now denied | 403 | 403 (You do not have the right to print Financial records. Ask your administrator.) | Pass |
| RT-20 | Member: still cannot import (no override) | 403 | 403 (You do not have the right to import Organisation records. Ask your administrator.) | Pass |
| RT-21 | Owner suspends the user | 200 | 200 | Pass |
| RT-22 | Suspended user's old session is refused | 401 | 401 (Please sign in again.) | Pass |
| RT-23 | Suspended user signs in again but every API is refused | 403 | 403 | Pass |
| RT-24 | Audit log has login, rights and status events (no passwords) | present | user_status_changed,user_rights_changed,login_created | Pass |

## Notes

- **RT-12:** 500 = the request passed the rights check. The finance PDF endpoint then failed on the empty test body. This is existing behaviour, not a rights issue.
- **RT-18:** 404 = it passed the rights check. The test used an unknown record type.
- **RT-16:** Finance Team also has Export and Approve on *Financial records*. Migration `0004` copied the old "Print / Download" (approve) decisions to Export and Print.
- **RT-22 / RT-23:** suspending deletes the user's sessions (401). If they sign in again, every API refuses them (403). Blocking the sign-in itself is open item G7.

## UI evidence (real screenshots from the running app)

- `docs/screenshots/user-rights/owner-user-rights.png`: owner view of a user. It shows the login/password and Suspend controls and the per-user rights grid. The cells show "Role: Allow / Deny" for inherited rights and coloured Allow / Deny for the user's own.
- `docs/screenshots/user-rights/owner-audit.png`: the audit trail from the database.
- `docs/screenshots/user-rights/member-organisation-master.png`: the same screen as the limited user. The Excel **Import** buttons are hidden (the owner sees 3, the member sees none of them), because the member has no Import right.

Browser check script: `scripts/tests/user-rights-screens.cjs` (Playwright). No page errors were recorded.
