import 'server-only'

import { and, desc, eq, sql, type SQL } from 'drizzle-orm'
import type { AdminFailure, AdminSuccess } from '@/lib/admin-result'
import { conflictMessage } from '@/lib/site/versions'
import type { Tx } from '../db/client'
import { staff, staffActions } from '../db/schema'

/** What saving a form on a product's screen returns: with `conflict`, it has been saved since the form was opened, and the form shows ConflictNotice (src/ui/admin/DraftBar), with who and when. */
export type ProductResult<Extra extends object = object> = AdminSuccess<Extra> | ProductFailure
export type ProductFailure = AdminFailure & { conflict?: true }

/**
 * The refusal for a form on a product's screen that was opened before the change it would undo: who
 * made that change, and when, from the office's log. `which` picks the log entries it may have been
 * (a price, the details, one photograph), of which the newest is named; `actor` is the person refused.
 */
export async function changedSince(tx: Tx, actor: { id: string }, productId: number, which: SQL): Promise<ProductFailure> {
  const [last] = await tx
    .select({ id: staff.id, name: staff.name, at: staffActions.createdAt })
    .from(staffActions)
    .innerJoin(staff, eq(staff.id, staffActions.staffId))
    .where(and(sql`${staffActions.detail}->>'productId' = ${String(productId)}`, which))
    .orderBy(desc(staffActions.createdAt), desc(staffActions.id))
    .limit(1)
  return { ok: false, conflict: true, message: conflictMessage(last?.name ?? null, last?.at ?? new Date(), new Date(), last?.id === actor.id) }
}
