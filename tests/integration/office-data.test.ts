import { execSync } from 'node:child_process'
import { eq, inArray, sql } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { actor, contact, deliver, nextAwb, orderOf, packAndShip, place, sent, variant } from './office-orders'
import { guestRef } from '@/lib/admin-customers'
import { eraseByStaff } from '@/server/admin/customer-changes'
import { bookReturn, saveRefundAccount } from '@/server/admin/return-changes'
import { markReceived, refundReturn } from '@/server/admin/returns'
import { clearSampleData, sampleData } from '@/server/admin/sample-data'
import { db } from '@/server/db/client'
import { creditNotes, documentCounters, orderLines, orders, outbox, products, returnLines, returns, reviews, sessions, staffActions, users } from '@/server/db/schema'
import { signInAs } from '@/server/session'
import { closeUnusedAccounts, countUnusedAccounts } from '@/server/unused-accounts'
import { asBrowser, newBrowser } from './setup'

/* Clearing the sample orders and customers, and closing accounts not used for years. */

let oxford: number
beforeAll(async () => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
  oxford = (await variant('the-oxford-shirt', 'White', 'M')).id
})

describe('the sample data', () => {
  it('is cleared by an owner, with nothing else touched', async () => {
    const real = await place([{ id: oxford }], { method: 'card' })
    expect(await sampleData()).toBe('4 orders and 2 customers')
    expect(await clearSampleData(await actor('manager'))).toMatchObject({ ok: false })
    expect((await db.select().from(products).where(eq(products.slug, 'the-oxford-shirt')))[0]).toMatchObject({ reviewCount: 1 })

    expect(await clearSampleData(await actor('owner'))).toMatchObject({ ok: true, message: 'Sample orders and customers cleared.' })
    expect(await sampleData()).toBeNull()
    expect((await db.select({ number: orders.number }).from(orders)).map((o) => o.number)).toEqual([real.number])
    for (const table of [users, returns, reviews, creditNotes]) expect(await db.select().from(table)).toHaveLength(0)
    expect((await db.select().from(products).where(eq(products.slug, 'the-oxford-shirt')))[0]).toMatchObject({ reviewCount: 0, rating: null })
    // The numbers only the samples had used are free again.
    expect(await db.select().from(documentCounters)).toHaveLength(0)
    expect((await db.select().from(staffActions)).map((a) => a.action)).toEqual(['customer.samples_cleared'])
    expect(await clearSampleData(await actor('owner'))).toMatchObject({ ok: false, message: 'The sample orders and customers have already been cleared.' })
  })
})

describe('accounts not used for years', () => {
  /** An account made, and last used, this many years ago. */
  async function account(years: number, emailVerifiedAt: Date | null = new Date()) {
    const who = contact()
    const [user] = await db.insert(users).values({ name: 'Meera Iyer', email: who.email, emailVerifiedAt, mobile: who.mobile, createdAt: sql`now() - make_interval(years => ${years}::int, days => 1)` }).returning()
    return { id: user!.id, ...who }
  }
  const exists = async (id: string) => (await db.select().from(users).where(eq(users.id, id))).length === 1
  /** As the email service marks a message it has sent. */
  const markSent = (recipient: string, hoursAgo: number) => db.update(outbox).set({ sentAt: sql`now() - make_interval(hours => ${hoursAgo}::int)` }).where(eq(outbox.recipient, recipient))

  it('are told once, and closed 48 hours after the message was sent', async () => {
    const old = await account(3)
    const recent = await account(2)
    expect(await countUnusedAccounts()).toEqual({ accounts: 1, years: 3 })
    expect(await closeUnusedAccounts()).toEqual({ noticed: 1, closed: 0 })
    const [notice] = await sent(old.email, 'account-closing')
    expect(notice!.body).toContain('You have not used your Stitchford account for 3 years.')
    expect(await sent(recent.email, 'account-closing')).toHaveLength(0)
    // Queued is not sent: nothing is closed while no email service is connected.
    await db.update(users).set({ closingNoticeAt: sql`now() - interval '30 days'` }).where(eq(users.id, old.id))
    expect(await closeUnusedAccounts()).toEqual({ noticed: 0, closed: 0 })
    await markSent(old.email, 47)
    expect((await closeUnusedAccounts()).closed).toBe(0)
    await markSent(old.email, 49)
    expect(await closeUnusedAccounts()).toEqual({ noticed: 0, closed: 1 })
    expect(await exists(old.id)).toBe(false)
    expect(await exists(recent.id)).toBe(true)
    expect(await sent(old.email, 'account-closed')).toHaveLength(1)
  })

  it('are told by SMS as well when the email address was never confirmed, and only that message counts', async () => {
    const typed = await account(3, null)
    expect((await closeUnusedAccounts()).noticed).toBe(1)
    expect(await sent(typed.email, 'account-closing')).toHaveLength(1)
    expect(await sent(typed.mobile, 'account-closing')).toHaveLength(1)
    await db.update(users).set({ closingNoticeAt: sql`now() - interval '30 days'` }).where(eq(users.id, typed.id))
    await markSent(typed.email, 100)
    expect((await closeUnusedAccounts()).closed).toBe(0)
    await markSent(typed.mobile, 100)
    expect((await closeUnusedAccounts()).closed).toBe(1)
    expect(await exists(typed.id)).toBe(false)
  })

  it('count an order or a visit while signed in as use', async () => {
    const ordered = await account(5)
    const visited = await account(5)
    expect((await countUnusedAccounts()).accounts).toBe(2)
    const order = await place([{ id: oxford }], { method: 'cod' })
    await db.update(orders).set({ userId: ordered.id }).where(eq(orders.id, order.id))
    await db.insert(sessions).values({ id: 'a-visit', userId: visited.id, expiresAt: sql`now() + interval '1 day'` })
    expect((await countUnusedAccounts()).accounts).toBe(0)
  })

  it('count an order placed without signing in with what the account signs in with', async () => {
    const byMobile = await account(5)
    const byEmail = await account(5)
    const typed = await account(5, null)
    const guestOrder = async (extra: Partial<typeof orders.$inferInsert>) => {
      const placed = await place([{ id: oxford }], { method: 'cod' })
      await db.update(orders).set(extra).where(eq(orders.id, placed.id))
      await packAndShip(placed.number, nextAwb())
      await deliver(placed.number)
      return placed
    }
    const orderIsKept = async (id: string) => expect((await db.select().from(orders).where(eq(orders.id, id)))[0]!.customerErasedAt).toBeNull()
    const mobileOrder = await guestOrder({ mobile: byMobile.mobile })
    // An address never confirmed may be someone else's: an order with it is no use of the account.
    await guestOrder({ email: typed.email })
    expect((await countUnusedAccounts()).accounts).toBe(2)
    expect(await closeUnusedAccounts()).toEqual({ noticed: 2, closed: 0 })
    expect(await sent(byMobile.email, 'account-closing')).toHaveLength(0)

    // Ordered after the notice: the account stays, and so does the order.
    await markSent(byEmail.email, 49)
    const emailOrder = await guestOrder({ email: byEmail.email.toUpperCase() })
    expect((await closeUnusedAccounts()).closed).toBe(0)
    expect((await db.select().from(users).where(eq(users.id, byEmail.id)))[0]!.closingNoticeAt).toBeNull()
    for (const order of [mobileOrder, emailOrder]) await orderIsKept(order.id)
    await db.delete(users).where(inArray(users.id, [byMobile.id, byEmail.id, typed.id]))
  })

  it('are told again when the message has been deleted with the other old ones', async () => {
    const old = await account(5)
    expect(await closeUnusedAccounts()).toEqual({ noticed: 1, closed: 0 })
    // Never sent, as no email service was connected: two years later the message goes (src/server/old-data.ts).
    await db.delete(outbox).where(eq(outbox.recipient, old.email))
    const noticedAgo = (time: string) => db.update(users).set({ closingNoticeAt: sql`now() - ${time}::interval` }).where(eq(users.id, old.id))
    await noticedAgo('23 months')
    expect(await closeUnusedAccounts()).toEqual({ noticed: 0, closed: 0 })
    await noticedAgo('25 months')
    expect(await closeUnusedAccounts()).toEqual({ noticed: 1, closed: 0 })
    expect(await sent(old.email, 'account-closing')).toHaveLength(1)
    await markSent(old.email, 49)
    expect((await closeUnusedAccounts()).closed).toBe(1)
  })

  it('are kept when used again, or while an order is open', async () => {
    const back = await account(4)
    const waiting = await account(4)
    const order = await place([{ id: oxford }], { method: 'card' })
    await db.update(orders).set({ userId: waiting.id, createdAt: sql`now() - interval '4 years'` }).where(eq(orders.id, order.id))
    expect((await closeUnusedAccounts()).noticed).toBe(2)
    await markSent(back.email, 72)
    await markSent(waiting.email, 72)
    await asBrowser(newBrowser(), () => signInAs(back.id))
    expect(await closeUnusedAccounts()).toEqual({ noticed: 0, closed: 0 })
    expect((await db.select().from(users).where(eq(users.id, back.id)))[0]!.closingNoticeAt).toBeNull()

    await packAndShip(order.number, nextAwb())
    await deliver(order.number)
    expect((await closeUnusedAccounts()).closed).toBe(1)
    expect(await exists(waiting.id)).toBe(false)
    expect((await db.select().from(orders).where(inArray(orders.id, [order.id])))[0]).toMatchObject({ userId: null, number: order.number })
    expect(await db.select().from(sessions).where(eq(sessions.userId, waiting.id))).toHaveLength(0)
  })
})

describe('what is written about the order of an erased customer', () => {
  it('goes 48 hours after nothing about it is open, and nothing else does', async () => {
    const owner = await actor('owner')
    const order = await place([{ id: oxford }])
    await packAndShip(order.number, nextAwb())
    await deliver(order.number)
    expect(await eraseByStaff(owner, { customer: guestRef(order.mobile) })).toMatchObject({ ok: true })
    // Somebody else gives the same email address for an order of their own.
    const other = await place([{ id: oxford }])
    await db.update(outbox).set({ recipient: order.email }).where(eq(outbox.recipient, other.email))
    const written = async () => {
      const rows = await db.select().from(outbox).where(inArray(outbox.recipient, [order.email, order.mobile]))
      expect(rows.filter((m) => m.body.includes(other.number)).length).toBeGreaterThan(0)
      return [...new Set(rows.filter((m) => !m.body.includes(other.number)).map((m) => m.template))].sort()
    }
    expect(await written()).toEqual(['account-closed'])

    // Still within its return window, the order comes back.
    const [line] = await db.select().from(orderLines).where(eq(orderLines.orderId, order.id))
    const booked = await bookReturn(owner, { number: order.number, lines: [{ orderLineId: line!.id, quantity: 1, reason: 'Too big', outcome: 'refund' }], sentBy: 'customer' })
    if (!booked.ok) throw new Error(booked.message)
    const number = booked.returnNumber!
    const retOf = async () => (await db.select().from(returns).where(eq(returns.number, number)))[0]!
    expect(await saveRefundAccount(owner, { number, method: 'upi', upiId: 'meera@okicici' })).toMatchObject({ ok: true })
    const twoDaysPass = async () => {
      await db.update(outbox).set({ createdAt: sql`${outbox.createdAt} - interval '49 hours'` }).where(inArray(outbox.recipient, [order.email, order.mobile]))
      await db.update(returns).set({ updatedAt: sql`${returns.updatedAt} - interval '49 hours'` }).where(eq(returns.number, number))
      await closeUnusedAccounts()
    }
    await twoDaysPass()
    expect(await written()).toEqual(['account-closed', 'return-scheduled'])

    const ret = await retOf()
    const [sentBack] = await db.select().from(returnLines).where(eq(returnLines.returnId, ret.id))
    expect(await markReceived(owner, { number, lines: [{ id: sentBack!.id, restock: true }] })).toMatchObject({ ok: true })
    expect(await refundReturn(owner, { number, amount: String(sentBack!.paid / 100), method: 'original' })).toMatchObject({ ok: true })
    await closeUnusedAccounts()
    expect(await written()).toEqual(['account-closed', 'return-received', 'return-refunded', 'return-scheduled'])
    const { refundAccount, updatedAt } = await retOf()
    expect(refundAccount).toMatchObject({ upiId: 'meera@okicici' })

    await twoDaysPass()
    expect(await written()).toEqual(['account-closed'])
    // The order, its return and refund stay, as the law asks, and the return is as old as it was.
    expect(await retOf()).toMatchObject({ status: 'refunded', refundAccount: null, updatedAt: new Date(updatedAt.getTime() - 49 * 3_600_000) })
    expect(await orderOf(order.number)).toMatchObject({ email: order.email, mobile: order.mobile })
  })
})
