import { NextResponse } from 'next/server'
import { hasRight, isInitialAdmin, requireApiUser } from '@/lib/require-api-user'

/**
 * Signed-in user of an organisation for its own settings pages. `manage` is
 * true for the Organisation Administrator, Root support, and users given
 * "Manage settings" on Settings / Integrations & data sources in User Rights.
 */
export async function requireOrgUser(request: Request) {
  const user = await requireApiUser(request)
  if (!user) return null
  const manage = isInitialAdmin(user) || hasRight(user, 'Settings', 'manage_settings') || hasRight(user, 'Integrations & data sources', 'manage_settings')
  return { ...user, manage }
}

export function denied(message = 'Only the Organisation Administrator (or a user with Manage settings) can change this.') {
  return NextResponse.json({ error: message }, { status: 403 })
}
