# Organisation administrator guide

This guide is for the **organisation administrator**: the person who owns their organisation's portal. You add your users, decide what each one may do, and look after your companies, employees, imports, integrations and settings.

## 1. Your portal at a glance

- Your organisation has its **own database**. Nobody from another organisation can see your data.
- You are the **administrator**: you have every right, and you give rights to your users.
- The platform (Root Administrator) manages your plan, expiry and invoices. It does not see your business data unless you ask for help and it opens an audited support session.
- Your plan limits the number of active users, companies and storage (see **Settings → Usage**).

### First sign-in

1. Sign in with the email and the temporary password the platform gave you.
2. Choose your own password (at least 8 characters, with a letter and a digit). Nothing else works until you do.
3. If the platform has not yet activated your organisation, you see "waiting for activation". You can sign in once it is active.

![Pending activation](../screenshots/saas/14-pending-activation.png)

### The screen

- The **left sidebar** groups every menu: Command center, Legal operations, Tax intelligence, Document & evidence, RAG workspace, AI reasoning, Entity management, People, Property intelligence, Data & integrations, Administration.
- **Home** shows every module, grouped the same way.
- **Help** (bottom right) answers questions and runs the tour.

![Home](../screenshots/guide/org-01-home.png)

## 2. Users and logins

Menu: **Administration → User rights**.

![User rights](../screenshots/guide/org-03-user-rights.png)

### Add a user

1. Click **Add user** (top right), or **Invite user** in the **Users** section.
2. Open the **Add User** tab. Fill in Full name, Work email, Job title, Department, Company and Role.
3. Click **Save pending user**. The user is saved with status *Pending*: they cannot sign in yet.

![Add user](../screenshots/guide/org-04-add-user.png)

### Create the login (activate the user)

1. Open **Users** and click the user's name.
2. Type a **Login password** (at least 8 characters, with a letter and a digit) and click **Create login / reset password**. The status becomes *Active*.
3. Give the user their email and password. They can change the password themselves in **Settings**.

Your plan's user limit applies. If it is reached, the portal says so; suspend users who no longer need access, or ask the platform for a larger plan.

![Users](../screenshots/guide/org-05-users.png)

![User details](../screenshots/guide/org-06-user-detail.png)

### Suspend, re-activate or reset a password

| To … | Do this |
|---|---|
| Stop a user signing in | Users → click the user → **Suspend**. They are signed out at once. |
| Let them in again | Users → click the user → **Activate**. |
| Reset a forgotten password | Users → click the user → type a new **Login password** → **Create login / reset password**. |
| Find a user | Search box, or the status filter (Active / Pending / Suspended) and role filter. |

## 3. Rights: who may do what

Every menu has nine rights:

| Right | Allows |
|---|---|
| **View** | Open the menu and see its records. |
| **Add** | Create new records. |
| **Edit** | Change records. |
| **Delete** | Delete records. |
| **Approve** | Approve where the module has approvals. |
| **Export** | Download Excel. |
| **Import** | Bring data in from Excel or integrations. |
| **Print** | PDF and print. |
| **Manage settings** | Change the module's settings. |

A button the user has no right for is not shown. The server also checks every right, so a hidden button cannot be worked around.

### Rights for a whole role

1. **User rights → Roles & permissions**.
2. Choose the role. Click a cell to switch it between allowed and denied.
3. Click **Save changes**.
4. **Create custom role** adds a new role. New roles start with everything denied.

![Roles & permissions](../screenshots/guide/org-08-roles.png)

### Rights for one user

1. **User rights → Users** → click the user.
2. In **Rights for …** click a cell. It cycles **Role** (use the role's setting) → **Allow** → **Deny**.
3. Click **Save rights**. **Reset to role** removes the user's own changes.
4. A user's own Allow or Deny always wins over the role. The change applies from the user's next click.

**Example:** to let one user delete employees but not export them, set *Employee records → Delete* to **Allow** and *Employee records → Export* to **Deny** for that user.

![Rights for one user](../screenshots/guide/org-07-user-rights-matrix.png)

### Salary, bank and Aadhaar

These have a separate right, **Employee salary & bank**:

- **View** shows salary, bank and masked Aadhaar.
- **Edit** allows changing them and showing the full number (eye icon). Every time a full number is shown, it is recorded in the employee's history.

### Audit trail

**User rights → Audit trail** shows who added users, changed rights or created logins. Each company (Organisation master) and each employee (History tab) also keeps its own history.

![Audit trail](../screenshots/guide/org-09-audit-trail.png)

## 4. Companies

Menu: **Entity management → Organisation master**.

1. **Step 1 · Groups:** click the group you work on (or **All groups**). The group at the top of the portal changes with it.
2. **Step 2:** choose the group in the first dropdown, then the company in the second; only that group's companies are listed. New companies (**Add organisation**, **Import companies**) join the chosen group.
3. Each company still has its group company record (GC code); open **Show group company records** under the groups to register, edit or import them.
4. Fill in each company tab by tab: profile, addresses, registrations (PAN, GSTIN, CIN), directors, banking, licences and documents. The compliance calendar and audit trail are also here.
5. Many companies at once: **Import center → Companies**.

Your plan's company limit applies.

![Organisation master](../screenshots/guide/org-02-organisation-master.png)

![Organisation master: groups in Step 1, group then company in Step 2](../screenshots/guide/org-master-groups-01.png)

### Company groups

Menu: **Entity management → Company groups**. A group is a set of your companies, for example one group per business house. Your existing companies were put into one group named after your organisation the first time the page opened.

1. **New group:** click **New group**, type the name and click **Save group**. **Rename** changes the name; **Delete group** removes the group but keeps its companies (they show under **No group**).
2. **Add companies by Excel:** open the group and choose an Excel or CSV file under **Add companies from Excel**. Each row needs a **Company code**, **Legal name / Company name**, **PAN**, **CIN** or **Group company code**. Click **Check file**: the rows found, already in the group, coming from another group and not found are listed. Click **Add N companies to this group**. Use a separate file for each group. **Download template** gives an empty list.
3. Companies that are not yet in the portal are added first with **Import center → Company data migration**; there, **New companies go to group** chooses their group.
4. **Move companies:** tick them in the list, choose the group in **Move selected to** and click **Move**.
5. **Work in one group:** choose the group in the selector at the top of the portal (next to your organisation name), or click **Work in this group**. Financial intelligence, Organisation master, Employees, GST, Property, Email, Company email and the executive dashboard then list only that group's companies. **All groups** shows every company. New companies you add are put in the group chosen at the top.

![Excel list checked before adding](../screenshots/guide/groups-01-upload-check.png)

![Companies of a group](../screenshots/guide/groups-02-group-companies.png)

![Moving a company to another group](../screenshots/guide/groups-03-move.png)

![Renaming a group](../screenshots/guide/groups-04-rename.png)

![Group selector at the top: the company dropdown shows only this group](../screenshots/guide/groups-05-selector.png)

## 5. Employees

Menu: **People → Employees**.

- Directory with search (ID, name, email, mobile, PAN) and filters (company, department, status, type).
- **New employee**: company, Employee ID and full name are required. Mistakes are shown under each field.
- Click an employee to see the profile, **Documents** (upload PDF, images, Word, Excel up to 15 MB), **Team** and **History**.
- **Departments & designations** tab: add, edit, deactivate.
- **Excel** / **PDF** export exactly the filtered list.

![Employees](../screenshots/employees/01-employee-directory.png)

![Employee profile](../screenshots/employees/04-employee-profile.png)

## 6. Import from Excel

Menu: **Data & integrations → Import center**. Types: Employees, Departments, Designations, Companies.

1. Choose the type and click **Download template**. Columns marked * are required; the *Instructions* sheet lists allowed values.
2. Choose the file (.xlsx, .xls or .csv, up to 5,000 rows) and click **Upload & validate**.
3. Match columns if asked.
4. Check the preview. Every row shows its own errors: missing fields, wrong formats, GSTIN checksum and PAN, duplicates, unknown company / department / manager, plan limit, rights. **Error rows (Excel)** downloads them to fix.
5. Choose **Import the valid rows** or **All or nothing**, then **Confirm import**.
6. The summary and **Import history** show the result. An import runs once only.

![Import preview](../screenshots/employees/10-import-preview-errors.png)

### Company data migration (several files at once)

Use this to bring in existing company data, for example three files: **company profiles**, **directors** and **addresses**. You can add more files (any Organisation master tab, or group companies).

1. **Import center → Company data migration (several files)**.
2. Drop or choose all the files together. The portal recognises each sheet from its column headings (sheets such as *Field guide* are skipped), even if the headings are not on the first row.
3. Click **Check files**. Nothing is saved yet. For each file you see:
   - how many rows are ready, new or an update of existing data;
   - **Skipped rows**, with the reason (for example "Full legal name and DIN are both empty", "Company not found");
   - **Fixed automatically / notes**, for example:
     - an empty company code takes the group company code (GC-…);
     - PAN written as "Not Available" is left empty, and a PAN already used by another company is left empty on the second one;
     - "Limited company" is read as *Public limited company*; an unknown entity type is saved as *Other*;
     - "DIN-NAME" in one cell is split into DIN and name;
     - text that is not a date (e.g. a name in the date column) is left empty;
     - an address whose *Effective to* equals *Effective from* is treated as current.
4. **Download check report** saves this list as a CSV file. Fix the files if needed and check again.
5. Click **Import now**. Companies, their group companies, directors and addresses are saved together and linked: rows find their company by **company code**, **group company code** or **company name** (spelling of "Pvt Ltd" and capitals do not matter), including companies created by the same import.
6. Importing the same files again updates the existing rows; it does not create duplicates.
7. **Migration history** lists every import. **Undo** removes what that import created (companies, group companies and records). Rows it only updated keep their new values.

You need the **Import** right on *Organisation records*; Undo also needs **Delete**.

![Files added](../screenshots/guide/migration-01-files.png)

![Check result](../screenshots/guide/migration-02-check.png)

![Imported, with history and Undo](../screenshots/guide/migration-03-imported.png)

## 7. Integrations

Menu: **Data & integrations → Integrations & data sources**.

### Tally

1. In Tally, allow connections:
   - **TallyPrime:** F1 Help → Settings → Connectivity → *TallyPrime acts as* = Both, port 9000.
   - **Tally.ERP 9:** F12 → Advanced Configuration → *Tally.ERP 9 is acting as* = Both, port 9000.
2. Click **Add Tally**. Enter the Tally computer's name or IP, the port and the company name exactly as in Tally.
3. Click **Test**. The edition (TallyPrime or Tally.ERP 9) is detected automatically.
4. Click **Sync** (ledgers and vouchers for a date range) or **Ledgers only**. **Sync history** shows every run.
5. Set **Portal company** on the connection: its receipt and payment vouchers are then used in that company's bank reconciliation (Financial intelligence).

![Tally](../screenshots/saas/11-org-tally.png)

### Email (SMTP)

1. Open the **Email (SMTP)** tab.
2. Fill in host, port, security, user, password and From address. Click **Save settings**.
3. Click **Send test**. Without your own server, mails go through the platform server.

The password is stored encrypted and is never shown again.

![Email](../screenshots/saas/12-org-smtp.png)

### Company email (each company sends from its own address)

Each company of the organisation can send its own mails (alerts, reminders, notices) from its own address. A company without its own email uses the organisation server above, or the platform server when the organisation has none.

1. In the **Email (SMTP)** tab, scroll to **Company email**. The list shows every company, the address it sends from and through which server. Search by name, code or email, or show only companies *With own email* / *Using the default*.
2. Click **Set up** (or **Change**) on the company and choose:
   - **Connected mailbox**: a mailbox already connected in **Email Intelligence → Mailboxes** (Google or Microsoft sign-in, or an app password with its SMTP server). The mail goes out from that mailbox's address.
   - **Own SMTP server**: host, port, security, user, password, From name and From email of the company's mail server.
   - **Default server**: back to the organisation / platform server.
3. Click **Save**, then **Send test**. **Emails of this company** lists every mail sent for that company, with failures and their reason.

Passwords are stored encrypted and never shown again. Setting **Status** to *Disabled* keeps the settings but sends through the default server. Only the Organisation Administrator, or a user with **Manage settings** on *Integrations & data sources*, can change these settings.

![Company email list](../screenshots/guide/company-email-01-list.png)

![Company with its own SMTP server](../screenshots/guide/company-email-02-own-server.png)

![Company sending through a connected mailbox](../screenshots/guide/company-email-03-mailbox.png)

## 8. Bank statements and reconciliation

Menu: **Financial intelligence**. Choose the company and financial year at the top right.

1. **Upload statement:** choose the bank's statement as PDF (downloaded from net-banking), Excel or CSV. The portal reads the lines itself, works out withdrawal and deposit from the running balance, and shows how many lines agree with the balance. Review and import.
2. A statement saved as **Awaiting PDF extraction** is read with **Read lines from PDF**.
3. A **scanned** PDF (a photo of paper) is read with OCR inside the portal (English, up to 40 pages). The preview says so and gives the OCR confidence: check those lines against the paper statement. If nothing can be read (unclear or rotated scan), download the statement again from net-banking as PDF or Excel.
4. **Reconciliation:** book vouchers come from the Tally connection linked to the company (see Tally above) or from an imported voucher file. Run reconciliation, then **Approve** or **Reject** each match. Unmatched bank lines stay listed.
5. A wrong statement can be deleted with its lines in **Statement records**, unless one of its matches was approved.

## 9. Settings

Menu: **Administration → Settings**. You can also click your name or photo at the bottom of the menu.

**My profile** (top of the page) is about you:

- **Personal details**: photo (JPG, PNG or WEBP, up to 2 MB), mobile and designation. Your name and email are set in **User rights → Users**.
- **Language**: portal language and help assistant language (see below).
- **Sign-in & security**: change your own password.

**Organisation** (below) is about the whole organisation:

- **Organisation profile**: name, GSTIN, address, contact. Click **Save profile**.
- **Subscription**: plan and expiry.
- **Usage**: users, companies and storage against your plan's limits.
- **Invoices** from the platform.

To change the plan, contact the platform.

![Settings](../screenshots/guide/org-10-settings.png)

### Language

Each person chooses their own language in **Settings → My profile → Language**. The default is English.

- **Portal language**: English, हिन्दी (Hindi), Hinglish or தமிழ் (Tamil). Menus, the header, Settings, the help panel and the tour switch at once. Detailed screens (tables, forms) stay in English for now.
- **Help assistant language**: the four above, plus Telugu, Kannada, Malayalam, Marathi, Gujarati, Bengali, Punjabi, Odia and Urdu. Those extra languages are marked **AI**: they need the AI service on the server. Without it, the answer comes in English with a short notice.
- The language can also be changed straight from the **Help** panel (the *Answer language* list at the top). It is remembered for your login.

![Portal in Hindi](../screenshots/guide/org-13-portal-hindi.png)

![Help answer in Hindi](../screenshots/guide/org-14-help-hindi.png)

![Portal and help in Tamil](../screenshots/guide/org-15-portal-and-help-tamil.png)

## 10. Help assistant, tour and these guides

- **Help** answers in the language you choose (English by default; Hindi, Hinglish, Tamil and more), for example "user ko rights kaise de" or "Tally kahan hai", and **Show me** opens the screen and highlights the button.
- **Help → Tour** walks through the portal.
- **Help → User guides (PDF)** downloads this guide and the **company user guide**. Give the company user guide to your users.

![Help](../screenshots/guide/org-12-help-guides.png)

## 11. Quick answers

| I want to … | Go to |
|---|---|
| Add a user | User rights → Add user → Save pending user |
| Let a user sign in | User rights → Users → user → Create login / reset password |
| Block a user | User rights → Users → user → Suspend |
| Give one user Delete / Export / Print | User rights → Users → user → Rights for … → Allow → Save rights |
| Change rights for a whole role | User rights → Roles & permissions → Save changes |
| Add a company | Organisation master |
| Add an employee | Employees → New employee |
| Bring data from Excel | Import center |
| Connect Tally | Integrations & data sources → Tally |
| Set our mail server | Integrations & data sources → Email (SMTP) |
| See plan, expiry, usage | Settings |
| Change my password | Settings → My profile → Sign-in & security |
| Load company, director and address files together | Import center → Company data migration |
| Let a company send from its own email | Integrations & data sources → Email (SMTP) → Company email |
| Take back an import | Import center → Company data migration → Migration history → Undo |
| Add my photo | Settings → My profile → Upload photo |
| Use the portal in Hindi or Tamil | Settings → My profile → Language |
| See who changed what | User rights → Audit trail |
| Make a group of companies | Company groups → New group |
| Put companies in a group from Excel | Company groups → group → Add companies from Excel |
| Move a company to another group | Company groups → tick → Move selected to → Move |
| Show only one group's companies | Group selector at the top of the portal |
| Read a bank statement PDF | Financial intelligence → Upload statement |
| Reconcile bank with Tally | Integrations → Tally → Portal company; then Financial intelligence → Reconciliation |
