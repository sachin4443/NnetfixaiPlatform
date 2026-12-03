export type AccessCatalogEntry = { group: string; name: string; type: 'Menu' | 'Module' }
export type PermissionState = 'Allow' | 'Deny' | 'Conditional' | 'Inherit'
export type PermissionAction = 'View' | 'Create' | 'Edit' | 'Update' | 'Approve'

export const DEFAULT_ROLES = [
  { name: 'CEO / Platform Owner', category: 'Governance', scope: 'All companies', description: 'Platform-wide visibility, governance ownership, and strategic approvals.', initials: 'CE', tone: 'bg-violet-50 text-violet-700' },
  { name: 'Super Administrator', category: 'Privileged', scope: 'Delegated scope', description: 'Identity and platform administration within delegated authority.', initials: 'SA', tone: 'bg-primary/10 text-primary' },
  { name: 'Administrator', category: 'Administration', scope: 'Assigned company', description: 'Operational administration for assigned companies and departments.', initials: 'AD', tone: 'bg-sky-50 text-sky-700' },
  { name: 'Legal Team', category: 'Legal operations', scope: 'Assigned cases', description: 'Legal matters, agreements, notices, and authorized case records.', initials: 'LE', tone: 'bg-amber-50 text-amber-700' },
  { name: 'Finance Team', category: 'Finance', scope: 'Company + limits', description: 'Budgets, cash flow, payments, and approvals within assigned limits.', initials: 'FI', tone: 'bg-emerald-50 text-emerald-700' },
  { name: 'Advocate Workspace', category: 'External access', scope: 'Assigned matters', description: 'Matter-specific access to assigned cases and authorized documents.', initials: 'AW', tone: 'bg-rose-50 text-rose-700' },
] as const

export const menuCatalog: AccessCatalogEntry[] = [
  { group: 'Command center', name: 'Executive dashboard', type: 'Menu' },
  { group: 'Command center', name: 'AI chief of staff', type: 'Menu' },
  { group: 'Command center', name: 'Alerts & deadlines', type: 'Menu' },
  { group: 'Command center', name: 'Decision intelligence', type: 'Menu' },
  { group: 'Legal operations', name: 'Case management', type: 'Menu' },
  { group: 'Legal operations', name: 'Advocate workspace', type: 'Menu' },
  { group: 'Legal operations', name: 'Client portal', type: 'Menu' },
  { group: 'Legal operations', name: 'Legal research', type: 'Menu' },
  { group: 'Legal operations', name: 'Drafting studio', type: 'Menu' },
  { group: 'Tax intelligence', name: 'GST intelligence', type: 'Menu' },
  { group: 'Tax intelligence', name: 'Income tax intelligence', type: 'Menu' },
  { group: 'Tax intelligence', name: 'Financial intelligence', type: 'Menu' },
  { group: 'Document & evidence', name: 'Document intelligence', type: 'Menu' },
  { group: 'Document & evidence', name: 'OCR & extraction', type: 'Menu' },
  { group: 'Document & evidence', name: 'Evidence matrix', type: 'Menu' },
  { group: 'Document & evidence', name: 'Contradiction analysis', type: 'Menu' },
  { group: 'Document & evidence', name: 'Chronology', type: 'Menu' },
  { group: 'Document & evidence', name: 'Limitation & deadlines', type: 'Menu' },
  { group: 'AI reasoning', name: 'Adversarial AI', type: 'Menu' },
  { group: 'AI reasoning', name: 'Risk intelligence', type: 'Menu' },
  { group: 'AI reasoning', name: 'Legal knowledge graph', type: 'Menu' },
  { group: 'AI reasoning', name: 'Citation verification', type: 'Menu' },
  { group: 'Entity management', name: 'Organisation master', type: 'Menu' },
  { group: 'Entity management', name: 'Organisation report', type: 'Menu' },
  { group: 'Entity management', name: 'Vendor directory', type: 'Menu' },
  { group: 'Data & integrations', name: 'Email intelligence', type: 'Menu' },
  { group: 'Data & integrations', name: 'Integrations & data sources', type: 'Menu' },
  { group: 'Administration', name: 'User rights', type: 'Menu' },
  { group: 'Administration', name: 'Security & audit', type: 'Menu' },
  { group: 'Administration', name: 'AI models', type: 'Menu' },
  { group: 'Administration', name: 'Settings', type: 'Menu' },
]

export const moduleCatalog: AccessCatalogEntry[] = [
  { group: 'Legal operations', name: 'Legal cases', type: 'Module' },
  { group: 'Legal operations', name: 'Matter assignments', type: 'Module' },
  { group: 'Legal operations', name: 'Client entities', type: 'Module' },
  { group: 'Tax intelligence', name: 'GST notices & filings', type: 'Module' },
  { group: 'Tax intelligence', name: 'Income tax records', type: 'Module' },
  { group: 'Tax intelligence', name: 'Financial records', type: 'Module' },
  { group: 'Document & evidence', name: 'Matter documents', type: 'Module' },
  { group: 'Document & evidence', name: 'Evidence records', type: 'Module' },
  { group: 'Entity management', name: 'Organisation records', type: 'Module' },
  { group: 'Entity management', name: 'Vendor records', type: 'Module' },
  { group: 'Data & integrations', name: 'Connected data sources', type: 'Module' },
  { group: 'Administration', name: 'User directory', type: 'Module' },
  { group: 'Administration', name: 'Role assignments', type: 'Module' },
  { group: 'Administration', name: 'Audit events', type: 'Module' },
  { group: 'Administration', name: 'AI model registry', type: 'Module' },
]

export const accessCatalog = [...menuCatalog, ...moduleCatalog]
export const permissionActions = ['View', 'Create', 'Edit', 'Update', 'Approve'] as const
export const permissionKeys = ['view', 'create', 'edit', 'update', 'approve'] as const

export function defaultPermissionFor(role: string, entry: AccessCatalogEntry, action: PermissionAction): PermissionState {
  const elevated = role === 'CEO / Platform Owner' || role === 'Super Administrator'
  const roleGroups: Record<string, string[]> = {
    'Legal Team': ['Legal operations', 'Document & evidence', 'AI reasoning'],
    'Finance Team': ['Command center', 'Tax intelligence', 'Entity management'],
    'Advocate Workspace': ['Legal operations', 'Document & evidence'],
  }
  const inScope = role === 'Administrator' || (roleGroups[role] ?? []).includes(entry.group)

  if (entry.type === 'Menu') {
    if (action !== 'View') return 'Inherit'
    return elevated || role === 'Administrator' || inScope ? 'Allow' : 'Deny'
  }
  if (elevated) return 'Allow'
  if (action === 'View') return inScope ? 'Conditional' : 'Deny'
  if (action === 'Approve') {
    const approvalInScope = (role === 'Finance Team' && entry.name === 'Financial records') || (role === 'Legal Team' && entry.name === 'Legal matters')
    return approvalInScope ? 'Conditional' : 'Deny'
  }
  return inScope ? 'Conditional' : 'Deny'
}
