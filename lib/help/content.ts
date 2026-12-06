/**
 * Help content for the in-app assistant and guided tours. Written from the real
 * screens: button and menu names here are the names shown in the portal.
 * Shared by the server (search) and the browser (tours, "open this menu").
 *
 * Audiences:
 *  - root       Root Administrator (platform console)
 *  - org-admin  Organisation administrator (owner of an organisation's portal)
 *  - user       Company user inside an organisation (works with the rights given)
 */

export type Audience = 'root' | 'org-admin' | 'user'

/** Where an article lives on screen: open a menu, then optionally click a tab, then highlight something. */
export type Locator = {
  /** Sidebar menu (organisation portal) or top tab (root console). */
  nav?: string
  /** A tab or button to click after opening the menu (matched on its visible text). */
  click?: string
  /** What to highlight (visible text of a button / heading). Defaults to the menu itself. */
  highlight?: string
}

export type HelpArticle = {
  id: string
  audiences: Audience[]
  title: string
  /** Short Hinglish line used when the question is in Hinglish / Hindi. */
  titleHi: string
  keywords: string[]
  summary: string
  summaryHi: string
  steps: string[]
  /** The right needed (organisation portal), shown when the user lacks it. */
  right?: { surface: string; action: 'view' | 'add' | 'edit' | 'delete' | 'export' | 'import' | 'print' | 'approve' | 'manage_settings' }
  /** Only the organisation administrator can do this (not given through rights). */
  adminOnly?: boolean
  where?: Locator
}

export type MenuInfo = { label: string; group: string; audiences: Audience[]; description: string; keywords: string[] }

// ─────────────────────────────────────────────────────────────── menus

const ORG: Audience[] = ['org-admin', 'user']

export const ROOT_MENUS: MenuInfo[] = [
  { label: 'Dashboard', group: 'Root console', audiences: ['root'], description: 'Platform figures: organisations (active, pending, suspended, setup failed, expiring), users, logins in the last 24 hours, database storage, money collected and outstanding.', keywords: ['dashboard', 'overview', 'figures', 'stats', 'summary'] },
  { label: 'Organisations', group: 'Root console', audiences: ['root'], description: 'Every organisation (tenant) with plan, status, setup, expiry, users and administrator. Create organisations and open "Manage" for status, subscription, email server, users, setup log and audit.', keywords: ['organisation', 'organization', 'tenant', 'client', 'customer', 'company list'] },
  { label: 'Plans', group: 'Root console', audiences: ['root'], description: 'Subscription plans: free or paid, monthly / yearly price, tax %, trial days, limits on users, companies and storage.', keywords: ['plan', 'plans', 'package', 'pricing', 'subscription plan', 'limit'] },
  { label: 'Billing', group: 'Root console', audiences: ['root'], description: 'Subscription invoices of all organisations: record payments, cancel, print PDF, export to Excel.', keywords: ['billing', 'invoice', 'payment', 'paid', 'due', 'outstanding'] },
  { label: 'Email', group: 'Root console', audiences: ['root'], description: 'The platform email (SMTP) server used for platform mails and by every organisation without its own server.', keywords: ['email', 'smtp', 'mail server', 'mail'] },
  { label: 'Settings', group: 'Root console', audiences: ['root'], description: 'Your own profile: name, mobile, designation, photo, portal language, help assistant language and password.', keywords: ['settings', 'setting', 'profile', 'my profile', 'photo', 'language', 'password', 'site settings'] },
  { label: 'Audit', group: 'Root console', audiences: ['root'], description: 'Platform audit trail and login history (successful and failed), with search and Excel / PDF export.', keywords: ['audit', 'log', 'history', 'login history', 'who did'] },
]

export const ORG_MENUS: MenuInfo[] = [
  { label: 'Home', group: 'Command center', audiences: ORG, description: 'Start page with every module of the portal grouped by area.', keywords: ['home', 'start'] },
  { label: 'Executive dashboard', group: 'Command center', audiences: ORG, description: 'Organisation-level dashboard of companies, compliance and key figures.', keywords: ['dashboard', 'executive', 'kpi'] },
  { label: 'AI chief of staff', group: 'Command center', audiences: ORG, description: 'AI briefing and priorities across matters.', keywords: ['ai', 'chief of staff', 'briefing'] },
  { label: 'Alerts & deadlines', group: 'Command center', audiences: ORG, description: 'Upcoming deadlines and alerts.', keywords: ['alert', 'deadline', 'reminder', 'due date'] },
  { label: 'Decision intelligence', group: 'Command center', audiences: ORG, description: 'Decision support views.', keywords: ['decision'] },
  { label: 'Case management', group: 'Legal operations', audiences: ORG, description: 'Legal cases and matters.', keywords: ['case', 'matter', 'legal case', 'litigation'] },
  { label: 'Advocate workspace', group: 'Legal operations', audiences: ORG, description: 'Workspace for advocates on assigned matters.', keywords: ['advocate', 'lawyer'] },
  { label: 'Client portal', group: 'Legal operations', audiences: ORG, description: 'Client-facing view of matters.', keywords: ['client portal', 'client'] },
  { label: 'Legal research', group: 'Legal operations', audiences: ORG, description: 'Legal research workspace.', keywords: ['research', 'judgement', 'judgment', 'case law'] },
  { label: 'Drafting studio', group: 'Legal operations', audiences: ORG, description: 'Draft legal documents and replies.', keywords: ['draft', 'drafting', 'reply', 'notice reply'] },
  { label: 'GST intelligence', group: 'Tax intelligence', audiences: ORG, description: 'GST notices, filings, research and calculations.', keywords: ['gst', 'gstin', 'gst notice', 'gst return', 'tax'] },
  { label: 'Income tax intelligence', group: 'Tax intelligence', audiences: ORG, description: 'Income-tax records, notices and documents.', keywords: ['income tax', 'itr', 'tds', 'assessment'] },
  { label: 'Financial intelligence', group: 'Tax intelligence', audiences: ORG, description: 'Financial records, statements and finance reports.', keywords: ['finance', 'financial', 'accounts', 'balance sheet', 'ledger'] },
  { label: 'Document intelligence', group: 'Document & evidence', audiences: ORG, description: 'Documents with AI extraction.', keywords: ['document', 'documents'] },
  { label: 'OCR & extraction', group: 'Document & evidence', audiences: ORG, description: 'Read text from scanned documents.', keywords: ['ocr', 'scan', 'extract'] },
  { label: 'Evidence matrix', group: 'Document & evidence', audiences: ORG, description: 'Evidence mapped to issues.', keywords: ['evidence'] },
  { label: 'Contradiction analysis', group: 'Document & evidence', audiences: ORG, description: 'Contradictions found across documents.', keywords: ['contradiction'] },
  { label: 'Chronology', group: 'Document & evidence', audiences: ORG, description: 'Timeline of events.', keywords: ['chronology', 'timeline'] },
  { label: 'Limitation & deadlines', group: 'Document & evidence', audiences: ORG, description: 'Limitation periods and statutory deadlines.', keywords: ['limitation'] },
  { label: 'RAG knowledge base', group: 'RAG workspace', audiences: ORG, description: 'Private knowledge base: upload PDF (also scanned, read with OCR), Word, text or CSV documents and search them by words; with an AI key also by meaning. Documents can be deleted.', keywords: ['rag', 'knowledge base', 'search documents', 'upload knowledge', 'document search', 'delete document'] },
  { label: 'Adversarial AI', group: 'AI reasoning', audiences: ORG, description: 'AI arguments from the opposing side.', keywords: ['adversarial'] },
  { label: 'Risk intelligence', group: 'AI reasoning', audiences: ORG, description: 'Risk views across matters.', keywords: ['risk'] },
  { label: 'Legal knowledge graph', group: 'AI reasoning', audiences: ORG, description: 'Links between laws, cases and entities.', keywords: ['knowledge graph', 'graph'] },
  { label: 'Citation verification', group: 'AI reasoning', audiences: ORG, description: 'Check citations.', keywords: ['citation'] },
  { label: 'Organisation master', group: 'Entity management', audiences: ORG, description: 'Group companies and companies of your organisation: profile, addresses, registrations (PAN, GSTIN, CIN), directors, banking, licences, documents, compliance calendar and audit trail. Also Excel import of group companies and companies.', keywords: ['company', 'companies', 'group company', 'organisation master', 'entity', 'pan', 'cin', 'director'] },
  { label: 'Organisation report', group: 'Entity management', audiences: ORG, description: 'Reports across the organisation\'s companies.', keywords: ['report', 'organisation report'] },
  { label: 'Company groups', group: 'Entity management', audiences: ORG, description: 'Groups of companies (for example MARG Group): create, rename and delete groups, add companies to a group by uploading an Excel list, and move companies from one group to another. The group chosen at the top of the portal decides which companies every company list and dropdown shows.', keywords: ['group', 'groups', 'company group', 'business group', 'move company', 'excel upload', 'group selector'] },
  { label: 'Vendor directory', group: 'Entity management', audiences: ORG, description: 'Vendors list.', keywords: ['vendor', 'supplier'] },
  { label: 'Employees', group: 'People', audiences: ORG, description: 'Employee directory with search and filters, employee profile (documents, team, history), departments and designations, Excel / PDF export. Salary, bank and Aadhaar need a separate right.', keywords: ['employee', 'employees', 'staff', 'karmchari', 'department', 'designation', 'salary', 'aadhaar', 'hr'] },
  { label: 'Property Dashboard', group: 'Property intelligence', audiences: ORG, description: 'Property intelligence: land bank, title, approvals, government records and property finance (all property menus are in this group).', keywords: ['property', 'land', 'title deed', 'parcel'] },
  { label: 'V-INTEL MAIL', group: 'Data & integrations', audiences: ORG, description: 'Email intelligence: mailboxes, unified inbox, important mails, company and department views, AI assistant, search, security / DLP, automation, analytics and mail settings.', keywords: ['mail', 'email intelligence', 'inbox', 'mailbox', 'v-intel'] },
  { label: 'Integrations & data sources', group: 'Data & integrations', audiences: ORG, description: 'Connect Tally (TallyPrime / Tally.ERP 9, detected automatically) and your organisation\'s own email (SMTP) server.', keywords: ['integration', 'tally', 'smtp', 'email server', 'connect'] },
  { label: 'Import center', group: 'Data & integrations', audiences: ORG, description: 'Import Employees, Departments, Designations and Companies from Excel: template, validation with row errors, confirm, history and error file.', keywords: ['import', 'excel', 'upload excel', 'bulk', 'template'] },
  { label: 'User rights', group: 'Administration', audiences: ORG, description: 'Users (add, create login, activate, suspend), roles and their rights, each user\'s own rights (View, Add, Edit, Delete, Approve, Export, Import, Print, Manage settings), access policies and audit trail.', keywords: ['user', 'users', 'rights', 'role', 'permission', 'access', 'login'] },
  { label: 'Security & audit', group: 'Administration', audiences: ORG, description: 'Security and audit views.', keywords: ['security', 'audit'] },
  { label: 'AI models', group: 'Administration', audiences: ORG, description: 'AI models used by the portal.', keywords: ['ai model', 'model'] },
  { label: 'Settings', group: 'Administration', audiences: ORG, description: 'Your organisation: profile (name, GSTIN, address, contact), subscription and expiry, usage against plan limits, subscription invoices, and My profile (photo, mobile, portal and help language, password).', keywords: ['settings', 'setting', 'profile', 'subscription', 'password', 'plan', 'usage'] },
]

// ─────────────────────────────────────────────────────────────── articles

export const ARTICLES: HelpArticle[] = [
  // ── Root Administrator
  {
    id: 'root-create-organisation', audiences: ['root'],
    title: 'Create a new organisation', titleHi: 'Nayi organisation kaise banayein',
    keywords: ['create organisation', 'new organisation', 'add organisation', 'new client', 'tenant', 'onboard', 'banana', 'naya'],
    summary: 'Organisations → New organisation. Each organisation gets its own database automatically.',
    summaryHi: 'Organisations tab me "New organisation" dabaiye. Har organisation ka apna alag database apne aap ban jaata hai.',
    steps: [
      'Open the Organisations tab and click "New organisation".',
      'Fill in code, name, GSTIN / address if you have them.',
      'Choose the Plan (Free or a paid plan) and the Billing cycle (yearly / monthly).',
      'Choose "Activate now" or leave it pending to activate later.',
      'Enter the administrator\'s name, email and a temporary password (they must change it at first sign-in).',
      'Click Create. The database is set up automatically; the Setup column shows "Ready" when done.',
    ],
    where: { nav: 'Organisations', highlight: 'New organisation' },
  },
  {
    id: 'root-activate-organisation', audiences: ['root'],
    title: 'Activate, suspend, deactivate or archive an organisation', titleHi: 'Organisation ko active / suspend kaise karein',
    keywords: ['activate organisation', 'suspend organisation', 'deactivate', 'archive', 'pending activation', 'organisation status', 'chalu', 'band', 'active karna'],
    summary: 'Organisations → Manage → Status & access.',
    summaryHi: 'Organisations me us organisation ke saamne "Manage" dabaiye, phir "Status & access" me Activate / Suspend / Deactivate / Archive.',
    steps: [
      'Open the Organisations tab and click "Manage" on the organisation.',
      'In "Status & access" click Activate (only when Setup is Ready), Suspend, Deactivate or Archive.',
      'Suspended, inactive or expired organisations cannot sign in; their users see a message instead.',
    ],
    where: { nav: 'Organisations', highlight: 'Manage' },
  },
  {
    id: 'root-subscription', audiences: ['root'],
    title: 'Change an organisation\'s plan, billing cycle or expiry', titleHi: 'Organisation ka plan / expiry kaise badlein',
    keywords: ['change plan', 'upgrade', 'downgrade', 'renew', 'expiry', 'subscription', 'billing cycle', 'free to paid', 'extend'],
    summary: 'Organisations → Manage → Subscription → Save subscription.',
    summaryHi: 'Manage → Subscription me Plan, Billing cycle, Start aur Expiry badal kar "Save subscription" dabaiye.',
    steps: [
      'Organisations → "Manage" on the organisation.',
      'In "Subscription" choose the Plan, Billing cycle, Start and Expiry dates (free plans have no expiry).',
      'Click "Save subscription". Usage against the plan\'s user / company limits is shown below.',
      'For a paid plan, "Create invoice" raises the subscription invoice (see Billing).',
    ],
    where: { nav: 'Organisations', highlight: 'Manage' },
  },
  {
    id: 'root-plans', audiences: ['root'],
    title: 'Create or edit subscription plans', titleHi: 'Plans kaise banayein / badlein',
    keywords: ['plan', 'new plan', 'edit plan', 'price', 'pricing', 'free plan', 'paid plan', 'user limit', 'company limit', 'storage limit'],
    summary: 'Plans tab → New plan / Edit.',
    summaryHi: 'Plans tab me "New plan" ya "Edit" se plan ka price, tax, aur users / companies / storage ki limit set karein.',
    steps: [
      'Open the Plans tab and click "New plan" (or "Edit" on a plan).',
      'Choose Paid or Free, set monthly / yearly price, tax %, trial days.',
      'Set Max users, Max companies and Storage MB (empty = unlimited).',
      'Set "Available for new organisations" and click "Save plan".',
    ],
    where: { nav: 'Plans', highlight: 'New plan' },
  },
  {
    id: 'root-billing', audiences: ['root'],
    title: 'Invoices and payments', titleHi: 'Invoice aur payment kaise record karein',
    keywords: ['invoice', 'payment', 'billing', 'paid', 'record payment', 'outstanding', 'overdue', 'receipt'],
    summary: 'Create invoices from Organisations → Manage → Subscription; record payments in the Billing tab.',
    summaryHi: 'Invoice Manage → Subscription → "Create invoice" se banta hai; payment Billing tab me "Payment" se record hota hai.',
    steps: [
      'To raise an invoice: Organisations → Manage → Subscription → "Create invoice".',
      'Open the Billing tab to see all invoices.',
      'Click "Payment" to record a payment, "PDF" to print, "Cancel" to cancel an invoice; Excel exports the list.',
    ],
    where: { nav: 'Billing' },
  },
  {
    id: 'root-support-session', audiences: ['root'],
    title: 'Open an organisation\'s portal to help them (support session)', titleHi: 'Kisi organisation ke portal me support ke liye kaise jayein',
    keywords: ['support', 'open organisation', 'login as', 'impersonate', 'help organisation', 'inside organisation', 'organisation data', 'andar'],
    summary: 'Organisations → Manage → "Open organisation (support)". Every action is audited.',
    summaryHi: 'Manage → "Open organisation (support)" dabaiye; aap us organisation ka portal dekh sakte hain, har action audit hota hai. Wapas aane ke liye "Return to Root Admin".',
    steps: [
      'Organisations → "Manage" → "Open organisation (support)" (setup must be Ready).',
      'You now see that organisation\'s portal; an amber bar says "Root support session · every action is audited".',
      'Inside you can, for example, add users, activate them and set rights in User rights.',
      'Click "Return to Root Admin" on the amber bar to go back.',
    ],
    where: { nav: 'Organisations', highlight: 'Manage' },
  },
  {
    id: 'root-reset-admin', audiences: ['root'],
    title: 'Reset an organisation administrator\'s password', titleHi: 'Organisation admin ka password reset kaise karein',
    keywords: ['reset password', 'forgot password', 'admin password', 'administrator password', 'locked out', 'password bhool'],
    summary: 'Organisations → Manage → "Reset administrator password".',
    summaryHi: 'Manage → "Reset administrator password" se naya temporary password set karein; admin ko pehli login par badalna hoga.',
    steps: [
      'Organisations → "Manage" on the organisation.',
      'Click "Reset administrator password" and enter a temporary password.',
      'The administrator signs in with it and must set a new password.',
    ],
    where: { nav: 'Organisations', highlight: 'Manage' },
  },
  {
    id: 'root-users', audiences: ['root'],
    title: 'See or activate users of an organisation', titleHi: 'Organisation ke users dekhna / active karna',
    keywords: ['users of organisation', 'activate user', 'user status', 'last login', 'user active', 'user ko active'],
    summary: 'Organisations → Manage → Users shows every user, role, status and last login. Users are activated inside the organisation.',
    summaryHi: 'Manage → Users me sab users, unka role, status aur last login dikhta hai. User ko active karne ke liye "Open organisation (support)" se andar jaa kar User rights → Users me "Activate" dabaiye (ya organisation admin khud kare).',
    steps: [
      'Organisations → "Manage" → the "Users" card lists email, name, role, status and last login.',
      'To activate or suspend a user: "Open organisation (support)" → User rights → Users → open the user → Activate / Suspend.',
      'The organisation administrator can do the same from their own portal.',
    ],
    where: { nav: 'Organisations', highlight: 'Manage' },
  },
  {
    id: 'root-setup-failed', audiences: ['root'],
    title: 'Organisation setup failed', titleHi: 'Organisation setup fail ho gaya to kya karein',
    keywords: ['setup failed', 'provisioning', 'retry', 'database error', 'not ready'],
    summary: 'Organisations → Manage → "Retry setup"; the Setup log shows each step.',
    summaryHi: 'Manage me "Setup log" dekhiye aur "Retry setup" dabaiye.',
    steps: ['Organisations → "Manage" on the organisation.', 'Read the error under "Status & access" and the "Setup log".', 'Click "Retry setup". Activate once Setup shows Ready.'],
    where: { nav: 'Organisations', highlight: 'Manage' },
  },
  {
    id: 'root-data-reset', audiences: ['root'],
    title: "Reset (clear) an organisation's data", titleHi: 'Kisi organisation ka data reset / delete kaise karein',
    keywords: ['reset', 'reset data', 'clear data', 'delete data', 'remove data', 'data hatana', 'data delete', 'wipe', 'migration data hatana', 'fresh start', 'saaf'],
    summary: 'Organisations → Manage → "Data reset" → choose Companies & company data and/or Employees → reason → type the organisation code → "Clear selected data".',
    summaryHi: 'Organisations → Manage → "Data reset" tab → kya hatana hai chuniye (Companies & company data / Employees) → reason likhiye → organisation code type kariye → "Clear selected data". Organisation, users, rights aur plan waise hi rehte hain.',
    steps: [
      'Open Organisations, click Manage on the organisation, then the "Data reset" tab.',
      'Tick what to clear: "Companies & company data" and/or "Employees". The current counts are shown.',
      'Write a reason (kept in the audit log) and type the organisation code to confirm.',
      'Click "Clear selected data". The organisation, its logins, rights, settings and plan stay. This cannot be undone.',
      'To remove only one import, open the organisation (support) → Import center → Company data migration → "Undo".',
    ],
    where: { nav: 'Organisations' },
  },
  {
    id: 'root-smtp', audiences: ['root'],
    title: 'Email (SMTP) server for the platform or an organisation', titleHi: 'Email (SMTP) server kahan set karein',
    keywords: ['smtp', 'email server', 'mail server', 'email settings', 'mail setting', 'gmail', 'test mail'],
    summary: 'Email tab for the platform server; Organisations → Manage → Email (SMTP) for one organisation.',
    summaryHi: 'Platform ka SMTP "Email" tab me; kisi ek organisation ka Manage → "Email (SMTP)" me. Save ke baad "Send test" se check karein.',
    steps: [
      'Platform server: open the Email tab, fill host, port, security, user and password, "Save settings", then "Send test".',
      'One organisation: Organisations → Manage → "Email (SMTP)". Empty = that organisation uses the platform server.',
      'Passwords are stored encrypted and never shown again.',
    ],
    where: { nav: 'Email' },
  },
  {
    id: 'root-audit', audiences: ['root'],
    title: 'Audit trail and login history', titleHi: 'Audit aur login history kahan dekhein',
    keywords: ['audit', 'log', 'login history', 'failed login', 'who changed', 'activity'],
    summary: 'Audit tab: platform actions and logins, with search and Excel / PDF.',
    summaryHi: 'Audit tab me har action aur login (safal / asafal) dikhte hain; Excel / PDF me nikal sakte hain.',
    steps: ['Open the Audit tab.', 'Switch between actions and logins, search, and export to Excel or PDF.', 'Organisation-specific audit is also in Organisations → Manage.'],
    where: { nav: 'Audit' },
  },
  {
    id: 'root-own-password', audiences: ['root'],
    title: 'Change your own password', titleHi: 'Apna password kaise badlein',
    keywords: ['change my password', 'my password', 'own password', 'password change', 'password badalna'],
    summary: 'Settings (top bar) → "Sign-in & security" → Change password.',
    summaryHi: 'Upar "Settings" tab kholiye; "Sign-in & security" me purana aur naya password daal kar "Change password" dabaiye.',
    steps: ['Click the "Settings" tab at the top (or your photo / name at the top right).', 'In "Sign-in & security" enter the current password and the new one twice.', 'Click "Change password". Other devices are signed out.'],
    where: { nav: 'Settings' },
  },
  {
    id: 'root-profile', audiences: ['root'],
    title: 'Update your profile, photo or language', titleHi: 'Apni profile, photo ya language kaise badlein',
    keywords: ['profile', 'my profile', 'photo', 'picture', 'avatar', 'language', 'bhasha', 'hindi', 'tamil', 'english', 'hinglish', 'name change', 'mobile number'],
    summary: 'Settings (top bar): personal details, photo, portal language, help assistant language and password.',
    summaryHi: 'Upar "Settings" tab me naam, mobile, designation, photo, portal ki language aur chatbot ki language — sab yahin badalte hain.',
    steps: ['Click the "Settings" tab at the top (or your photo / name at the top right).', 'Personal details: change name, mobile or designation and click "Save profile". "Upload photo" adds your photo (JPG, PNG or WEBP, up to 2 MB).', 'Language: choose the portal language and the help assistant language, then click "Save language". The menus change at once.'],
    where: { nav: 'Settings' },
  },


  {
    id: 'root-guides', audiences: ['root'],
    title: 'Download the user guides (PDF) and the test report', titleHi: 'User guide PDF / test report kahan se download karein',
    keywords: ['user guide', 'guide pdf', 'pdf guide', 'manual', 'user manual', 'documentation', 'help document', 'guide download', 'download guide', 'test report', 'guide'],
    summary: 'Help → "Guides": Root Administrator guide, organisation administrator guide, company user guide and the test report.',
    summaryHi: 'Help kholiye aur upar "Guides" dabaiye — Root Admin guide, organisation admin guide, company user guide aur test report ki PDF yahin se "Download" hoti hai.',
    steps: ['Click "Help" (bottom right).', 'Click "Guides" at the top of the panel.', 'Click "Download" next to the guide. Hand the organisation administrator and company user guides to your customers.'],
    where: { highlight: 'Help' },
  },

  // ── Organisation administrator / users
  {
    id: 'org-add-user', audiences: ['org-admin'], adminOnly: true,
    title: 'Add a new user and give them a login', titleHi: 'Naya user kaise add karein aur login kaise banayein',
    keywords: ['add user', 'new user', 'create user', 'invite', 'login', 'create login', 'user banana', 'naya user', 'add member'],
    summary: 'User rights → "Add user" → "Save pending user"; then open the user and "Create login / reset password".',
    summaryHi: 'User rights me "Add user" (ya Users me "Invite user") dabaiye, naam, email, role bhar kar "Save pending user". Phir us user ko khol kar "Login password" daal ke "Create login / reset password" — user Active ho jaata hai.',
    steps: [
      'Open User rights and click "Add user" (top right), or "Invite user" in the Users section.',
      'In the "Add user" tab fill Full name, Work email, Job title, Department, Company and Role.',
      'Click "Save pending user" — the user is saved with status Pending.',
      'Open the user, type a "Login password" (min. 8 characters) and click "Create login / reset password". The status becomes Active.',
      'Give them the email and password; they can change the password in Settings.',
      'Your plan\'s user limit applies (see Settings → Usage).',
    ],
    where: { nav: 'User rights', highlight: 'Add user' },
  },
  {
    id: 'org-activate-user', audiences: ['org-admin'], adminOnly: true,
    title: 'Activate or suspend a user', titleHi: 'User ko active / suspend kaise karein',
    keywords: ['activate user', 'active user', 'suspend user', 'block user', 'disable user', 'enable user', 'user active', 'user band', 'chalu karna', 'user ko active'],
    summary: 'User rights → Users → open the user → Activate / Suspend.',
    summaryHi: 'User rights → Users me user ko kholiye aur "Activate" ya "Suspend" dabaiye. Suspend karte hi user sign out ho jaata hai.',
    steps: [
      'Open User rights → Users and click the user (use search or the status filter: Active / Pending / Suspended).',
      'Click "Activate" to allow sign-in, or "Suspend" to stop it — a suspended user is signed out immediately.',
      'A Pending user needs a login first: type a password and click "Create login / reset password".',
    ],
    where: { nav: 'User rights', click: 'Users' },
  },
  {
    id: 'org-user-rights', audiences: ['org-admin'], adminOnly: true,
    title: 'Give rights to a user (Delete, Export, Print …)', titleHi: 'User ko rights kaise dein (Delete, Export, Print wagairah)',
    keywords: ['rights', 'permission', 'give rights', 'access', 'delete right', 'export right', 'print right', 'import right', 'allow', 'deny', 'adhikar', 'rights kaise de', 'permission dena'],
    summary: 'Per user: User rights → Users → open the user → click cells (Role → Allow → Deny) → "Save rights". Per role: Roles & permissions → "Save changes".',
    summaryHi: 'Ek user ke liye: User rights → Users → user kholiye → "Rights for …" table me cell par click karke Role → Allow → Deny chuniye → "Save rights". Poore role ke liye: "Roles & permissions" me matrix badal kar "Save changes".',
    steps: [
      'Rights are View, Add, Edit, Delete, Approve, Export, Import, Print and Manage settings, for each menu and module.',
      'For one user: User rights → Users → open the user. In "Rights for …" click a cell to cycle Role (inherit) → Allow → Deny, then click "Save rights". "Reset to role" removes the user\'s own changes.',
      'For everyone in a role: User rights → Roles & permissions → choose the role → click cells → "Save changes". "Create custom role" adds a new role.',
      'A user\'s own Allow / Deny wins over the role. Changes apply from their next request.',
    ],
    where: { nav: 'User rights', click: 'Users' },
  },
  {
    id: 'org-roles', audiences: ['org-admin'], adminOnly: true,
    title: 'Create a custom role', titleHi: 'Naya role kaise banayein',
    keywords: ['role', 'custom role', 'new role', 'create role', 'role banana'],
    summary: 'User rights → Roles & permissions → "Create custom role".',
    summaryHi: 'User rights → "Roles & permissions" → "Create custom role", phir us role ke rights matrix me set karke "Save changes".',
    steps: ['User rights → Roles & permissions.', 'Click "Create custom role", give a name and description, click "Create role".', 'Select it, set its rights in the matrix and click "Save changes". New roles start with access denied.'],
    where: { nav: 'User rights', click: 'Roles & permissions', highlight: 'Create custom role' },
  },
  {
    id: 'org-reset-user-password', audiences: ['org-admin'], adminOnly: true,
    title: 'Reset a user\'s password', titleHi: 'User ka password reset kaise karein',
    keywords: ['reset password', 'user password', 'forgot password', 'password bhool gaya', 'new password for user'],
    summary: 'User rights → Users → open the user → type a new "Login password" → "Create login / reset password".',
    summaryHi: 'User rights → Users → user kholiye → naya "Login password" daal kar "Create login / reset password".',
    steps: ['User rights → Users → open the user.', 'Type the new password (min. 8 characters) in "Login password".', 'Click "Create login / reset password" and share the new password with the user.'],
    where: { nav: 'User rights', click: 'Users' },
  },
  {
    id: 'org-own-password', audiences: ['org-admin', 'user'],
    title: 'Change your own password', titleHi: 'Apna password kaise badlein',
    keywords: ['change my password', 'my password', 'password change', 'own password', 'password badalna', 'apna password'],
    summary: 'Settings → My profile → "Sign-in & security" → Change password.',
    summaryHi: 'Settings kholiye; "My profile" me "Sign-in & security" card me purana aur naya password daal kar "Change password" dabaiye.',
    steps: ['Open Settings (Administration group), or click your photo at the top right.', 'In "Sign-in & security" enter your current password and the new one twice.', 'Click "Change password". Other devices are signed out.'],
    where: { nav: 'Settings' },
  },
  {
    id: 'org-profile', audiences: ['org-admin', 'user'],
    title: 'Update your profile, photo or language', titleHi: 'Apni profile, photo ya language kaise badlein',
    keywords: ['profile', 'my profile', 'photo', 'picture', 'avatar', 'language', 'bhasha', 'hindi', 'tamil', 'english', 'hinglish', 'mobile number'],
    summary: 'Settings → My profile: mobile, designation, photo, portal language and help assistant language.',
    summaryHi: 'Settings → "My profile" me mobile, designation, photo, portal ki language aur chatbot ki language badal sakte hain.',
    steps: ['Open Settings (Administration group), or click your photo at the top right.', '"Personal details": change mobile or designation and click "Save profile"; "Upload photo" adds your photo. Your name is set by your administrator.', '"Language": choose the portal language and the help assistant language, then click "Save language". The menus change at once.'],
    where: { nav: 'Settings' },
  },

  {
    id: 'org-settings', audiences: ['org-admin', 'user'],
    title: 'Organisation profile, subscription and usage', titleHi: 'Organisation ki settings kahan hain',
    keywords: ['settings', 'setting', 'profile', 'organisation profile', 'subscription', 'expiry', 'usage', 'limit', 'plan', 'invoice', 'kahan hai setting'],
    summary: 'Settings: organisation profile, subscription and expiry, usage vs plan limits, subscription invoices, your password.',
    summaryHi: 'Settings me organisation ki profile (naam, GSTIN, address), subscription / expiry, plan limit ke saamne usage, invoices aur password change — sab yahin hai.',
    steps: [
      'Open Settings in the Administration group.',
      '"Organisation profile": edit and click "Save profile" (administrator).',
      '"Subscription" and "Usage" show the plan, expiry and users / companies / storage against the limits.',
      'To change the plan, contact the platform (Root Administrator).',
    ],
    where: { nav: 'Settings' },
  },
  {
    id: 'org-company-email', audiences: ['org-admin', 'user'],
    title: 'Send each company\'s mails from its own email address', titleHi: 'Har company ka alag email (company apne email se alert bheje)',
    keywords: ['company email', 'company smtp', 'per company email', 'each company email', 'alag email', 'har company', 'company ka email', 'sender', 'from address', 'alert email', 'company mailbox', 'email config', 'email configuration'],
    summary: 'Integrations & data sources → Email (SMTP) → "Company email" → Set up on the company → Connected mailbox or Own SMTP server → Save → Send test.',
    summaryHi: 'Integrations & data sources → "Email (SMTP)" → neeche "Company email" list → company par "Set up" → "Connected mailbox" (Email Intelligence ka mailbox) ya "Own SMTP server" chuniye → Save → "Send test". Jis company ka apna email nahi, wo organisation / platform server se bhejti hai.',
    steps: [
      'Open Integrations & data sources and the "Email (SMTP)" tab. Scroll to "Company email".',
      'Search the company and click "Set up" (or "Change").',
      'Choose "Connected mailbox" (a mailbox connected in Email Intelligence → Mailboxes, e.g. Gmail or Microsoft 365) or "Own SMTP server" (host, port, user, password, From email).',
      'Click "Save", then "Send test". The company\'s mails now go out from its own address; "Emails of this company" lists them.',
      'Choose "Default server" to return the company to the organisation (or platform) email server.',
    ],
    right: { surface: 'Integrations & data sources', action: 'manage_settings' },
    where: { nav: 'Integrations & data sources', click: 'Email (SMTP)' },
  },
  {
    id: 'org-company-groups', audiences: ['org-admin', 'user'],
    title: 'Company groups: create a group, add companies by Excel, move companies', titleHi: 'Group banana, Excel se company group me daalna, company dusre group me shift karna',
    keywords: ['group', 'groups', 'company group', 'business group', 'new group', 'rename group', 'group excel', 'upload group', 'move company', 'shift company', 'swap group', 'group selector', 'group dropdown', 'all groups'],
    summary: 'Entity management → Company groups → "New group" → open the group → "Add companies from Excel" → "Check file" → "Add N companies to this group". Choose the group at the top of the portal: every company list and dropdown then shows only that group.',
    summaryHi: 'Entity management → "Company groups" → "New group" se group banaiye → group kholiye → "Add companies from Excel" me file chuniye → "Check file" → "Add N companies to this group". Upar header me Group chuniye: phir har company list / dropdown me sirf usi group ki companies aati hain. Company shift karne ke liye list me tick karke "Move selected to" → group → "Move".',
    steps: [
      'Open Entity management → Company groups. Your existing companies are already in one group named after your organisation.',
      'Click "New group", type the name (and a description if you like) and "Save group". Use "Rename" to change a group\'s name, "Delete group" to remove it (its companies are kept, in "No group").',
      'Open a group, choose an Excel or CSV file under "Add companies from Excel" (columns: Company code, Legal name / Company name, PAN, CIN or Group company code) and click "Check file". Found, already in the group, from another group and not found rows are listed.',
      'Click "Add N companies to this group". Upload a separate file for each group. Companies not yet in the portal are added first through Import center → Company data migration, where "New companies go to group" chooses their group.',
      'To move companies, tick them in the list, choose the group in "Move selected to" and click "Move".',
      'Choose the group in the selector at the top of the portal (or "Work in this group"). Financial intelligence, Organisation master, Employees, GST, Property, Email and the dashboard then show only that group\'s companies. "All groups" shows every company.',
    ],
    right: { surface: 'Organisation records', action: 'edit' },
    where: { nav: 'Company groups' },
  },
  {
    id: 'org-finance-statement', audiences: ['org-admin', 'user'],
    title: 'Read a bank statement PDF and reconcile it with the books', titleHi: 'Bank statement PDF padhna aur reconciliation chalana',
    keywords: ['bank statement', 'statement pdf', 'ocr', 'scanned pdf', 'scanned statement', 'pdf ocr', 'reconciliation', 'reconcile', 'bank reconciliation', 'brs', 'tally vouchers', 'unmatched', 'statement upload'],
    summary: 'Financial intelligence → choose company and FY → Upload statement (PDF, Excel or CSV) → review the lines → Import. Then Reconcile: vouchers come from the linked Tally connection or a voucher file; approve or reject each match.',
    summaryHi: 'Financial intelligence → company aur FY chuniye → "Upload statement" me bank ka PDF / Excel / CSV → lines check karke Import. Reconcile chalaiye: vouchers Tally connection (Integrations → Tally me "Portal company" link) se ya voucher file se aate hain; har match ko Approve ya Reject kariye. Scanned (photo) PDF bhi OCR se padha jata hai; un lines ko paper se mila lijiye.',
    steps: [
      'Open Financial intelligence and choose the company and financial year at the top right.',
      'Click "Upload statement" and choose the bank\'s PDF (downloaded from net-banking), Excel or CSV. The portal reads the lines itself and checks them against the running balance; review them and import.',
      'A statement saved earlier as "Awaiting PDF extraction" is read with "Read lines from PDF". A scanned (photographed) PDF is read with OCR inside the portal (English, up to 40 pages); check those lines against the paper. If nothing can be read, download the statement from net-banking as PDF or Excel.',
      'For reconciliation the book vouchers come from Tally: in Integrations & data sources → Tally, set "Portal company" on the connection and sync. You can also import a voucher file.',
      'Run reconciliation. Review the matches: "Approve" or "Reject" each one. Unmatched bank lines stay listed. A wrong statement can be deleted with its lines (unless matches were approved).',
    ],
    right: { surface: 'Financial intelligence', action: 'add' },
    where: { nav: 'Financial intelligence' },
  },
  {
    id: 'org-smtp', audiences: ['org-admin', 'user'],
    title: 'Set up your organisation\'s email (SMTP) server', titleHi: 'Apna email (SMTP) server kaise set karein',
    keywords: ['smtp', 'email server', 'mail server', 'email settings', 'gmail smtp', 'outlook', 'test mail'],
    summary: 'Integrations & data sources → Email (SMTP) → "Save settings" → "Send test".',
    summaryHi: 'Integrations & data sources → "Email (SMTP)" me host, port, user, password bhar kar "Save settings", phir "Send test".',
    steps: [
      'Open Integrations & data sources and the "Email (SMTP)" tab.',
      'Fill host, port, security (SSL / TLS or STARTTLS), user, password and From address.',
      'Click "Save settings", then "Send test" to check.',
      'Without your own server, mails go through the platform server.',
    ],
    right: { surface: 'Integrations & data sources', action: 'manage_settings' },
    where: { nav: 'Integrations & data sources', click: 'Email (SMTP)' },
  },
  {
    id: 'org-tally', audiences: ['org-admin', 'user'],
    title: 'Connect Tally and sync', titleHi: 'Tally kaise connect karein',
    keywords: ['tally', 'tallyprime', 'tally erp', 'tally erp 9', 'sync', 'ledger', 'voucher', 'connect tally'],
    summary: 'Integrations & data sources → Tally → "Add Tally" → "Test" → "Sync".',
    summaryHi: 'Integrations & data sources → Tally → "Add Tally" me Tally computer ka naam / IP aur port (9000) daaliye → "Test" (edition apne aap pata chalta hai) → "Sync".',
    steps: [
      'In Tally: TallyPrime → F1 Help → Settings → Connectivity; Tally.ERP 9 → F12 Configure → Advanced. Set "acts as" Both or Server and note the port (default 9000).',
      'Open Integrations & data sources → Tally → "Add Tally": name, Tally computer (name or IP), port, company in Tally, what to sync.',
      'Click "Test" — TallyPrime or Tally.ERP 9 is detected automatically.',
      'Click "Sync" to bring ledgers / vouchers; "Sync history" shows every run.',
    ],
    right: { surface: 'Integrations & data sources', action: 'import' },
    where: { nav: 'Integrations & data sources', click: 'Tally', highlight: 'Add Tally' },
  },
  {
    id: 'org-companies', audiences: ['org-admin', 'user'],
    title: 'Add a company or group company', titleHi: 'Company kaise add karein',
    keywords: ['add company', 'new company', 'group company', 'company master', 'organisation master', 'company banana', 'kampani'],
    summary: 'Organisation master → register the group company, then "Add organisation" / "Add company" under it. Bulk: "Import companies".',
    summaryHi: 'Organisation master me pehle group company, phir uske neeche company add kijiye. Bahut saari ho to Import center (Companies) ya "Import companies" se Excel.',
    steps: [
      'Open Organisation master.',
      'Register the group company first, then add companies linked to it ("Add organisation" / "Add company").',
      'Fill the profile, addresses, registrations (PAN, GSTIN, CIN), directors, banking, licences and documents tab by tab.',
      'Many companies at once: Import center → Companies (or "Import companies" here) with the Excel template.',
      'Your plan\'s company limit applies.',
    ],
    right: { surface: 'Organisation records', action: 'add' },
    where: { nav: 'Organisation master' },
  },
  {
    id: 'org-employees', audiences: ['org-admin', 'user'],
    title: 'Add or edit an employee', titleHi: 'Employee kaise add karein',
    keywords: ['employee', 'add employee', 'new employee', 'staff', 'karmchari', 'employee banana', 'edit employee'],
    summary: 'Employees → "New employee"; open an employee and "Edit" to change.',
    summaryHi: 'People → Employees → "New employee" dabaiye; pehle Group, phir us group ki Company chuniye; company, Employee ID aur naam zaroori hain. Badalne ke liye employee khol kar "Edit".',
    steps: [
      'Open Employees (People group) and click "New employee".',
      'Choose the Group first, then the Company of that group (the Company list shows only that group\'s companies). Company, Employee ID and Full name are required; also department, designation, manager, dates, contact, PAN.',
      'Salary, bank and Aadhaar appear only with the "Employee salary & bank" Edit right.',
      'Click "Save employee". Mistakes are shown under each field.',
      'To change: click the employee → "Edit".',
    ],
    right: { surface: 'Employee records', action: 'add' },
    where: { nav: 'Employees', highlight: 'New employee' },
  },
  {
    id: 'org-ask-netfix', audiences: ['org-admin', 'user'],
    title: 'Ask Netfix: questions about your data', titleHi: 'Ask Netfix se apne data ke baare me poochiye',
    keywords: ['ask netfix', 'assistant', 'chief of staff', 'ai', 'question', 'sawaal', 'poochna', 'rag', 'knowledge'],
    summary: 'Click "Ask Netfix" at the top. It answers from your live records (companies, groups, employees, users, GST notices, reconciliations, reviews), your uploaded documents, the GST library and this guide, showing its sources.',
    summaryHi: 'Upar "Ask Netfix" dabaiye. Ye aapke live data (companies, groups, employees, users, GST notices, reconciliation, reviews), upload kiye documents, GST library aur guide se jawab deta hai, sources ke saath.',
    steps: [
      'Click "Ask Netfix" in the top bar (or "Open AI chief of staff" on the dashboard).',
      'Type a question, e.g. "Kitne employees hai?", "Who is SMP005?", "Show open GST notices", "What does Section 16(2)(aa) say?".',
      'Click a figure or "Open …" under Sources to go to that menu.',
      'You only get answers from modules your rights let you view. Legal content is a preliminary view that needs professional review.',
    ],
    where: { nav: 'Home', highlight: 'Ask Netfix' },
  },
  {
    id: 'org-employee-documents', audiences: ['org-admin', 'user'],
    title: 'Employee documents, photo and history', titleHi: 'Employee ke documents / photo / history',
    keywords: ['employee document', 'upload document', 'photo', 'employee history', 'offer letter', 'id proof'],
    summary: 'Employees → click the employee → Documents / History tabs.',
    summaryHi: 'Employee par click karke "Documents" tab me upload (PDF, image, Word, Excel; 15 MB tak), "History" me kisne kya badla.',
    steps: ['Employees → click the employee.', 'Documents tab: choose type and optional expiry, then "Upload". Profile tab: "Change photo".', 'History tab shows every change, upload and reveal of a full number.'],
    right: { surface: 'Employee records', action: 'edit' },
    where: { nav: 'Employees' },
  },
  {
    id: 'org-departments', audiences: ['org-admin', 'user'],
    title: 'Departments and designations', titleHi: 'Department / designation kaise banayein',
    keywords: ['department', 'designation', 'add department', 'add designation', 'vibhag', 'pad'],
    summary: 'Employees → "Departments & designations" → Add.',
    summaryHi: 'Employees → "Departments & designations" tab → "Add". Jo use me hai use delete nahi kar sakte, inactive kar sakte hain.',
    steps: ['Open Employees and the "Departments & designations" tab.', 'Click "Add" on Departments or Designations, enter code and name, "Save".', 'In-use entries cannot be deleted — untick Active instead.'],
    right: { surface: 'Employee records', action: 'add' },
    where: { nav: 'Employees', click: 'Departments & designations' },
  },
  {
    id: 'org-salary-right', audiences: ['org-admin', 'user'],
    title: 'Who can see salary, bank and Aadhaar', titleHi: 'Salary / bank / Aadhaar kaun dekh sakta hai',
    keywords: ['salary', 'bank', 'aadhaar', 'ctc', 'hidden', 'masked', 'full number', 'sensitive'],
    summary: 'A separate right "Employee salary & bank": View to see, Edit to change and to show full numbers.',
    summaryHi: '"Employee salary & bank" ka alag right hai: View se salary / bank dikhta hai, Edit se badal sakte hain aur pura number (eye icon) dekh sakte hain. Aadhaar aur account number encrypted rehte hain.',
    steps: ['Administrator: User rights → open the user → "Employee salary & bank" → Allow View and / or Edit → "Save rights".', 'Full Aadhaar / account numbers are shown only with Edit, and each time it is recorded in the employee\'s history.'],
    where: { nav: 'Employees' },
  },
  {
    id: 'org-data-migration', audiences: ['org-admin', 'user'],
    title: 'Migrate company data from several Excel files', titleHi: 'Kai Excel files se company data ek saath import (migration)',
    keywords: ['migration', 'migrate', 'data migration', 'several files', 'multiple files', 'teen file', '3 files', 'company profile file', 'directors file', 'addresses file', 'bulk company', 'undo import', 'import undo', 'purana data', 'old data', 'data dalna', 'data daalna'],
    summary: 'Import center → "Company data migration (several files)" → add all files → "Check files" → "Import now". Undo from Migration history.',
    summaryHi: 'Import center → "Company data migration (several files)" → saari files ek saath daaliye (company profile, directors, addresses …) → "Check files" → jo theek hua / chhoota dikhega → "Import now". Galti ho to Migration history me "Undo".',
    steps: [
      'Open Import center and choose the tab "Company data migration (several files)".',
      'Add all the files together (company profiles, directors, addresses, any other Organisation master tab or group companies). Each sheet is recognised from its column headings.',
      'Click "Check files". Nothing is saved yet: you see new and updated companies and records, rows that will be skipped (with the reason) and what was fixed automatically. "Download check report" saves the list.',
      'Fix skipped rows in the files if you need them, check again, then click "Import now".',
      'To take an import back, click "Undo" in Migration history. It removes what that import created.',
    ],
    right: { surface: 'Organisation records', action: 'import' },
    where: { nav: 'Import center', click: 'Company data migration (several files)' },
  },
  {
    id: 'org-import', audiences: ['org-admin', 'user'],
    title: 'Import from Excel', titleHi: 'Excel se data import kaise karein',
    keywords: ['import', 'excel', 'upload excel', 'bulk upload', 'template', 'csv', 'import employees', 'import companies', 'excel se'],
    summary: 'Import center → choose type → Download template → Upload & validate → Confirm import.',
    summaryHi: 'Import center → type chuniye (Employees / Departments / Designations / Companies) → template download → file upload → har row ki galti dekhiye → "Confirm import". Galat rows ka Excel bhi download hota hai.',
    steps: [
      'Open Import center (Data & integrations group) and choose what you import.',
      'Download the template, fill the Data sheet (columns with * are required).',
      'Choose the file and click "Upload & validate". Match columns if asked.',
      'Check the preview: every row shows its errors. "Error rows (Excel)" downloads them.',
      'Choose "Import the valid rows" or "All or nothing" and click "Confirm import". The summary and history show the result.',
    ],
    right: { surface: 'Employee records', action: 'import' },
    where: { nav: 'Import center' },
  },
  {
    id: 'org-export', audiences: ['org-admin', 'user'],
    title: 'Export to Excel or PDF / print', titleHi: 'Excel / PDF me kaise nikalein',
    keywords: ['export', 'excel', 'pdf', 'print', 'download list', 'report download'],
    summary: 'Use the Excel / PDF buttons on a list; they need the Export (and Print for PDF) right.',
    summaryHi: 'List ke upar "Excel" / "PDF" button hote hain. Inke liye Export (PDF ke liye Print) right chahiye — na dikhe to administrator se maangiye.',
    steps: ['Filter the list to what you need.', 'Click "Excel" or "PDF". Only the filtered rows are exported.', 'No button? You do not have the Export / Print right — ask your administrator.'],
    right: { surface: 'Employee records', action: 'export' },
    where: { nav: 'Employees', highlight: 'Excel' },
  },
  {
    id: 'org-no-access', audiences: ['org-admin', 'user'],
    title: 'A button is missing or I get "You do not have the right"', titleHi: 'Button nahi dikh raha / "right nahi hai" aa raha hai',
    keywords: ['access denied', 'no right', 'not allowed', 'button missing', 'cannot delete', 'cannot export', 'permission denied', 'nahi dikh', 'right nahi'],
    summary: 'Buttons are shown only for the rights you hold. Ask your organisation administrator to allow it in User rights.',
    summaryHi: 'Jo right aapke paas nahi hai uska button nahi dikhta. Apne organisation administrator se kahiye ki User rights me aapko woh right (jaise Delete / Export / Print) de.',
    steps: ['Note the menu and the action (for example "Employee records — Delete").', 'Ask your administrator: User rights → Users → you → set it to Allow → "Save rights".', 'Then refresh the page.'],
  },
  {
    id: 'org-plan-limit', audiences: ['org-admin', 'user'],
    title: 'User or company limit reached', titleHi: 'User / company limit poori ho gayi',
    keywords: ['limit', 'user limit', 'company limit', 'plan limit', 'upgrade', 'more users', '402'],
    summary: 'Limits come from your plan; see Settings → Usage. The Root Administrator can change the plan.',
    summaryHi: 'Users / companies ki limit plan se aati hai — Settings → Usage me dekhiye. Plan badalne ke liye platform (Root Admin) se sampark karein.',
    steps: ['Open Settings → Usage to see used / allowed.', 'Suspend users who no longer need access, or ask the platform to upgrade the plan.'],
    where: { nav: 'Settings' },
  },
  {
    id: 'org-audit', audiences: ['org-admin'], adminOnly: true,
    title: 'Who changed what (audit trail)', titleHi: 'Kisne kya badla — audit kahan dekhein',
    keywords: ['audit', 'audit trail', 'who changed', 'history', 'log', 'activity'],
    summary: 'User rights → Audit trail (rights and users); each company and employee also has its own history.',
    summaryHi: 'User rights → "Audit trail"; har company (Organisation master → Audit trail) aur employee (History tab) ki apni history bhi hai.',
    steps: ['User rights → Audit trail for users and rights changes.', 'Organisation master → a company → Audit trail for company records.', 'Employees → an employee → History.'],
    where: { nav: 'User rights', click: 'Audit trail' },
  },
  {
    id: 'org-guides', audiences: ['org-admin', 'user'],
    title: 'Download the user guide (PDF)', titleHi: 'User guide PDF kahan se download karein',
    keywords: ['user guide', 'guide pdf', 'pdf guide', 'manual', 'user manual', 'documentation', 'help document', 'guide download', 'download guide', 'test report', 'guide'],
    summary: 'Help → "Guides" → "Download". Administrators get their own guide and the company user guide.',
    summaryHi: 'Help kholiye aur upar "Guides" dabaiye, phir guide ke saamne "Download". Administrator ko apni guide aur company user guide dono milti hain — company user guide apne users ko dijiye.',
    steps: ['Click "Help" (bottom right).', 'Click "Guides" at the top of the panel.', 'Click "Download" next to the guide you need.'],
    where: { highlight: 'Help' },
  },
  {
    id: 'org-find-menu', audiences: ['org-admin', 'user'],
    title: 'Find a menu or feature', titleHi: 'Koi menu / feature kahan hai',
    keywords: ['where is', 'which menu', 'find', 'menu', 'kahan', 'kaun sa menu', 'search'],
    summary: 'The left sidebar groups every menu; Home shows them all. Ask me "where is …" with the feature name.',
    summaryHi: 'Baayi taraf ke sidebar me saare menu group me hain; Home par bhi sab dikhte hain. Mujhse feature ka naam lekar poochiye, jaise "Tally kahan hai".',
    steps: ['Use the sidebar groups (Command center, Legal operations, Tax intelligence, …, Administration).', 'Or open Home to see every module.', 'Or take the portal tour from this help panel.'],
    where: { nav: 'Home' },
  },
]

// ─────────────────────────────────────────────────────────────── tours

export type TourStep = { title: string; body: string } & Locator
export type Tour = { id: string; audience: Audience; title: string; steps: TourStep[] }

export const TOURS: Tour[] = [
  {
    id: 'root', audience: 'root', title: 'Root Admin console tour',
    steps: [
      { title: 'Welcome, Root Administrator', body: 'This console manages the whole platform: organisations, plans, billing, email and audit. It never shows an organisation\'s business data unless you open a support session.' },
      { nav: 'Dashboard', title: 'Dashboard', body: 'Platform figures at a glance: organisations by status, users, logins, storage, money collected and outstanding.' },
      { nav: 'Organisations', title: 'Organisations', body: 'Every organisation with plan, status, setup and expiry. Use search, filters and Excel / PDF here.' },
      { nav: 'Organisations', highlight: 'New organisation', title: 'Create an organisation', body: 'Choose Free or a paid plan, activate now or later, and give the administrator a temporary password. Its own database is created automatically.' },
      { nav: 'Organisations', highlight: 'Manage', title: 'Manage an organisation', body: 'Activate / suspend, change subscription, create invoices, set its email server, reset the administrator password, see users and open its portal for support.' },
      { nav: 'Plans', title: 'Plans', body: 'Free and paid plans with prices, tax and limits on users, companies and storage.' },
      { nav: 'Billing', title: 'Billing', body: 'All subscription invoices: record payments, print PDF, cancel, export.' },
      { nav: 'Email', title: 'Platform email', body: 'The SMTP server used for platform mails and by organisations without their own.' },
      { nav: 'Audit', title: 'Audit', body: 'Every platform action and login, searchable and exportable.' },
      { nav: 'Settings', title: 'Your settings', body: 'Your profile, photo, language of the portal and of this assistant, and your password.' },
      { highlight: 'Help', title: 'Ask me anytime', body: 'Open Help and ask in English or Hinglish, for example "organisation ko active kaise kare". I can also open the right screen for you. "Guides" has the PDF user guides and the test report.' },
    ],
  },
  {
    id: 'org-admin', audience: 'org-admin', title: 'Organisation portal tour (administrator)',
    steps: [
      { title: 'Welcome to your portal', body: 'You are the administrator of your organisation. Your data lives in your organisation\'s own database. This tour shows where everything is.' },
      { nav: 'Home', title: 'Home', body: 'All modules grouped by area. The left sidebar has the same groups.' },
      { nav: 'Organisation master', title: 'Organisation master', body: 'Your group companies and companies: profile, registrations, directors, banking, licences, documents, compliance calendar.' },
      { nav: 'Employees', title: 'Employees', body: 'Employee directory, profiles with documents and history, departments and designations, Excel / PDF.' },
      { nav: 'Import center', title: 'Import center', body: 'Bring employees, departments, designations and companies from Excel — every row is checked before anything is saved.' },
      { nav: 'Integrations & data sources', title: 'Integrations', body: 'Connect Tally (detected automatically) and your own email server.' },
      { nav: 'User rights', title: 'User rights', body: 'Add users, create logins, activate / suspend, and decide per role or per user who may View, Add, Edit, Delete, Approve, Export, Import, Print or Manage settings.' },
      { nav: 'Settings', title: 'Settings', body: 'My profile (photo, language, password), organisation profile, subscription, usage against plan limits and invoices.' },
      { highlight: 'Help', title: 'Help is always here', body: 'Ask things like "user ko rights kaise de" or "Tally kahan hai" and I will show you the steps and open the screen. "Guides" has the PDF user guides — give the company user guide to your users.' },
    ],
  },
  {
    id: 'user', audience: 'user', title: 'Portal tour',
    steps: [
      { title: 'Welcome', body: 'This portal shows the menus of your organisation. What you can do in each depends on the rights your administrator gave you.' },
      { nav: 'Home', title: 'Home', body: 'All modules grouped by area; the left sidebar has the same groups.' },
      { nav: 'Organisation master', title: 'Companies', body: 'Companies of your organisation and their records.' },
      { nav: 'Employees', title: 'Employees', body: 'Employee directory and profiles (if you have the right).' },
      { nav: 'Settings', title: 'Settings', body: 'My profile (photo, language, password) and your organisation\'s details.' },
      { highlight: 'Help', title: 'Need something?', body: 'Ask me "where is …" or "how do I …". If a button is missing, you probably need a right — ask your administrator. "Guides" has your PDF user guide.' },
    ],
  },
]

export const SUGGESTIONS: Record<Audience, string[]> = {
  root: ['Nayi organisation kaise banaye?', 'Organisation ko active kaise kare?', 'Plan ya expiry kaise badle?', 'Organisation admin ka password reset', 'SMTP kahan set kare?'],
  'org-admin': ['User ko active kaise karu?', 'User ko rights kaise de?', 'Naya user kaise add kare?', 'Tally kaise connect kare?', 'Settings kahan hai?', 'Excel se employees import'],
  user: ['Apna password kaise badlu?', 'Export button nahi dikh raha', 'Employee kaise add kare?', 'Settings kahan hai?', 'Excel se import kaise kare?'],
}
