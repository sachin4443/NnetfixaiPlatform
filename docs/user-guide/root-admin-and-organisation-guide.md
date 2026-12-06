# User guide: Root Administrator and Organisation Administrator

Screenshots are from the real application (`docs/screenshots/saas/`). The test organisations are named "Acme Test …".

## 1. Root Administrator

### First sign-in
Sign in with `ROOT_ADMIN_EMAIL` and the temporary password, then choose your own password.

![First sign-in](../screenshots/saas/13-first-login-password.png)

### Dashboard
The dashboard shows:
- organisations by status;
- setup failures;
- users;
- logins and failed logins in the last 24 hours;
- storage;
- money collected and outstanding;
- renewals due;
- recent activity.

![Dashboard](../screenshots/saas/01-root-dashboard.png)

### Organisations
- Search, filter by status or plan, sort by a column header, and export to Excel or PDF.
- Click **Manage** on a row to work with that organisation.

![Organisations](../screenshots/saas/02-root-organisations.png)

### Create an organisation
1. **New organisation**: fill in the profile.
2. Choose the **Plan**:
   - **Free** has no expiry and no invoices.
   - A paid plan needs a billing cycle; start and expiry are optional and default to one cycle.
3. Tick **Activate now**, or leave it unticked. Unticked, the organisation waits in *Pending activation* and its users see "waiting for activation" until you press **Activate**.
4. Enter the Organisation Administrator's name, email and a temporary password. They must change it at first sign-in.
5. Press **Create organisation**. Its own empty database is created; this takes up to a minute.

![New organisation](../screenshots/saas/03-root-new-organisation.png)

### Manage an organisation
- **Activate / Suspend / Deactivate / Archive.**
  - Every status except Active needs a reason.
  - Every status except Active signs everyone in that organisation out.
- **Subscription:** change the plan, cycle and dates, or create an invoice.
- **Reset administrator password:** sets a new temporary password.
- **Retry setup:** shown only when database creation failed.
- **Open organisation (support):** asks for a reason and opens the organisation as its administrator, with an orange banner. Every action is audited. Use **Return to Root Admin** to leave.
- **Email (SMTP) tab:** fill in the organisation's own mail server for them.

![Manage organisation](../screenshots/saas/04-root-organisation-manage.png)
![Support session](../screenshots/saas/15-root-support-session.png)

### Plans
- Create or edit plans: Free or Paid, monthly and yearly price, GST %, trial days.
- Set the limits for users, companies and storage. Leave a limit empty for unlimited.

![Plans](../screenshots/saas/06-root-plans.png)

### Billing
- **Payment:** record a payment against an invoice.
  - Answer **OK** only when the money has actually been received (Confirmed). **Cancel** records the payment as Pending.
  - Only Confirmed payments mark an invoice Paid.
  - A paid invoice extends the organisation's expiry.
- **PDF:** print the invoice.

![Billing](../screenshots/saas/07-root-billing.png)

### Email (platform SMTP)
- This is the default mail server for every organisation that has none of its own.
- The password is stored encrypted and is never shown again.
- **Send test** reports the real result.

![Platform SMTP](../screenshots/saas/08-root-platform-smtp.png)

### Audit
- Platform audit log and login history (filter: failed only).
- Export to Excel or PDF.

![Audit](../screenshots/saas/09-root-audit.png)

## 2. Organisation Administrator

1. First sign-in: set your own password.
2. While the organisation is pending activation you see this screen:

   ![Pending activation](../screenshots/saas/14-pending-activation.png)

3. **Settings** shows the organisation profile, subscription and usage (users, companies, storage), your invoices, and Change password.

   ![Settings](../screenshots/saas/10-org-settings.png)

4. **User rights** works as before: add users, create their logins, and set rights per role or per user. The plan's user limit applies.
5. **Integrations & data sources → Tally**
   1. In Tally, enable it as a server:
      - **TallyPrime:** F1 Help → Settings → Connectivity → *TallyPrime acts as* = Both, port 9000.
      - **Tally.ERP 9:** F12 → Advanced Configuration → *Tally.ERP 9 is acting as* = Both, port 9000.
   2. Press **Add Tally**. Enter the computer name or IP, the port, and the company name exactly as it appears in Tally.
   3. Press **Test**. The edition (TallyPrime or Tally.ERP 9) is detected and shown, together with the companies that are open.
   4. Press **Sync** (ledgers and vouchers for a date range) or **Ledgers only**. Click the counts to see and export the data.

   ![Tally](../screenshots/saas/11-org-tally.png)

6. **Integrations → Email (SMTP):** your own mail server. Without one, the platform server is used.

   ![Organisation SMTP](../screenshots/saas/12-org-smtp.png)
