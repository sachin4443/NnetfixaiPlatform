import { PROPERTY_MENUS } from '@/lib/property-intelligence/constants'
import { ENTITIES, type EntitySpec } from '@/lib/property-intelligence/registry'

/**
 * Resolves every one of the 22 menus and their submenus to a concrete surface.
 *
 * A submenu either owns database entities — in which case the generic record
 * grid renders straight from the field dictionary — or it is an analytical
 * surface with a purpose-built view. Nothing in the sidebar is decorative: each
 * label resolves to real records or a real computation.
 */

export type SpecialView =
  | 'dashboard' | 'company' | 'wizard' | 'reconciliation' | 'landbank'
  | 'documents' | 'semantic' | 'verification' | 'compliance' | 'title'
  | 'risk' | 'gis' | 'timeline' | 'assistant' | 'reports' | 'config'

export type MenuTarget =
  | { kind: 'entity'; entities: EntitySpec[] }
  | { kind: 'view'; view: SpecialView; panel: string }
  | { kind: 'empty' }

const SPECIAL: Record<string, SpecialView> = {
  'Property Dashboard|*': 'dashboard',
  'Company Selection & Property Master|Company selection': 'company',
  'Company Selection & Property Master|Property creation wizard': 'wizard',
  'Land Bank & Parcel Management|Extent reconciliation': 'reconciliation',
  'Land Bank & Parcel Management|Land bank analytics': 'landbank',
  'Document Intelligence & RAG|Document vault': 'documents',
  'Document Intelligence & RAG|Upload & classification': 'documents',
  'Document Intelligence & RAG|Semantic search': 'semantic',
  'Government Land Records|Verification checklist': 'verification',
  'DTCP / CMDA / Panchayat Regulations|Compliance evaluation': 'compliance',
  'Ownership Chain & Title Search|Title search': 'title',
  'Ownership Chain & Title Search|Chain continuity': 'title',
  'Ownership Chain & Title Search|Link document gaps': 'title',
  'Ownership Chain & Title Search|Extent reconciliation': 'reconciliation',
  'Ownership Chain & Title Search|Ownership graph': 'title',
  'Ownership Chain & Title Search|Contradiction matrix': 'title',
  'Legal Risk & Due Diligence|*': 'risk',
  'GIS & Survey Mapping|*': 'gis',
  'Historical Property Timeline|*': 'timeline',
  'AI Property Legal Assistant|*': 'assistant',
  'Reports, Audit & Professional Approval|Due diligence reports': 'reports',
  'Reports, Audit & Professional Approval|Report sections': 'reports',
  'Reports, Audit & Professional Approval|Approval workflow': 'reports',
  'Reports, Audit & Professional Approval|Exports': 'reports',
  'Property Engine Configuration|*': 'config',
}

export function menuById(id: string) {
  return PROPERTY_MENUS.find((menu) => menu.id === id) ?? PROPERTY_MENUS[0]
}

export function menuByView(view: string) {
  return PROPERTY_MENUS.find((menu) => menu.view === view) ?? PROPERTY_MENUS[0]
}

export function resolveTarget(menu: string, submenu: string): MenuTarget {
  const wildcard = SPECIAL[`${menu}|*`]
  const view = wildcard ?? SPECIAL[`${menu}|${submenu}`]
  if (view) return { kind: 'view', view, panel: submenu }

  const entities = ENTITIES.filter((entity) => entity.menu === menu && entity.submenu === submenu)
  if (entities.length > 0) return { kind: 'entity', entities }

  // A submenu with no entity of its own still belongs to its menu, so fall back
  // to every entity the menu owns rather than showing a dead end.
  const menuEntities = ENTITIES.filter((entity) => entity.menu === menu)
  if (menuEntities.length > 0) return { kind: 'entity', entities: menuEntities }

  return { kind: 'empty' }
}

/** Entities grouped by the submenu that owns them, for the menu's record rail. */
export function entitiesBySubmenu(menu: string): { submenu: string; entities: EntitySpec[] }[] {
  const order = (PROPERTY_MENUS.find((item) => item.view === menu)?.submenus ?? []) as readonly string[]
  const grouped = new Map<string, EntitySpec[]>()
  for (const entity of ENTITIES.filter((item) => item.menu === menu)) {
    const list = grouped.get(entity.submenu) ?? []
    list.push(entity)
    grouped.set(entity.submenu, list)
  }
  return [...order.filter((submenu) => grouped.has(submenu)).map((submenu) => ({ submenu, entities: grouped.get(submenu)! })),
    ...[...grouped.keys()].filter((submenu) => !order.includes(submenu)).map((submenu) => ({ submenu, entities: grouped.get(submenu)! }))]
}
