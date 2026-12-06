import { GST_MENUS } from '@/lib/gst-intelligence/constants'
import { ENTITIES, type EntitySpec } from '@/lib/gst-intelligence/registry'

/**
 * Resolves every one of the 15 menus and their submenus to a concrete surface.
 *
 * A submenu either owns database entities — in which case the generic record
 * grid renders straight from the field dictionary — or it is an analytical
 * surface backed by one of the deterministic engines. Nothing in the sidebar is
 * decorative: each label resolves to real records or a real computation.
 */

export type SpecialView =
  | 'command' | 'engine' | 'historical' | 'jurisdiction' | 'research'
  | 'calculator' | 'returns' | 'notice' | 'appeal' | 'updates'
  | 'certification' | 'mcp' | 'audit' | 'config' | 'lawtext' | 'monitor'

export type MenuTarget =
  | { kind: 'entity'; entities: EntitySpec[] }
  /**
   * An analytical surface. `entities` carries any record type the same submenu
   * also owns, so a view can show the engine's computation and the stored rows
   * behind it on one screen rather than making the user choose.
   */
  | { kind: 'view'; view: SpecialView; panel: string; entities: EntitySpec[] }
  | { kind: 'empty' }

const SPECIAL: Record<string, SpecialView> = {
  // 02 — every submenu is a facet of the same live command computation.
  'GST Command Center|*': 'command',

  // 01 National Engine
  'National Engine|Engine overview': 'engine',
  'National Engine|Statutory families': 'engine',
  'National Engine|Authority hierarchy': 'engine',
  'National Engine|Source health': 'monitor',

  // 03 Legal Knowledge Library — official statute text and judgment upload.
  'Legal Knowledge Library|Official law text': 'lawtext',
  'Legal Knowledge Library|Case law': 'lawtext',

  // 04 Historical Taxation — the timeline engine plus the legacy registers.
  'Historical Taxation|Historical timeline': 'historical',
  'Historical Taxation|Transition provisions': 'historical',

  // 05 State GST Intelligence
  'State GST Intelligence|Coverage dashboard': 'jurisdiction',
  'State GST Intelligence|State comparison': 'jurisdiction',

  // 06 Legal Research & Remedies
  'Legal Research & Remedies|AI GST research': 'research',
  'Legal Research & Remedies|Remedy catalogue': 'research',
  'Legal Research & Remedies|Law as of date': 'research',

  // 07 GST Calculation Engine
  'GST Calculation Engine|Tax calculator': 'calculator',

  // 08 Returns & Reconciliation
  'Returns & Reconciliation|Return calendar': 'returns',
  'Returns & Reconciliation|Filing evidence': 'returns',
  'Returns & Reconciliation|GSTR-2B reconciliation': 'returns',
  'Returns & Reconciliation|ITC analysis': 'returns',
  'Returns & Reconciliation|Interest & late fee': 'calculator',

  // 09 Notice Intelligence
  'Notice Intelligence|Notice register': 'notice',
  'Notice Intelligence|Limitation analysis': 'notice',
  'Notice Intelligence|Exposure calculation': 'notice',
  'Notice Intelligence|Draft replies': 'notice',

  // 10 Litigation & Appeals
  'Litigation & Appeals|Pre-deposit calculator': 'appeal',
  'Litigation & Appeals|Forum hierarchy': 'appeal',

  // 11 Automatic Legal Updates
  'Automatic Legal Updates|Update queue': 'updates',
  'Automatic Legal Updates|Monitored sources': 'monitor',
  'Automatic Legal Updates|Change detection': 'updates',
  'Automatic Legal Updates|Publication states': 'updates',
  'Automatic Legal Updates|Impact analysis': 'updates',

  // 12 Auditor & Expert Panel
  'Auditor & Expert Panel|Review cases': 'certification',
  'Auditor & Expert Panel|Certification dashboard': 'certification',
  'Auditor & Expert Panel|Conflict declarations': 'certification',

  // 13 MCP Integrations — the catalogue is engine-owned, not a table.
  'MCP Integrations|MCP tool catalogue': 'mcp',
  'MCP Integrations|Tool contracts': 'mcp',
  'MCP Integrations|Internal AI Legal connectivity': 'mcp',
  'MCP Integrations|Guarded tools': 'mcp',

  // 14 Audit & Validation Reports
  'Audit & Validation Reports|100D analysis': 'audit',
  'Audit & Validation Reports|Multi-agent reasoning': 'audit',

  // 15 Engine Configuration
  'Engine Configuration|Rounding & precision policy': 'config',
}

export function menuById(id: string) {
  return GST_MENUS.find((menu) => menu.id === id) ?? GST_MENUS[0]!
}

export function menuByView(view: string) {
  return GST_MENUS.find((menu) => menu.view === view) ?? GST_MENUS[0]!
}

export function resolveTarget(menu: string, submenu: string): MenuTarget {
  const entities = ENTITIES.filter((entity) => entity.menu === menu && entity.submenu === submenu)

  const view = SPECIAL[`${menu}|*`] ?? SPECIAL[`${menu}|${submenu}`]
  if (view) return { kind: 'view', view, panel: submenu, entities }

  if (entities.length > 0) return { kind: 'entity', entities }

  // A submenu with no entity of its own still belongs to its menu, so fall back
  // to every entity the menu owns rather than showing a dead end.
  const menuEntities = ENTITIES.filter((entity) => entity.menu === menu)
  if (menuEntities.length > 0) return { kind: 'entity', entities: menuEntities }

  return { kind: 'empty' }
}

/** Entities grouped by the submenu that owns them, for the menu's record rail. */
export function entitiesBySubmenu(menu: string): { submenu: string; entities: EntitySpec[] }[] {
  const order = (GST_MENUS.find((item) => item.view === menu)?.submenus ?? []) as readonly string[]
  const grouped = new Map<string, EntitySpec[]>()
  for (const entity of ENTITIES.filter((item) => item.menu === menu)) {
    const list = grouped.get(entity.submenu) ?? []
    list.push(entity)
    grouped.set(entity.submenu, list)
  }
  return [
    ...order.filter((submenu) => grouped.has(submenu)).map((submenu) => ({ submenu, entities: grouped.get(submenu)! })),
    ...[...grouped.keys()].filter((submenu) => !order.includes(submenu)).map((submenu) => ({ submenu, entities: grouped.get(submenu)! })),
  ]
}
