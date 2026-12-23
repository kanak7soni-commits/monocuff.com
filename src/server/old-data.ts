import 'server-only'

import { and, eq, inArray, isNull, lt, lte, ne, not, notExists, sql, type SQL } from 'drizzle-orm'
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core'
import { KEPT_DAYS, KEPT_YEARS } from '@/lib/retention'
import { ACCESS_ACTIONS } from './admin/audit'
import { db } from './db/client'
import { carts, complaints, notifyRequests, otpChallenges, outbox, refunds, returnLines, returns, sentForms, sessions, staffActions, type AddressSnapshot } from './db/schema'
import { SENT_FORM_DAYS } from './once'
import { returnOpen } from './returns'

/*
 * Personal data that is no longer needed, deleted when the privacy policy says (/legal/privacy, Data
 * retention; the periods are in src/lib/retention.ts). Run by the scheduled job
 * (/api/cron/expire-orders), each kind by itself. Orders, invoices, payments and refunds are not touched
 * here, nor the record that an address has unsubscribed. Accounts not used for years are closed by
 * ./unused-accounts.ts.
 */

/** The most rows one statement takes. */
const BATCH = 500
/** How long one kind may take in a run, so that years of old data never keep the job from its other work: what is left goes with the next. */
const BUDGET_MS = 5_000

const yearsAgo = (years: number) => sql`now() - make_interval(years => ${years}::int)`
const daysAgo = (days: number) => sql`now() - make_interval(days => ${days}::int)`

/** Takes the next `size` rows until fewer are left or the time is up. Returns how many went. */
async function inBatches(size: number, next: () => Promise<readonly unknown[]>): Promise<number> {
  const until = Date.now() + BUDGET_MS
  let total = 0
  for (;;) {
    const { length } = await next()
    total += length
    if (length < size || Date.now() >= until) return total
  }
}

/** Deletes a table's old rows. Each is asked again as it goes: it may have changed since it was found. */
const deleteOld = (table: PgTable & { id: PgColumn }, old: SQL | undefined) =>
  inBatches(BATCH, () =>
    db
      .delete(table)
      .where(and(old, inArray(table.id, db.select({ id: table.id }).from(table).where(old).limit(BATCH))))
      .returning({ id: table.id }),
  )

export const deleteOldSignInCodes = () => deleteOld(otpChallenges, lt(otpChallenges.expiresAt, daysAgo(KEPT_DAYS.signInCodes)))

/**
 * Customers' sessions that have ended, with the guest's bag and wishlist: no browser can open them any
 * more. An order placed in one stays (its `session_id` becomes null), and so does an account's bag. An
 * account is known to be unused by its last visit (./unused-accounts.ts), so it keeps the day of it.
 */
export const deleteEndedSessions = () =>
  inBatches(BATCH, () =>
    db.transaction(async (tx) => {
      const ended = await tx.select({ id: sessions.id }).from(sessions).where(lte(sessions.expiresAt, sql`now()`)).limit(BATCH)
      if (!ended.length) return ended
      const ids = ended.map((s) => s.id)
      await tx.execute(sql`
        update users u set last_signed_in_at = v.at
        from (select user_id, max(last_seen_at) as at from sessions where ${inArray(sql`id`, ids)} group by user_id) v
        where u.id = v.user_id and coalesce(u.last_signed_in_at < v.at, true)`)
      await tx.delete(carts).where(and(inArray(carts.sessionId, ids), isNull(carts.userId)))
      return tx.delete(sessions).where(inArray(sessions.id, ids)).returning({ id: sessions.id })
    }),
  )

/** Every message written. One still waiting to be sent has a next try, and stays until it has gone or been given up. */
export const deleteOldMessages = () => deleteOld(outbox, and(lt(outbox.createdAt, yearsAgo(KEPT_YEARS.messages)), isNull(outbox.nextAttemptAt)))

/** Complaints, with their notes; one not answered yet stays. */
export const deleteOldComplaints = () => deleteOld(complaints, lt(complaints.answeredAt, yearsAgo(KEPT_YEARS.complaints)))

/** Staff's sign-ins and downloads in History, where every change stays. */
export const deleteOldAccessEntries = () => deleteOld(staffActions, and(inArray(staffActions.action, [...ACCESS_ACTIONS]), lt(staffActions.createdAt, yearsAgo(KEPT_YEARS.accessLog))))

/** Notify me requests that have been answered; the others wait. */
export const deleteAnsweredRequests = () => deleteOld(notifyRequests, lt(notifyRequests.notifiedAt, daysAgo(KEPT_DAYS.notifyRequests)))

/** The answers kept for the office's forms, in case one is sent again (./once.ts). */
export const deleteOldSentForms = () => deleteOld(sentForms, lt(sentForms.createdAt, daysAgo(SENT_FORM_DAYS)))

/** What is left of a pickup address: the column always holds one. */
const NO_ADDRESS: AddressSnapshot = { fullName: '', mobile: '', pin: '', line1: '', line2: '', landmark: null, city: '', stateCode: '', stateName: '' }

/**
 * Leaves in a return only what belongs to its order: what came back and why, the amounts and dates. Where
 * it was collected, what the customer and staff wrote, the account for its refund and the tracking
 * numbers go. Completed is when nothing about it is open and its refund has been paid; a return is not
 * changed after that, so `updated_at` says when, and stays as it is.
 */
export const clearOldReturns = () => {
  const unpaid = db.select({ id: refunds.id }).from(refunds).where(and(eq(refunds.returnId, returns.id), eq(refunds.status, 'pending')))
  const old = and(not(returnOpen), notExists(unpaid), lt(returns.updatedAt, yearsAgo(KEPT_YEARS.returns)), ne(returns.pickupAddress, NO_ADDRESS))
  return inBatches(BATCH, () =>
    db.transaction(async (tx) => {
      const cleared = await tx
        .update(returns)
        .set({ pickupAddress: NO_ADDRESS, awb: null, exchangeAwb: null, sentBackAwb: null, lateReason: null, refundAccount: null, updatedAt: sql`${returns.updatedAt}` })
        .where(and(old, inArray(returns.id, tx.select({ id: returns.id }).from(returns).where(old).limit(BATCH))))
        .returning({ id: returns.id })
      if (cleared.length) await tx.update(returnLines).set({ comment: null, refusal: null }).where(inArray(returnLines.returnId, cleared.map((r) => r.id)))
      return cleared
    }),
  )
}
