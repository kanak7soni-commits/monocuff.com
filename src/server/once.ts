import 'server-only'

import { createHash } from 'node:crypto'
import { and, eq, like, ne } from 'drizzle-orm'
import { z } from 'zod'
import { FORM_KEY, isShown } from '@/lib/form-key'
import type { AdminFailure, AdminResult } from '@/lib/admin-result'
import { Refusal, transact } from './admin/tx'
import { db, type Tx } from './db/client'
import { sentForms } from './db/schema'

/*
 * A form is sent again when the connection was lost before the answer came back: the change has been made, and
 * nobody has been told. Every form of the office sends a key of its own, the same until it has been saved
 * (`useSendOnce`, src/ui/admin), and so does the customer's request for a return. The same form gets the first
 * answer again, kept with its key (`sent_forms`), and nothing is done twice; staff read "Already done." before it,
 * because what they send can also be the next real step, equal to the first (10 more received a week later). A
 * refusal keeps nothing: the form is corrected and sent again with its key.
 *
 *   sameAnswer     every action of the office (src/app/actions/admin), round the whole step. Without it, a step that
 *                  looks at what it changes would refuse the form over the change it has made itself ("Priya Nair
 *                  changed this order at 11:01 am"), and doing it once more as asked would raise a price twice.
 *   transactOnce   besides, for the steps that add something each time they run (a refund, stock received, an offer,
 *                  a complaint, a note, a photograph, a message to a customer): the key is kept in the step's own
 *                  transaction, so the form is saved once also when it arrives twice at the same moment.
 */

/** How long an answer is kept: longer than a form stays open. Cleared by the scheduled job (./old-data.ts). */
export const SENT_FORM_DAYS = 7

const keyOf = (form: unknown) => z.uuid().safeParse(form instanceof FormData ? form.get(FORM_KEY) : (form as Record<string, unknown> | null)?.[FORM_KEY]).data ?? null

/** What was entered, not kept as such. */
const markOf = (entered: unknown) =>
  createHash('sha256')
    .update(JSON.stringify(entered instanceof FormData ? [...entered].filter(([name]) => !isShown(name)) : entered, (name, value: unknown) => (isShown(name) ? undefined : value)) ?? '')
    .digest('hex')

/** The mark of a file among what was entered. */
export const fileMark = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

/** The mark of a form taken as it was sent (`sameAnswer`), apart from what a step has read in it (`transactOnce`). */
const AS_SENT = 'form '

/**
 * Runs a step for a form of the office, or gives the answer the same form was given before. Changed since, the
 * form is a new step (and see `versionIn`, src/app/actions/admin/site/shared.ts), so that nothing typed after a lost
 * connection has to be typed again; not so with `adds`, for a step that adds something under an address or a name
 * of its own: it would add a second one, or be refused over the first. `kept` is kept in place of a message that names
 * a customer, whose data may be erased before the answer is.
 */
export async function sameAnswer<T extends { ok: boolean }>(form: unknown, step: () => Promise<T>, { adds = false, kept: message }: { adds?: boolean; kept?: string } = {}): Promise<T | AdminFailure> {
  const key = keyOf(form)
  if (!key) return step()
  const content = AS_SENT + markOf(form)
  const kept = async () => {
    const [row] = await db.select().from(sentForms).where(eq(sentForms.id, key))
    return row?.answer && row.content.startsWith(AS_SENT) ? { answer: row.answer as AdminResult, same: row.content === content } : null
  }
  const before = await kept()
  if (before?.same) return again(before.answer) as unknown as T
  if (before && adds) return { ok: false, conflict: true, message: `${savedAsSent(before.answer)} To change it, open it from its list.` }
  const result = await step()
  if (result.ok && (await keep(key, content, message ? { ...result, message } : result))) return result
  // The same form was still being saved when this one arrived: that one has been done, and this one found it done.
  const meanwhile = await kept()
  if (meanwhile?.same) return again(meanwhile.answer) as unknown as T
  return before && 'conflict' in result && !('version' in before.answer) ? alreadySaved(before.answer) : result
}

/** Keeps the answer of a step that has been done, unless the same form has one. Should that fail, the form would only be refused when it is sent again. */
async function keep(key: string, content: string, answer: { ok: boolean }): Promise<boolean> {
  try {
    const rows = await db
      .insert(sentForms)
      .values({ id: key, content, answer })
      .onConflictDoUpdate({ target: sentForms.id, set: { content, answer }, setWhere: and(like(sentForms.content, `${AS_SENT}%`), ne(sentForms.content, content)) })
      .returning({ id: sentForms.id })
    return rows.length > 0
  } catch (error) {
    console.error('[once] an answer could not be kept', error)
    return true
  }
}

/** The answer kept for a form that is being sent again: it did not arrive, or the form would have a new key. */
export async function lostAnswer(form: unknown): Promise<Record<string, unknown> | null> {
  const key = keyOf(form)
  const [row] = key ? await db.select({ answer: sentForms.answer }).from(sentForms).where(eq(sentForms.id, key)) : []
  return row?.answer ?? null
}

/** A refund that is still to be paid (`pending`) is not called done: its message says how it stands. */
const again = <T extends object>(answer: T): T =>
  'message' in answer && typeof answer.message === 'string' && !('pending' in answer && answer.pending) ? { ...answer, message: `Already done. ${answer.message}` } : answer
const savedAsSent = ({ message }: { message?: string }) => `The form had already been saved as it was first sent${message ? `: “${message}”` : '.'}`
const alreadySaved = (answer: { message?: string }): AdminFailure => ({ ok: false, conflict: true, message: `${savedAsSent(answer)} Open the latest version to see it.` })

/**
 * `transact` for a step that adds something. `form` is what was sent, with its key; without one (a script, a test) the step simply runs.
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
  if (!first || first.same) return first && again(first.answer)
  return alreadySaved(first.answer)
}

/** Changes the answer kept for a form, once more is known: a refund that the payment provider has since paid. */
export async function keepAnswer(tx: Tx, form: unknown, answer: AdminResult<object>): Promise<void> {
  const key = keyOf(form)
  if (key) await tx.update(sentForms).set({ answer }).where(eq(sentForms.id, key))
}
