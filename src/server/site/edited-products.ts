import { sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type * as schema from '../db/schema'
import { staffActions } from '../db/schema'

/**
 * The products somebody has made their own in the office, by id: every change to a product is in the
 * office's log with the product's id. A size renamed or deleted is one of its details, which name
 * each size it is measured in; a new price, new stock or a change of what is published leaves its
 * words as they were, so it does not count. For what follows the starting catalogue (./follow.ts)
 * and what Before you open still calls a starting product (src/server/admin/before-opening.ts).
 */
export async function editedProducts(db: Pick<PostgresJsDatabase<typeof schema>, 'selectDistinct'>): Promise<Set<number>> {
  const rows = await db
    .selectDistinct({ id: sql<string>`${staffActions.detail}->>'productId'` })
    .from(staffActions)
    .where(
      sql`${staffActions.entity} = 'product' and (${staffActions.action} in ('product.created', 'product.duplicated', 'product.updated', 'product.part_deleted') or ${staffActions.action} like 'product.image%' or (${staffActions.action} = 'variant.updated' and ${staffActions.detail} ? 'size'))`,
    )
  return new Set(rows.map((row) => Number(row.id)))
}
