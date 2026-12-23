import 'server-only'

import { createHash } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { FORM_KEY } from '@/lib/form-key'
import type { AdminFailure, AdminResult } from '@/lib/admin-result'
import { Refusal, transact } from './admin/tx'
import { db, type Tx } from './db/client'
import { sentForms } from './db/schema'

/*
 * Steps that add something each time they run (a refund, stock received, a complaint, a note, a message to
 * a customer), and must run once however often their form arrives. A form is sent again when the connection
 * was lost before the answer came back: the change has been made, and nobody has been told. Every form of the
 * office sends a key of its own, the same until it has been saved (`useSendOnce`, src/ui/admin), and so does the
 * customer's request for a return. The key is kept with the answer in the step's own transaction (`sent_forms`),
 * so the same form gets the first answer again, also when both arrive at the same moment, and nothing is done
 * twice. A refusal keeps nothing: the form is corrected and sent again with its key.
 *
 * Steps that look at what they change need none of this: an order is marked as packed once, and a form that
 * was opened before someone else's change is refused (./admin/changed-since.ts).
 */

/** How long an answer is kept: longer than a form stays open. Cleared by the scheduled job (./old-data.ts). */
export const SENT_FORM_DAYS = 7

const keyOf = (form: unknown) => z.uuid().safeParse((form as Record<string, unknown> | null)?.[FORM_KEY]).data ?? null

/** What was entered, not kept as such. What the page showed (`seen`) is left out: it moves without the person. */
const markOf = (entered: unknown) =>
  createHash('sha256')
    .update(JSON.stringify(entered, (name, value: unknown) => (name === 'seen' || name === FORM_KEY ? undefined : value)) ?? '')
    .digest('hex')

/**
 * `transact` for such a step. `form` is what was sent, with its key; without one (a script, a test) the step simply runs.
 * `entered` is what the person filled in: the same form with other contents was changed after it had been saved, so
 * it is refused, saying what was saved. `answer` turns the step's result into what the form is told, when that is not the same.
 */
export async function transactOnce<T extends { ok: boolean }>(
  form: unknown,
  entered: unknown,
  work: (tx: Tx) => Promise<T>,
  answer: (result: T) => AdminResult<object> = (result) => result as unknown as AdminResult<object>,
): Promise<T | AdminFailure> {
  const key = keyOf(form)
  if (!key) return transact(work)
  const content = markOf(entered)
  return transact(async (tx): Promise<T> => {
    // The same form still being saved holds its key: this waits for it, and finds the key taken.
    const [first] = await tx.insert(sentForms).values({ id: key, content }).onConflictDoNothing().returning({ id: sentForms.id })
    if (!first) return (await sentBefore(form, entered, tx)) as unknown as T
    const result = await work(tx)
    if (!result.ok) throw new Refusal(result as unknown as AdminFailure)
    await keepAnswer(tx, form, answer(result))
    return result
  })
}

/** What a form was told when it was saved before, and whether it holds the same now; null for one that has not been. */
export async function firstAnswer<Extra extends object>(form: unknown, entered: unknown, via: Tx | typeof db = db): Promise<{ answer: AdminResult<Extra>; same: boolean } | null> {
  const key = keyOf(form)
  const [sent] = key ? await via.select().from(sentForms).where(eq(sentForms.id, key)) : []
  return sent?.answer ? { answer: sent.answer as AdminResult<Extra>, same: sent.content === markOf(entered) } : null
}

/**
 * The answer to a form saved before; null for one that has not been. For a step that looks at what it changes
 * before its transaction: what it did the first time would be refused there as done already.
 */
export async function sentBefore<Extra extends object>(form: unknown, entered: unknown, via: Tx | typeof db = db): Promise<AdminResult<Extra> | null> {
  const first = await firstAnswer<Extra>(form, entered, via)
  if (!first || first.same) return first && first.answer
  return { ok: false, conflict: true, message: `The form had already been saved as it was first sent${first.answer.message ? `: “${first.answer.message}”` : '.'} Open the latest version to see it.` }
}

/** Changes the answer kept for a form, once more is known: a refund that the payment provider has since paid. */
export async function keepAnswer(tx: Tx, form: unknown, answer: AdminResult<object>): Promise<void> {
  const key = keyOf(form)
  if (key) await tx.update(sentForms).set({ answer }).where(eq(sentForms.id, key))
}
