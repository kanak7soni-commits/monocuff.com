import { sql } from 'drizzle-orm'
import { db } from '@/server/db/client'

/** Every table of the shop emptied, as a database just created and migrated. */
export async function emptyDatabase() {
  const rows = (await db.execute(sql`select tablename from pg_tables where schemaname = 'public'`)) as unknown as { tablename: string }[]
  await db.execute(sql.raw(`TRUNCATE ${rows.map((r) => `"${r.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`))
}
