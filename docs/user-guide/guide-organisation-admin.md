# Organisation administrator guide

This guide is for the **organisation administrator**: the person who owns their organisation's portal. You add your users, decide what each one may do, and look after your companies, employees, imports, integrations and settings.

## 1. Your portal at a glance

- Your organisation has its **own database**. Nobody from another organisation can see your data.
- You are the **administrator**: you have every right, and you give rights to your users.
- The platform (Root Administrator) manages your plan, expiry and invoices. It does not see your business data unless you ask for help and it opens an audited support session.
- Your plan limits the number of active users, companies and storage (see **Settings → Usage**).

### First sign-in

1. Sign in with the email and the temporary password the platform gave you.
2. Choose your own password (at least 8 characters). Nothing else works until you do.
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
2. Type a **Login password** (at least 8 characters) and click **Create login / reset password**. The status becomes *Active*.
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

1. Register the group company first.
2. Add the companies under it (**Add organisation** / **Add company**).
3. Fill in each company tab by tab: profile, addresses, registrations (PAN, GSTIN, CIN), directors, banking, licences and documents. The compliance calendar and audit trail are also here.
4. Many companies at once: **Import center → Companies**.

Your plan's company limit applies.

![Organisation master](../screenshots/guide/org-02-organisation-master.png)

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

## 7. Integrations

Menu: **Data & integrations → Integrations & data sources**.

### Tally

1. In Tally, allow connections:
   - **TallyPrime:** F1 Help → Settings → Connectivity → *TallyPrime acts as* = Both, port 9000.
   - **Tally.ERP 9:** F12 → Advanced Configuration → *Tally.ERP 9 is acting as* = Both, port 9000.
2. Click **Add Tally**. Enter the Tally computer's name or IP, the port and the company name exactly as in Tally.
3. Click **Test**. The edition (TallyPrime or Tally.ERP 9) is detected automatically.
4. Click **Sync** (ledgers and vouchers for a date range) or **Ledgers only**. **Sync history** shows every run.

![Tally](../screenshots/saas/11-org-tally.png)

### Email (SMTP)

1. Open the **Email (SMTP)** tab.
2. Fill in host, port, security, user, password and From address. Click **Save settings**.
3. Click **Send test**. Without your own server, mails go through the platform server.

The password is stored encrypted and is never shown again.

![Email](../screenshots/saas/12-org-smtp.png)

## 8. Settings

Menu: **Administration → Settings**.

- **Organisation profile**: name, GSTIN, address, contact. Click **Save profile**.
- **Subscription**: plan and expiry.
- **Usage**: users, companies and storage against your plan's limits.
- **Invoices** from the platform.
- **Change password** for yourself.

To change the plan, contact the platform.

![Settings](../screenshots/guide/org-10-settings.png)

## 9. Help assistant, tour and these guides

- **Help** answers in English or Hinglish, for example "user ko rights kaise de" or "Tally kahan hai", and **Show me** opens the screen and highlights the button.
- **Help → Tour** walks through the portal.
- **Help → User guides (PDF)** downloads this guide and the **company user guide**. Give the company user guide to your users.

![Help](../screenshots/guide/org-12-help-guides.png)

## 10. Quick answers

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
| Change my password | Settings → Change password |
| See who changed what | User rights → Audit trail |
