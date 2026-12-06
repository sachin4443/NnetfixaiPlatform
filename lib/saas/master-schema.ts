import { masterPool } from '@/lib/db/master'
import { applyMigrations } from '@/lib/saas/migrations'

const globalForSchema = globalThis as unknown as { masterSchemaReady?: Promise<void> }

/**
 * Applies new db/master-migrations once per server process, so an update that
 * adds master columns works right after deployment (setup-windows also applies them).
 */
export function ensureMasterSchema(): Promise<void> {
  globalForSchema.masterSchemaReady ??= applyMigrations(masterPool, 'master-migrations').then(() => undefined).catch((error) => {
    globalForSchema.masterSchemaReady = undefined
    throw error
  })
  return globalForSchema.masterSchemaReady
}
