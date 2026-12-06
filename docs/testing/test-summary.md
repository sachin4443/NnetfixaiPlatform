# Summary of all tests

Every test below runs against the **real application** (production build: `next build` + `next start`) and a **real PostgreSQL 16** database, over real HTTP sign-ins. Nothing is mocked inside the application. The only simulated parts are an SMTP mail sink and a Tally server, because no real mail server or Tally installation was available (see the next chapter).

| Area | Test script | Result |
|---|---|---|
| Multi-organisation SaaS: Root Admin, organisations, plans, billing, isolation, SMTP, Tally | `scripts/tests/saas-api.test.mjs` | **81/81 passed** (83/83 on the first run, which included the Root first-login password change) |
| User rights: View / Add / Edit / Delete / Approve / Export / Import / Print / Manage settings, per role and per user | `scripts/tests/user-rights-api.test.mjs` | **24/24 passed** (re-run after every later phase) |
| Employees and the Excel import center | `scripts/tests/employees-imports.test.mjs` | **115/115 passed** |
| Help assistant (chatbot) answers for Root, organisation administrator and company user, in English, Hinglish, Hindi, Tamil and AI languages | `scripts/tests/help-assistant.test.mjs` | **38/38 passed** |
| Every "Open / Show me" location exists on the real screen | `scripts/tests/help-locators.mjs` | **40/40 found** |
| Guided tours: every step highlights its target | `scripts/tests/help-screens.cjs` | **25/25 steps** |
| PDF user guides: who may download which guide | `scripts/tests/help-guides.test.mjs` | **18/18 passed** |
| My profile: details, photo upload and checks, portal and help language | `scripts/tests/account-profile.test.mjs` | **23/23 passed** |
| Company data migration (several files, auto-detect, clean-up, re-import, undo) and Root data reset | `scripts/tests/data-migration.test.mjs` | **32/32 passed** |
| Company email: own SMTP server or connected mailbox per company, fallback, rights, encryption, log | `scripts/tests/company-email.test.mjs` | **33/33 passed** |
| Hindi and Tamil help: every article, menu and tour step translated | `scripts/tests/help-translations.test.mts` | **176/176 passed** |
| Company groups: create, rename, delete, Excel / CSV upload per group, move companies, group selector filtering every company list, new companies joining the chosen group | `scripts/tests/business-groups.test.mjs` | **36/36 passed** |
| Financial intelligence in the browser: bank statement PDF read in the portal, preview and import, Excel / CSV statements, reconciliation with vouchers, approve / reject, statement delete, Tally profile, all 30 finance menus open without errors, scanned statement PDF read with OCR | `scripts/tests/finance-ui.test.cjs` | **26/26 passed** |
| RAG knowledge base without an AI service: text, PDF and scanned PDF (OCR) upload, keyword search, delete | `scripts/tests/rag.test.mjs` | **16/16 passed** |
| Settings, profile and language screens (Root dashboard has no password card; Hindi and Tamil portal) | `scripts/tests/settings-screens.cjs` | **all screens captured, no problems** |

**Total: 685 automated checks, all passing.**

## What the tests prove

- **Isolation:** a user of one organisation cannot read or change another organisation's data; each organisation has its own database.
- **Rights are enforced by the server**, not only by hiding buttons: a user without Delete gets HTTP 403 even when calling the API directly.
- **Security:** sessions are required (401 without one); temporary passwords must be changed first; sign-in is rate-limited; email passwords and Aadhaar / bank numbers are encrypted and never returned in full without the right.
- **Data checks:** imports check every row (formats, GSTIN checksum, duplicates, references, plan limits, rights) before anything is saved, and "All or nothing" really rolls back.
- **Guidance:** the help assistant answers each kind of user correctly, and every screen it points to exists.
- **Languages:** English is the default; a chosen portal and help language is remembered per login; questions typed in Hindi or Tamil script find the right topic; languages that need the AI service fall back to English with a notice.
- **Company email:** each company sends from its own address (own SMTP server or a mailbox connected in Email Intelligence); two companies on one server keep their own From address; a company without its own email, or with it disabled, uses the organisation / platform server; passwords are stored encrypted and never returned; a company user without Manage settings cannot see or change the settings; a mailbox may not point at a private or internal address; deleting a company removes its email settings.
- **Data migration:** three client files (company profiles, directors, addresses) are recognised from their headings, cleaned, linked to the right company and saved together; a check saves nothing; the same files again update instead of duplicating; undo removes exactly what an import created; the Root reset clears only business data, needs the typed organisation code and is audited. A real client set of 189 companies, 409 directors and 189 addresses was also run through the screen (check → import → undo): 189 companies, 189 group companies and 594 records imported, 3 empty director rows skipped with the reason, then fully undone.
- **Company groups:** groups are kept per organisation; a list is matched by company code, name, PAN, CIN or group company code; checking a file changes nothing; a company in another group moves on upload; deleting a group keeps its companies; with a group chosen at the top, Financial intelligence, Organisation master, Employees, executive dashboard, Email Intelligence, Company email, GST and Property list only that group's companies; an unknown group id in the browser is ignored.
- **Financial intelligence:** a bank's text PDF is read inside the portal (no outside OCR service) and every line's direction agrees with the running balance; a scanned (image-only) copy is read with OCR (Tesseract) and all 14 lines agree with the balance; reconciliation runs with imported or Tally-synced vouchers; matches can be approved or rejected; a statement can be deleted with its lines. Email Intelligence lists without a "limit" now return every row (they returned only one before).
- **RAG knowledge base:** works without any AI key: documents (also scanned PDFs, via OCR) are indexed and found by keyword search with word forms; meaning search is used when a key is set; documents can be deleted with their passages.
- **Profile:** only image files (checked by content, not only by name) up to 2 MB are accepted as photos; a person sees only their own photo; an organisation user cannot rename themselves; no password or token appears in profile responses.

## Not covered

- A real Tally installation and a real mailbox (simulated servers were used).
- The optional AI-phrased help answers and the AI-only languages (Telugu, Kannada, …): no AI key in the test environment, so the English guide answer with a notice was checked instead.
- Inner screens (tables and forms) are not translated yet; only the menus, header, Settings, help panel and tours are.
- Load and performance testing.
- OCR was checked on a generated scan (clean, straight pages, English). Real phone photos or tilted scans read less well; the portal shows the OCR confidence and asks to check those lines.

## How to run the tests again

Start the application (`pnpm build && pnpm start`), then run each script with the sign-in details in environment variables, as described at the top of each script. Each script prints PASS / FAIL per check and exits with an error if anything fails.
