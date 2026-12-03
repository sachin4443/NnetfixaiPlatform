import { neon } from '@neondatabase/serverless'

const sql = neon(process.env.DATABASE_URL!)

export async function query<T = Record<string, unknown>>(strings: TemplateStringsArray, ...values: unknown[]) {
  return sql(strings, ...values) as Promise<T[]>
}

export { sql }
