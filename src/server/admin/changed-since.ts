import 'server-only'

import { and, desc, eq, inArray } from 'drizzle-orm'
import type { AdminFailure } from '@/lib/admin-result'
import { whenPhrase } from '@/lib/site/versions'
import type { Tx } from '../db/client'
import { staff, staffActions } from '../db/schema'

/** What the refusal calls it, before and after "changed". */
const CALLED = {
  order: ['this order', 'This order has been changed since you opened it'],
  return: ['this return', 'This return has been changed since you opened it'],
  complaint: ['this complaint', 'This complaint has been changed since you opened it'],
  staff: ['these details', 'These details have been changed since you opened them'],
} as const

/**
 * The refusal for a form that was opened before the change it would undo: who made that change, and when,
 * from the history of what it is about (`ref`: an order's, return's or complaint's number, a staff member's id).
 * `steps` are the ones it may have been, of which the newest is named. The form shows it with a button
 * that opens the latest version (FormDialog).
 */
export async function changedSince(tx: Tx, entity: keyof typeof CALLED, ref: string, steps: readonly string[]): Promise<AdminFailure> {
  const [last] = await tx
    .select({ name: staff.name, at: staffActions.createdAt })
    .from(staffActions)
    .innerJoin(staff, eq(staff.id, staffActions.staffId))
    .where(and(eq(staffActions.entity, entity), eq(staffActions.entityId, ref), inArray(staffActions.action, [...steps])))
    .orderBy(desc(staffActions.createdAt), desc(staffActions.id))
    .limit(1)
  const [it, unknown] = CALLED[entity]
  const who = last ? `${last.name} changed ${it} ${whenPhrase(last.at)}` : unknown
  return { ok: false, conflict: true, message: `${who}. Open the latest version to see ${last ? 'their' : 'the'} changes.` }
}
