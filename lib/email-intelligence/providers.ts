/**
 * Provider registry. One source of truth for server hosts, ports, TLS mode and
 * supported authentication methods, consumed by the connect wizard, the
 * accounts API and diagnostics so no screen carries its own copy of presets.
 */

export type AuthMethod = 'oauth_google' | 'oauth_microsoft' | 'app_password' | 'password'

export type ServerPreset = { host: string; port: number; secure: boolean }

export type ProviderPreset = {
  id: string
  label: string
  /** Value stored in `email_accounts.provider`. */
  provider: string
  imap: ServerPreset | null
  smtp: ServerPreset | null
  authMethods: AuthMethod[]
  recommended: AuthMethod
  help: string
  appPasswordUrl?: string
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'gmail', label: 'Gmail', provider: 'Gmail',
    imap: { host: 'imap.gmail.com', port: 993, secure: true },
    smtp: { host: 'smtp.gmail.com', port: 465, secure: true },
    authMethods: ['oauth_google', 'app_password'], recommended: 'oauth_google',
    help: 'Sign in with Google (recommended), or enable 2-Step Verification and create a 16-character app password.',
    appPasswordUrl: 'https://myaccount.google.com/apppasswords',
  },
  {
    id: 'google_workspace', label: 'Google Workspace', provider: 'Google Workspace',
    imap: { host: 'imap.gmail.com', port: 993, secure: true },
    smtp: { host: 'smtp.gmail.com', port: 465, secure: true },
    authMethods: ['oauth_google', 'app_password'], recommended: 'oauth_google',
    help: 'Your Workspace admin must allow IMAP and the OAuth client. App passwords work when 2-Step Verification is on.',
    appPasswordUrl: 'https://myaccount.google.com/apppasswords',
  },
  {
    id: 'microsoft_365', label: 'Microsoft 365', provider: 'Microsoft 365',
    imap: { host: 'outlook.office365.com', port: 993, secure: true },
    smtp: { host: 'smtp.office365.com', port: 587, secure: false },
    authMethods: ['oauth_microsoft', 'app_password'], recommended: 'oauth_microsoft',
    help: 'Sign in with Microsoft. The tenant must allow IMAP and SMTP AUTH for the mailbox.',
  },
  {
    id: 'outlook', label: 'Outlook.com', provider: 'Outlook',
    imap: { host: 'outlook.office365.com', port: 993, secure: true },
    smtp: { host: 'smtp-mail.outlook.com', port: 587, secure: false },
    authMethods: ['oauth_microsoft', 'app_password'], recommended: 'oauth_microsoft',
    help: 'Personal Outlook, Hotmail and Live accounts. Basic passwords are retired; use Microsoft sign-in or an app password.',
    appPasswordUrl: 'https://account.live.com/proofs/AppPassword',
  },
  {
    id: 'yahoo', label: 'Yahoo Mail', provider: 'Yahoo',
    imap: { host: 'imap.mail.yahoo.com', port: 993, secure: true },
    smtp: { host: 'smtp.mail.yahoo.com', port: 465, secure: true },
    authMethods: ['app_password'], recommended: 'app_password',
    help: 'Generate an app password under Account security, then paste it here.',
    appPasswordUrl: 'https://login.yahoo.com/account/security',
  },
  {
    id: 'zoho', label: 'Zoho Mail', provider: 'Zoho',
    imap: { host: 'imap.zoho.com', port: 993, secure: true },
    smtp: { host: 'smtp.zoho.com', port: 465, secure: true },
    authMethods: ['app_password', 'password'], recommended: 'app_password',
    help: 'Enable IMAP access in Zoho Mail settings. Use imappro.zoho.com for paid organisation accounts.',
    appPasswordUrl: 'https://accounts.zoho.com/home#security/app_password',
  },
  {
    id: 'icloud', label: 'iCloud Mail', provider: 'iCloud',
    imap: { host: 'imap.mail.me.com', port: 993, secure: true },
    smtp: { host: 'smtp.mail.me.com', port: 587, secure: false },
    authMethods: ['app_password'], recommended: 'app_password',
    help: 'Create an app-specific password at appleid.apple.com. The username is your full iCloud address.',
    appPasswordUrl: 'https://appleid.apple.com/account/manage',
  },
  {
    id: 'exchange', label: 'Exchange (on-premises)', provider: 'Exchange',
    imap: null, smtp: null,
    authMethods: ['password'], recommended: 'password',
    help: 'Enter the IMAP and SMTP endpoints published by your Exchange server. The host must be reachable from the internet.',
  },
  {
    id: 'custom', label: 'Custom IMAP / SMTP', provider: 'IMAP',
    imap: null, smtp: null,
    authMethods: ['password', 'app_password'], recommended: 'password',
    help: 'Any standards-compliant mail server, including cPanel and hosted domains. Use port 993 (SSL) for IMAP and 465 (SSL) or 587 (STARTTLS) for SMTP.',
  },
]

export function presetFor(idOrProvider: string | null | undefined): ProviderPreset | undefined {
  if (!idOrProvider) return undefined
  return PROVIDER_PRESETS.find((preset) => preset.id === idOrProvider)
    ?? PROVIDER_PRESETS.find((preset) => preset.provider === idOrProvider)
}

/** Stored `auth_mode` values. `imap_password` predates OAuth and is kept for compatibility. */
export const AUTH_MODES = ['none', 'imap_password', 'oauth_google', 'oauth_microsoft'] as const

export function isOAuthMode(authMode: string | null | undefined): authMode is 'oauth_google' | 'oauth_microsoft' {
  return authMode === 'oauth_google' || authMode === 'oauth_microsoft'
}

export const AUTH_METHOD_LABELS: Record<AuthMethod, string> = {
  oauth_google: 'Sign in with Google',
  oauth_microsoft: 'Sign in with Microsoft',
  app_password: 'App password',
  password: 'Server password',
}
