import 'server-only'

import { and, asc, count, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { KEPT_YEARS } from '@/lib/retention'
import { db } from './db/client'
import { orders, outbox, sessions, users } from './db/schema'
import { customerPerson, eraseCustomer, forgetErasedOrders, guestOrdersOfAccounts, stillNeeded } from './customer-data'
import { CLOSING_NOTICE_HOURS } from './message-details'
import { sendClosingNotice } from './messages'
import { expireReviews } from './reviews'
import { getSettings } from './site'

/*
 * Accounts not used for the years set in Settings, Policies (/legal/privacy, Data retention): the
 * customer is told, and 48 hours after the notice was sent the account is closed and erased, by the
 * same steps as a customer's own request. Run by the scheduled job (/api/cron/expire-orders), with what
 * was written since about the orders of customers erased before (`forgetErasedOrders`).
 */

/** The most accounts one run writes to, and closes. */
const BATCH = 100

/** Made before then, and since then no sign-in, no visit while signed in and no order, placed signed in or not (./customer-data.ts says which of these are theirs). */
const unusedFor = (years: number) => {
  const since = sql`now() - make_interval(years => ${years}::int)`
  return sql`(${users.createdAt} < ${since} and coalesce(${users.lastSignedInAt} < ${since}, true)
    and not exists (select 1 from ${sessions} where ${sessions.userId} = ${users.id} and ${sessions.lastSeenAt} >= ${since})
    and not exists (select 1 from ${orders} where ${orders.userId} = ${users.id} and ${orders.createdAt} >= ${since})
    and ${users.id} not in (select a.user_id from ${guestOrdersOfAccounts(sql`o.created_at >= ${since}`)} a))`
}

const yearsKept = async () => (await getSettings()).policies.promises.inactiveAccountYears

/** How many accounts have not been used for the years kept, and are to be closed. */
export async function countUnusedAccounts(): Promise<{ accounts: number; years: number }> {
  const years = await yearsKept()
  const [row] = await db.select({ n: count() }).from(users).where(unusedFor(years))
  return { accounts: row?.n ?? 0, years }
}

/**
 * Closes the accounts whose notice was sent 48 hours ago or more and that are still unused, then
 * tells the next ones. Only a notice sent to the number or address the customer signs in with counts:
 * one not sent, or sent only to an address never confirmed, closes nothing. An account with an order,
 * return, refund or complaint still open waits until it is settled.
 */
export async function closeUnusedAccounts(): Promise<{ noticed: number; closed: number }> {
  const years = await yearsKept()
  // Used again since the notice, or told so long ago that the message is no longer kept (./old-data.ts): the next one starts afresh.
  await db
    .update(users)
    .set({ closingNoticeAt: null })
    .where(and(isNotNull(users.closingNoticeAt), sql`(not ${unusedFor(years)} or ${users.closingNoticeAt} < now() - make_interval(years => ${KEPT_YEARS.messages}::int))`))

  const told = sql`exists (
    select 1 from ${outbox}
    where ${outbox.template} = 'account-closing'
      and lower(${outbox.recipient}) in (case when ${users.emailVerifiedAt} is not null then lower(${users.email}) end, ${users.mobile})
      and ${outbox.createdAt} >= ${users.closingNoticeAt}
      and ${outbox.sentAt} <= now() - make_interval(hours => ${CLOSING_NOTICE_HOURS}::int)
  )`
  const due = await db.select({ id: users.id }).from(users).where(and(isNotNull(users.closingNoticeAt), unusedFor(years), told)).orderBy(asc(users.closingNoticeAt)).limit(BATCH)
  let closed = 0
  let redraw = false
  for (const { id } of due) {
    await db.transaction(async (tx) => {
      // Read again under a lock: the customer may have signed in a moment ago.
      const [still] = await tx.select({ id: users.id }).from(users).where(and(eq(users.id, id), isNotNull(users.closingNoticeAt), unusedFor(years))).for('update')
      const person = still && (await customerPerson(tx, { userId: id }))
      if (!person || (await stillNeeded(tx, person))) return
      if (await eraseCustomer(tx, person, 'A customer')) redraw = true
      closed++
    })
  }
  if (redraw) expireReviews()

  const next = await db.select({ id: users.id }).from(users).where(and(isNull(users.closingNoticeAt), unusedFor(years))).orderBy(asc(users.createdAt)).limit(BATCH)
  let noticed = 0
  for (const { id } of next) {
    await db.transaction(async (tx) => {
      const [user] = await tx
        .update(users)
        .set({ closingNoticeAt: sql`now()` })
        .where(and(eq(users.id, id), isNull(users.closingNoticeAt), unusedFor(years)))
        .returning({ email: users.email, emailVerifiedAt: users.emailVerifiedAt, mobile: users.mobile })
      if (!user) return
      await sendClosingNotice({ email: user.email, emailSignsIn: Boolean(user.emailVerifiedAt), mobile: user.mobile, years, hours: CLOSING_NOTICE_HOURS }, tx)
      noticed++
    })
  }
  await forgetErasedOrders()
  return { noticed, closed }
}
