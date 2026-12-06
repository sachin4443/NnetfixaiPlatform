import { oncePerDatabase } from '@/lib/db/tenant-context'
import { asc, eq, isNull, sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { groupCompanyMaster } from '@/lib/db/schema'

// Idempotent runtime DDL for the group-company → child-company relationship.
// Live databases pick the columns up lazily, so no manual migration step is needed.
// The promise is cached per server instance; a failure resets it so the next call retries.
const ensuredFor = new Map<string, Promise<void>>()

const groupCompanyColumns = [
  'group_code text',
  'parent_company_name text',
  'registered_address text',
  'country text',
  'pin_code text',
  'contact_person text',
  'contact_number text',
  'email text',
  'website text',
  'group_structure_type text',
  'incorporation_details text',
  'remarks text',
]

// Group companies created before the group_code column existed receive GRP000001-style
// codes, ordered per owner so the first registered group gets the first code.
async function backfillGroupCodes() {
  const pending = await db
    .select({ id: groupCompanyMaster.id, ownerUserId: groupCompanyMaster.ownerUserId })
    .from(groupCompanyMaster)
    .where(isNull(groupCompanyMaster.groupCode))
    .orderBy(asc(groupCompanyMaster.ownerUserId), asc(groupCompanyMaster.createdAt), asc(groupCompanyMaster.companyId))
  if (!pending.length) return
  const existing = await db
    .select({ ownerUserId: groupCompanyMaster.ownerUserId, groupCode: groupCompanyMaster.groupCode })
    .from(groupCompanyMaster)
    .where(sql`${groupCompanyMaster.groupCode} ~ '^GRP[0-9]{6}$'`)
  const maxByOwner = new Map<string, number>()
  for (const row of existing) {
    const parsed = Number.parseInt((row.groupCode ?? '').slice(3), 10)
    if (Number.isFinite(parsed)) maxByOwner.set(row.ownerUserId, Math.max(maxByOwner.get(row.ownerUserId) ?? 0, parsed))
  }
  for (const row of pending) {
    const next = (maxByOwner.get(row.ownerUserId) ?? 0) + 1
    maxByOwner.set(row.ownerUserId, next)
    await db.update(groupCompanyMaster).set({ groupCode: `GRP${String(next).padStart(6, '0')}` }).where(eq(groupCompanyMaster.id, row.id))
  }
}

export function ensureGroupCompanyLink(): Promise<void> {
  return oncePerDatabase(ensuredFor, async () => {
    await db.execute(sql`ALTER TABLE organization_master_companies ADD COLUMN IF NOT EXISTS group_company_id uuid`)
    await db.execute(sql`ALTER TABLE organization_master_companies ADD COLUMN IF NOT EXISTS group_relationship text`)
    await db.execute(sql`ALTER TABLE organization_master_companies ADD COLUMN IF NOT EXISTS ownership_percentage real`)
    for (const column of groupCompanyColumns) {
      await db.execute(sql`ALTER TABLE group_company_master ADD COLUMN IF NOT EXISTS ${sql.raw(column)}`)
    }
    await db.execute(sql`CREATE INDEX IF NOT EXISTS organization_master_companies_group_idx ON organization_master_companies (owner_user_id, group_company_id)`)
    await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS group_company_master_owner_group_code_idx ON group_company_master (owner_user_id, group_code)`)
    await backfillGroupCodes()
    // The group master is the source of truth for a company's group code.
    await db.execute(sql`UPDATE organization_master_companies c SET group_code = g.group_code FROM group_company_master g WHERE c.group_company_id = g.id AND g.group_code IS NOT NULL AND (c.group_code IS DISTINCT FROM g.group_code)`)
    // Clear dangling links before the FK exists so the constraint can be added safely.
    await db.execute(sql`UPDATE organization_master_companies c SET group_company_id = NULL WHERE c.group_company_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM group_company_master g WHERE g.id = c.group_company_id)`)
    await db.execute(sql`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'organization_master_companies_group_fk') THEN
        ALTER TABLE organization_master_companies
          ADD CONSTRAINT organization_master_companies_group_fk
          FOREIGN KEY (group_company_id) REFERENCES group_company_master(id) ON DELETE SET NULL;
      END IF;
    END $$`)
  })
}
