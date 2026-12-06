import { hasRight, requireApiUser } from '@/lib/require-api-user'
import { SENSITIVE_SURFACE } from '@/lib/hr/api'
import { IMPORT_TYPES, type ImportContext, type ImportType } from './registry'

export type ImportUser = NonNullable<Awaited<ReturnType<typeof requireApiUser>>>

export function contextFor(user: ImportUser): ImportContext {
  return {
    owner: user.id,
    actor: user.email,
    sensitive: { canSensitiveView: hasRight(user, SENSITIVE_SURFACE, 'view'), canSensitiveEdit: hasRight(user, SENSITIVE_SURFACE, 'edit') },
    maxCompanies: user.organization?.maxCompanies ?? null,
  }
}

/** Import types this user may import (Import right on the type's surface). */
export function allowedTypes(user: ImportUser): ImportType[] {
  return IMPORT_TYPES.filter((t) => hasRight(user, t.surface, 'import'))
}

export function canImport(user: ImportUser, type: ImportType) {
  return hasRight(user, type.surface, 'import')
}

export function describe(type: ImportType) {
  return { key: type.key, label: type.label, description: type.description, surface: type.surface, columns: type.columns.map(({ key, label, required, help, type: kind, sensitive }) => ({ key, label, required: Boolean(required), help: help ?? null, type: kind ?? 'text', sensitive: Boolean(sensitive) })) }
}
