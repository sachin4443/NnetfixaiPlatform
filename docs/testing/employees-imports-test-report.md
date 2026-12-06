# Test report — Employees & Excel import center (Phase 4a)

Date: 2026-12-06 · Build: `next build` (production) · Database: PostgreSQL 16 (MARG organisation database + a second organisation's own database)

## How it was run

```bash
pnpm build && pnpm start
MARG_EMAIL=<marg admin> MARG_PASSWORD=<...> OTHER_EMAIL=<second org admin> OTHER_PASSWORD=<...> \
  node scripts/tests/employees-imports.test.mjs
```

Real HTTP requests to the running app, real files (xlsx, csv, pdf, png), results checked in the database as well as in API responses.

## Result

| Suite | Dev server | Production build |
|---|---|---|
| Employees & imports (`employees-imports.test.mjs`) | 115/115 | **115/115** |
| SaaS regression (`saas-api.test.mjs`) | 81/81 | — |
| User rights regression (`user-rights-api.test.mjs`) | 24/24 | — |

Bug found and fixed while testing: a date such as `2024-13-45` passed the format check and would have reached the database. Dates are now checked as real calendar dates (test IM-29).

## Not covered

- The browser UI was exercised for screenshots (docs/screenshots/employees), not with an automated UI test suite.
- Very large imports (5,000 rows, the limit) were not timed.
- Finance-master imports (ledgers, vouchers) arrive with the accounting phase; the import registry is ready for them.

## Production run — every scenario

| ID | Scenario | Expected | Actual | Result |
|---|---|---|---|---|
| EM-01 | MARG administrator signs in | 200 | 200 | PASS |
| EM-02 | No session: employees list refused | 401 | 401 (Please sign in again.) | PASS |
| EM-03 | No session: import types refused | 401 | 401 (Please sign in again.) | PASS |
| IM-01 | Import types listed for the administrator | 200 | 200 | PASS |
| IM-02 | Four import types available | employees,departments,designations,companies | employees,departments,designations,companies | PASS |
| IM-03 | Template for employees: Data + Instructions sheets, required columns marked * | 200 + sheets + * | 200 Data/Instructions 3 required | PASS |
| IM-04 | Template for departments: Data + Instructions sheets, required columns marked * | 200 + sheets + * | 200 Data/Instructions 2 required | PASS |
| IM-05 | Template for designations: Data + Instructions sheets, required columns marked * | 200 + sheets + * | 200 Data/Instructions 2 required | PASS |
| IM-06 | Template for companies: Data + Instructions sheets, required columns marked * | 200 + sheets + * | 200 Data/Instructions 9 required | PASS |
| IM-07 | Template for an unknown type | 404 | 404 (Unknown import type.) | PASS |
| IM-08 | Companies file validated (nothing saved yet) | 200 | 200 | PASS |
| IM-09 | Preview counts: 5 rows, 2 valid, 3 with errors | 5/2/3 | 5/2/3 | PASS |
| IM-10 | GSTIN check digit is validated | check digit | GSTIN check digit is wrong — please re-check the number. | PASS |
| IM-11 | GSTIN must contain the PAN | does not contain this PAN | GSTIN does not contain this PAN (characters 3-12 must be the PAN). / PAN "ABCDE1234F" is repeated (first at row 4). /... | PASS |
| IM-12 | Repeated code, bad email, missing required field reported on the row | repeated + email + required | Registered address is required. / Invalid email address / Phone: Too small: expected string to have >=7 characters / ... | PASS |
| IM-13 | Validation alone saved nothing | 0 | 0 | PASS |
| IM-14 | All-or-nothing with error rows is refused and rolled back | 422 | 422 | PASS |
| IM-15 | Nothing imported after the all-or-nothing refusal | 4 | 4 | PASS |
| IM-16 | The same batch cannot be run again | 409 | 409 (This import is already failed.) | PASS |
| IM-17 | Error rows downloadable as Excel (row number + reasons) | 3 rows | 200 3 rows | PASS |
| IM-18 | Valid-only import of companies | 200 | 200 | PASS |
| IM-19 | Summary: 2 imported, 1 skipped | 2/1 | 2/1 | PASS |
| IM-20 | Companies are in the database with audit entries | 2/2 | 2/2 | PASS |
| EM-04 | Create department | 201 | 201 | PASS |
| EM-05 | Duplicate department code refused | 409 | 409 (That code or name is already used.) | PASS |
| EM-06 | Invalid department code refused | 400 | 400 (Code: letters, digits, - and _ only) | PASS |
| IM-21 | Departments: existing code and in-file repeat caught | 3/1/2 | 3/1/2 | PASS |
| IM-22 | Departments: 1 imported | 1 | 1 | PASS |
| IM-23 | Designations from CSV, header case ignored, bad level caught | 3/2/1 | 3/2/1 | PASS |
| IM-24 | Designations: 2 imported | 2 | 2 | PASS |
| EM-07 | Masters list companies, departments and designations | all found | true/true/true | PASS |
| EM-08 | Create employee with salary, bank and Aadhaar | 201 | 201 | PASS |
| EM-09 | Aadhaar and account number stored encrypted (last 4 kept) | encrypted, 0123/7890 | 0123/7890 | PASS |
| EM-10 | Invalid email, PAN, IFSC, Aadhaar, PIN rejected field by field | 400 with 5 fields | 400 aadhaar,bankIfsc,email,pan,pinCode | PASS |
| EM-11 | Duplicate Employee ID refused | 409 | 409 (Another employee already has this Employee ID.) | PASS |
| EM-12 | Duplicate email refused | 409 | 409 (Another employee already uses this email.) | PASS |
| EM-13 | Company from outside the organisation refused | 400 | 400 (Company not found in this organisation.) | PASS |
| EM-14 | Leaving date before joining date refused | 400 | 400 (Leaving date is before the joining date) | PASS |
| EM-15 | Create second employee reporting to the first | 201 | 201 | PASS |
| EM-16 | Reporting loop refused (first reports to second) | 400 | 400 (This reporting manager would create a loop in the reporting line.) | PASS |
| EM-17 | Employee cannot report to themselves | 400 | 400 (An employee cannot report to themselves.) | PASS |
| EM-18 | List employees | 200 | 200 | PASS |
| EM-19 | List shows masked Aadhaar / account, never the full numbers or ciphertext | XXXX XXXX 0123 | XXXX XXXX 0123 | PASS |
| EM-20 | Search finds both new employees | 2 | 2 | PASS |
| EM-21 | Filters by status and company | E6591702 | E6591702 | PASS |
| EM-22 | Filter by department | E6591701 | E6591701 | PASS |
| EM-23 | Update employee (salary change, keep Aadhaar) | 200 | 200 | PASS |
| EM-24 | Profile: history records changed fields; salary logged only as "changed" | status from/to, salary=changed | {"status":{"to":"Notice period","from":"Active"},"salary_ctc_annual":"changed"} | PASS |
| EM-25 | Aadhaar kept when left blank on update | 0123 | 0123 | PASS |
| EM-26 | Profile lists direct reports | E6591702 | E6591702 | PASS |
| EM-27 | Reveal full Aadhaar (allowed for administrator) | 234567890123 | 234567890123 | PASS |
| EM-28 | Reveal is recorded in history | revealed_aadhaar | revealed_aadhaar | PASS |
| EM-29 | Upload a PDF document | 201 | 201 | PASS |
| EM-30 | File whose content is not a PDF is refused | 415 | 415 (Allowed: PDF, JPG, PNG, WEBP, Word, Excel, text. The file content must match its type.) | PASS |
| EM-31 | Download returns the same file | 200 %PDF | 200 %PDF- | PASS |
| EM-32 | Upload photo | 200 | 200 | PASS |
| EM-33 | Photo served as image | 200 image/png | 200 image/png | PASS |
| EM-34 | Files stored under the organisation folder | orgs/<org id>/employees/... | orgs/1252c4b7-46df-4708-91dc-6c3c288a13d5/employees/e4e1f0a6-d9dd-43db-bf5b-10fdb94816b5/offer_letter-YVSDAM2kJyGevSW... | PASS |
| EM-35 | Excel export of the filtered list (masked Aadhaar column) | 2 rows, masked | 200 2 rows XXXX XXXX 0123 | PASS |
| EM-36 | PDF export | 200 %PDF | 200 %PDF | PASS |
| RG-01 | Administrator creates a login for an HR member (Finance Team role) | 200/201 | 201 | PASS |
| RG-02 | Member without Employee rights: list refused | 403 | 403 (You do not have the right to view Employee records. Ask your administrator.) | PASS |
| RG-03 | Member without Import right sees no import types | 0 | 0 | PASS |
| RG-04 | Member without Import right: template refused | 403 | 403 (You need Import on Employee records.) | PASS |
| RG-05 | Administrator allows View on Employee records | 200 | 200 | PASS |
| RG-06 | Member can now list employees | 200 | 200 | PASS |
| RG-07 | Without salary & bank right: salary, bank, Aadhaar removed | hidden | {"hidden":true} | PASS |
| RG-08 | Member (View only): create refused | 403 | 403 (You do not have the right to add Employee records. Ask your administrator.) | PASS |
| RG-09 | Member (View only): delete refused | 403 | 403 (You do not have the right to delete Employee records. Ask your administrator.) | PASS |
| RG-10 | Member (View only): Excel export refused | 403 | 403 (You need Export on Employee records.) | PASS |
| RG-11 | Member: reveal Aadhaar refused | 403 | 403 (You need Edit on "Employee salary & bank" to see the full number.) | PASS |
| RG-12 | Member (View only): document delete refused | 403 | 403 (You do not have the right to delete Employee records. Ask your administrator.) | PASS |
| RG-13 | Member with Add: create employee (sensitive values ignored) | 201 | 201 | PASS |
| RG-14 | Salary / Aadhaar / account not saved without the salary & bank Edit right | all null | {"salary_ctc_annual":null,"aadhaar_enc":null,"bank_account_enc":null} | PASS |
| RG-15 | Member with Print only: PDF export allowed | 200 | 200 | PASS |
| RG-16 | Member with Print only: Excel export still refused | 403 | 403 (You need Export on Employee records.) | PASS |
| RG-17 | Member with Import on Employee records sees employee import types only | employees,departments,designations | employees,departments,designations | PASS |
| RG-18 | Member importing Aadhaar without the right: row error | needs Edit on salary & bank | You need Edit on "Employee salary & bank" to import: Aadhaar. | PASS |
| RG-19 | Member cannot import companies (no Import on Organisation records) | 403 | 403 (You need Import on Organisation records.) | PASS |
| RG-20 | With salary & bank View: salary visible | 1400000 | 1400000 | PASS |
| RG-21 | With View only on salary & bank: reveal still refused | 403 | 403 (You need Edit on "Employee salary & bank" to see the full number.) | PASS |
| IM-25 | Unmatched required column → mapping step | 422 mapping | 422 mapping | PASS |
| IM-26 | Auto-mapping found what it could (Employee Name, DOJ, PAN, Aadhaar) | fullName/joiningDate mapped | {"employeeCode":null,"fullName":"Employee Name","company":null,"email":null,"mobile":null,"department":"Dept","design... | PASS |
| IM-27 | Validated with a manual column mapping | 200 | 200 | PASS |
| IM-28 | 4 rows: 2 valid, 2 with errors | 4/2/2 | 4/2/2 | PASS |
| IM-29 | Row errors: unknown company, department, manager, bad date, PAN, Aadhaar | six reasons | Company "NOPE" is not in Organisation master. / Department "Unknown dept" does not exist — import departments first. ... | PASS |
| IM-30 | Existing Employee ID detected as duplicate | already exists | Employee ID E6591701 already exists. | PASS |
| IM-31 | Preview never shows the Aadhaar number | hidden | •••• (hidden) | PASS |
| IM-32 | Stored batch keeps Aadhaar encrypted, not in clear | encrypted | sealed | PASS |
| IM-33 | Valid-only employee import | 200 | 200 | PASS |
| IM-34 | 2 imported, 2 not | 2/2 | 2/2 | PASS |
| IM-35 | Manager from the same file linked; DD/MM/YYYY and Excel serial dates read | E6591703:2024-06-15:E6591704:2345/E6591704:2024-07-01:E6591701: | E6591703:2024-06-15:E6591704:2345/E6591704:2024-07-01:E6591701: | PASS |
| IM-36 | After import the batch no longer keeps sensitive values | masked | masked | PASS |
| IM-37 | Imported employee has a "created" history entry | created | created | PASS |
| IM-38 | Two departments validated | 2 | 2 | PASS |
| IM-39 | Confirm re-checks: a code created meanwhile makes all-or-nothing roll back | 422 0 | 422 0 | PASS |
| IM-40 | The other department was not imported either (rolled back) | 0 | 0 | PASS |
| IM-41 | History lists every import with status and counts | completed + failed entries | departments:failed,employees:completed,employees:validated,designations:completed,departments:completed,companies:com... | PASS |
| IM-42 | A validated import can be cancelled | 200 | 200 | PASS |
| IM-43 | A cancelled import cannot be run | 409 | 409 (This import is already cancelled.) | PASS |
| IM-44 | Non-Excel upload refused | 415 | 415 (Upload an .xlsx, .xls or .csv file.) | PASS |
| IM-45 | Header-only sheet refused | 422 | 422 (The sheet has a header row but no data rows.) | PASS |
| EM-37 | Department in use cannot be deleted | 409 | 409 (4 employee(s) still use this department. Move them first, or mark it inactive.) | PASS |
| EM-38 | Employee with direct reports cannot be deleted | 409 | 409 (2 employee(s) report to Asha Verma. Change their reporting manager first, or set this employee's status to Inact... | PASS |
| EM-39 | Delete an employee without reports (documents removed too) | 200 | 200 | PASS |
| EM-40 | History of the deleted employee is kept | true | true | PASS |
| EM-41 | Delete document | 200 | 200 | PASS |
| EM-42 | Deleted document is gone | 404 | 404 (Document not found.) | PASS |
| IS-01 | Second organisation administrator signs in | 200 | 200 | PASS |
| IS-02 | Second organisation sees none of MARG's employees | 200 0 | 200 0 | PASS |
| IS-03 | MARG employee id from the second organisation → not found | 404 | 404 (Employee not found.) | PASS |
| IS-04 | MARG employee document from the second organisation → not found | 404 | 404 | PASS |
| IS-05 | MARG company code is unknown in the second organisation | not in Organisation master | Company "MC659170A" is not in Organisation master. | PASS |
| IS-06 | MARG import batch from the second organisation → not found | 404 | 404 (Import not found.) | PASS |
| IS-07 | Plan limit: only 3 more compan(ies) allowed on this plan | 3 valid, last row over limit | 3 valid; Your plan allows 3 companies; this row would go over the limit. | PASS |