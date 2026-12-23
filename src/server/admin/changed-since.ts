import 'server-only'

import { and, desc, eq, inArray } from 'drizzle-orm'
import type { AdminFailure } from '@/lib/admin-result'
import { whenPhrase } from '@/lib/site/versions'
import type { Tx } from '../db/client'
import { staff, staffActions } from '../db/schema'

/**
 * The refusal for a form that was opened before the change it would undo: who made that change, and when,
 * from the history of the order or complaint it is about. `steps` are the ones it may have been, of which
 * the newest is named. The form shows it with a button that opens the latest version (FormDialog).
 */
export async function changedSince(tx: Tx, entity: 'order' | 'complaint', number: string, steps: readonly string[]): Promise<AdminFailure> {
  const [last] = await tx
    .select({ name: staff.name, at: staffActions.createdAt })
    .from(staffActions)
    .innerJoin(staff, eq(staff.id, staffActions.staffId))
    .where(and(eq(staffActions.entity, entity), eq(staffActions.entityId, number), inArray(staffActions.action, [...steps])))
    .orderBy(desc(staffActions.createdAt), desc(staffActions.id))
    .limit(1)
  const who = last ? `${last.name} changed this ${entity} ${whenPhrase(last.at)}` : `This ${entity} has been changed since you opened it`
  return { ok: false, conflict: true, message: `${who}. Open the latest version to see ${last ? 'their' : 'the'} changes.` }
}
