# Root Administrator guide

This guide is for the **Root Administrator**, the person who runs the whole NetfixAI platform. It explains what the platform is, how it is built, and how to do every Root task, step by step.

## 1. How the platform is built

The platform serves many customer **organisations** from one installation. Each organisation sees only its own data.

| Part | What it holds |
|---|---|
| **Master database** (`SaaS_MasterDB`) | All logins and sessions, the list of organisations, plans, invoices and payments, email servers (encrypted), platform audit and login history. |
| **One database per organisation** | That organisation's business data: companies, employees, users, rights, documents, imports, Tally data. MARG Group (organisation 1001) uses the original database. A new organisation gets its own empty database `saas_org_<number>`. |
| **Root console** | The screens in this guide. It never shows an organisation's business data, except inside an audited support session. |

Every request is routed to the database of the signed-in user's organisation. A request that cannot be routed is refused rather than guessed.

**Three kinds of people use the platform:**

| Who | Signs in to | Can do |
|---|---|---|
| **Root Administrator** (you) | Root console | Create and manage organisations, plans, billing, platform email, audit. |
| **Organisation administrator** | Their organisation's portal | Everything inside their organisation: users, rights, companies, employees, imports, integrations, settings. |
| **Company user** | Their organisation's portal | Only what the organisation administrator allows, right by right. |

Separate PDF guides exist for the organisation administrator and for company users. You can download all of them from **Help → User guides (PDF)** and hand them over.

### Rights

Inside an organisation, every menu has nine rights: **View, Add, Edit, Delete, Approve, Export, Import, Print, Manage settings**. The organisation administrator sets them per role, and can change them for a single user (Allow / Deny wins over the role). The server checks every right on every request: hiding a button is only a convenience.

### Security

- Your Root login is created from the server's secure settings (`ROOT_ADMIN_EMAIL` and a temporary password), never from the source code. At first sign-in you must set your own password.
- Passwords are stored hashed. Email passwords and sensitive fields (Aadhaar, bank account numbers) are encrypted with AES-256-GCM and are never shown again.
- Sign-in is rate-limited against password guessing.
- Every Root action and every sign-in (successful or failed) is written to the audit log.

## 2. First sign-in

1. Open the portal and sign in with the Root email and the temporary password you were given.
2. The portal asks you to choose your own password (at least 8 characters, with a letter and a digit). Nothing else works until you do.

![First sign-in](../screenshots/saas/13-first-login-password.png)

## 3. Dashboard

The dashboard shows the platform at a glance:

- organisations by status (active, pending, suspended, setup failed, expiring soon);
- users and logins in the last 24 hours, with failed logins;
- database storage;
- money collected and outstanding, renewals due;
- recent activity.

![Dashboard](../screenshots/saas/01-root-dashboard.png)

### Settings (your profile)

Click **Settings** in the top menu, or your name and photo at the top right.

- **Personal details**: photo (JPG, PNG or WEBP, up to 2 MB), full name, mobile and designation. Click **Save profile**. The email is the sign-in and is not changed here.
- **Language**: the portal language (English, Hindi, Hinglish, Tamil) and the help assistant language (those four plus nine more Indian languages through the AI service). English is the default. Menus, Settings, Help and the tour switch at once; detailed screens stay in English for now.
- **Sign-in & security**: change your own password (at least 8 characters, with a letter and a digit). Changing it signs you out on other devices.

![Root settings](../screenshots/guide/root-11-settings.png)

## 4. Organisations

The **Organisations** tab lists every organisation with its plan, status, setup state, expiry, users and administrator.

- **Search**, filter by status or plan, and sort by clicking a column header.
- **Excel** / **PDF** export the list as filtered.
- **Manage** on a row opens that organisation.

![Organisations](../screenshots/saas/02-root-organisations.png)

### Create an organisation

1. Click **New organisation** and fill in the profile (name, legal name, GSTIN, PAN, contact, address).
2. Choose the **Plan**:
   - **Free** has no expiry and no invoices.
   - A paid plan needs a billing cycle (monthly or yearly). Start and expiry are optional; they default to one cycle.
3. Tick **Activate now**, or leave it unticked. Unticked, the organisation waits in *Pending activation* and its users see "waiting for activation" until you press **Activate**.
4. Enter the organisation administrator's name, email and a temporary password. They must change it at first sign-in.
5. Click **Create organisation**. The platform creates the organisation's own database, applies all tables, creates the administrator login and checks the result. This takes up to a minute.

![New organisation](../screenshots/saas/03-root-new-organisation.png)

If setup fails, the row shows the failed step and a **Retry setup** button.

### Manage an organisation

Click **Manage** on the organisation's row.

| Action | What it does |
|---|---|
| **Activate** | Allows the organisation's users to sign in. |
| **Suspend / Deactivate / Archive** | Needs a reason. Signs every user of that organisation out at once and blocks them. |
| **Subscription** | Change plan, cycle, start and expiry; create an invoice. |
| **Reset administrator password** | Sets a new temporary password; the administrator must change it at next sign-in. |
| **Retry setup** | Shown only when database creation failed. |
| **Open organisation (support)** | See below. |
| **Email (SMTP) tab** | Set the organisation's own mail server for them. |

![Manage organisation](../screenshots/saas/04-root-organisation-manage.png)

![Organisation SMTP](../screenshots/saas/05-root-organisation-smtp.png)

### Support session (work inside an organisation)

Root does not see an organisation's business data. When an organisation needs help (for example, to activate one of its users), use a support session:

1. **Organisations → Manage → Open organisation (support)**.
2. Enter the reason. The session lasts at most 8 hours.
3. You now work as that organisation's administrator. An orange banner stays on screen, and every action is audited.
4. Click **Return to Root Admin** when done.

![Support session](../screenshots/saas/15-root-support-session.png)

**Example: activate a user of an organisation.** Open the support session, then **User rights → Users**, click the user, type a login password and click **Create login / reset password**. The organisation administrator guide explains these screens in detail.

### Data reset (clear an organisation's data)

Use this when trial or wrongly imported data must go, for example after a test data migration.

1. **Organisations → Manage → Data reset**.
2. Tick what to clear (the current counts are shown):
   - **Companies & company data**: group companies, companies, every Organisation master tab (directors, addresses, registrations, banking, documents …), the property, GST and other records linked to those companies, and their import and migration history.
   - **Employees**: employees, their documents and history, departments and designations. Choose this as well when employees are linked to the companies.
3. Write the reason (kept in the audit log) and type the organisation code to confirm.
4. Click **Clear selected data**.

The organisation itself, its users and logins, rights, settings, plan and billing stay as they are. A reset cannot be undone. To remove only one import, open the organisation (support) and use **Import center → Company data migration → Undo**.

![Data reset](../screenshots/guide/root-12-data-reset.png)

## 5. Plans

- **New plan** creates a plan; click a row to edit it.
- Each plan has: Free or Paid, monthly and yearly price, GST %, trial days.
- Limits: users, companies and storage. Leave a limit empty for unlimited.
- The user limit is enforced when a login is created or re-activated. Companies and storage are shown under usage and warned about at 80%.

![Plans](../screenshots/saas/06-root-plans.png)

## 6. Billing

The **Billing** tab lists all subscription invoices of all organisations.

- An invoice is the plan price for the cycle plus GST %.
- **Payment** records a payment against an invoice:
  - answer **OK** only when the money has actually been received (Confirmed);
  - **Cancel** records it as Pending;
  - only Confirmed payments mark an invoice Paid;
  - a fully paid invoice extends the organisation's expiry to the end of the invoiced period.
- **PDF** prints the invoice. **Excel** exports the list.

![Billing](../screenshots/saas/07-root-billing.png)

## 7. Email (platform SMTP)

- This is the mail server used for platform mails, and by every organisation that has no server of its own.
- Fill in host, port, security, user, password and From address, then **Save settings**.
- The password is stored encrypted and is never shown again.
- **Send test** sends a real mail and reports the real result.

![Platform SMTP](../screenshots/saas/08-root-platform-smtp.png)

## 8. Audit

- The platform audit log: who did what, when, from where.
- Login history, with a filter for failed logins only.
- Search, and export to Excel or PDF.

![Audit](../screenshots/saas/09-root-audit.png)

## 9. Help assistant and tour

The **Help** button (bottom right) answers questions in the language you choose (English by default), for example "organisation ko active kaise kare", and can open the right screen for you (**Show me**). **Help → Tour** walks through the console. **Help → User guides (PDF)** downloads this guide, the organisation administrator guide, the company user guide and the test report.

![Root tour](../screenshots/help/root-05-tour-manage-an-organisation.png)

![Help answer](../screenshots/help/root-01-answer.png)

## 10. Quick answers

| I want to … | Go to |
|---|---|
| Add a customer | Organisations → New organisation |
| Turn a customer on or off | Organisations → Manage → Activate / Suspend |
| Change plan or expiry | Organisations → Manage → Subscription |
| Reset an organisation administrator's password | Organisations → Manage → Reset administrator password |
| Fix something inside an organisation | Organisations → Manage → Open organisation (support) |
| Record a payment | Billing → Payment |
| Change prices or limits | Plans |
| Set the mail server | Email |
| See who did what | Audit |
| Change my own password, photo or language | Settings |
| Clear an organisation's data | Organisations → Manage → Data reset |
