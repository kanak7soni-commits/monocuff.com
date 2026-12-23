import { execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { asc, eq, isNull, sql } from 'drizzle-orm'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { prerender } from 'react-dom/static'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser } from './setup'
import { actor, contact, deliver, nextAwb, orderOf, packAndShip, place, setStock, variant, type Placed } from './office-orders'
import ReturnPage from '@/app/(admin)/admin/(office)/returns/[number]/page'
import { ReturnProgress } from '@/app/(shop)/account/ReturnProgress'
import { POST } from '@/app/api/cron/expire-orders/route'
import { istDateTimeValue } from '@/lib/admin-orders'
import { listAccountReturns } from '@/server/account'
import { recordAction } from '@/server/admin/audit'
import { signInStaff } from '@/server/admin/auth'
import { addComplaintNote, answerComplaint, getComplaint, recordComplaint } from '@/server/admin/complaints'
import { customerFile } from '@/server/admin/customer-file'
import { listHistory } from '@/server/admin/history'
import { exportReturns } from '@/server/admin/order-export'
import { bookReturn, sendBackRefused } from '@/server/admin/return-changes'
import { listReturns, markReceived, refundReturn } from '@/server/admin/returns'
import { addToBag } from '@/server/cart'
import { db } from '@/server/db/client'
import { cartLines, carts, complaintNotes, creditNotes, notifyRequests, orderLines, otpChallenges, outbox, products, rateLimitHits, refunds, returnLines, returns, sentForms, sessions, staffActions, users, wishlistItems } from '@/server/db/schema'
import { signInAs } from '@/server/session'
import { countUnusedAccounts } from '@/server/unused-accounts'
import { addToWishlist } from '@/server/wishlist'

/*
 * What the scheduled job deletes when the time the privacy policy keeps it for is over
 * (src/server/old-data.ts). Each kind is tried an hour before its time and an hour after it.
 */

// The office's pages are drawn without a browser, so nothing is mounted for a link or a button to move.
vi.mock('next/navigation', async (original) => ({ ...(await original<object>()), useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, prefetch: () => {} }) }))

const SECRET = vi.hoisted(() => (process.env.CRON_SECRET = 'old-data-cron-secret-old-data-cron-secret'))

/** Runs the scheduled job, and gives what it says it deleted. */
async function job() {
  const res = await POST(new Request('http://localhost/api/cron/expire-orders', { method: 'POST', headers: { authorization: `Bearer ${SECRET}` } }))
  const answer = await res.json()
  expect(answer).toMatchObject({ ok: true })
  return answer.oldData
}
const NOTHING = { signInCodes: 0, sessions: 0, messages: 0, complaints: 0, returns: 0, accessEntries: 0, notifyRequests: 0, sentForms: 0 }

/** This long ago, and an hour more or an hour less. */
const over = (time: string) => sql`now() - ${time}::interval - interval '1 hour'`
const within = (time: string) => sql`now() - ${time}::interval + interval '1 hour'`

/** The words of a page. */
const wordsIn = (html: string) => html.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/g, ' ').replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

let oxford: number
let linen: number
beforeAll(async () => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
  oxford = (await variant('the-oxford-shirt', 'White', 'M')).id
  linen = (await variant('the-linen-shirt', 'White', 'M')).id
})
beforeEach(async () => {
  await db.delete(rateLimitHits)
})

describe('a session that has ended', () => {
  it('goes with the guest’s bag and wishlist, and leaves the order placed in it', async () => {
    const [ended, open] = [await place([{ id: oxford }], { method: 'cod' }), await place([{ id: oxford }], { method: 'cod' })]
    const [product] = await db.select({ id: products.id }).from(products).where(eq(products.slug, 'the-oxford-shirt'))
    for (const { browser } of [ended, open]) await asBrowser(browser, async () => [await addToBag(oxford, 1), await addToWishlist(product!.id)])
    const before = await orderOf(ended.number)
    const [old, current] = [before.sessionId!, (await orderOf(open.number)).sessionId!]
    const [bag] = await db.select().from(carts).where(eq(carts.sessionId, old))
    await db.update(sessions).set({ expiresAt: sql`now() - interval '1 minute'` }).where(eq(sessions.id, old))
    await db.update(sessions).set({ expiresAt: sql`now() + interval '1 hour'` }).where(eq(sessions.id, current))

    const deleted = await job()
    const left = async (id: string) => [await db.select().from(sessions).where(eq(sessions.id, id)), await db.select().from(carts).where(eq(carts.sessionId, id)), await db.select().from(wishlistItems).where(eq(wishlistItems.sessionId, id))].map((rows) => rows.length)
    expect(await left(old)).toEqual([0, 0, 0])
    expect(await db.select().from(carts).where(eq(carts.id, bag!.id))).toHaveLength(0)
    expect(await db.select().from(cartLines).where(eq(cartLines.cartId, bag!.id))).toHaveLength(0)
    expect(await left(current)).toEqual([1, 1, 1])
    expect(await orderOf(ended.number)).toEqual({ ...before, sessionId: null })
    expect(deleted).toEqual({ ...NOTHING, sessions: 1 })
    expect(await job()).toEqual(NOTHING)
  })

  it('leaves an account its bag, and the account is not taken for unused before its time', async () => {
    const signedIn = async (lastSignedInAt: Date | null) => {
      const who = contact()
      const [user] = await db.insert(users).values({ email: who.email, emailVerifiedAt: new Date(), mobile: who.mobile, createdAt: sql`now() - interval '5 years'` }).returning()
      await asBrowser(newBrowser(), async () => [await signInAs(user!.id), await addToBag(oxford, 1)])
      await db.update(users).set({ lastSignedInAt }).where(eq(users.id, user!.id))
      const [visit] = await db.update(sessions).set({ lastSeenAt: sql`now() - interval '1 year'`, expiresAt: sql`now() - interval '9 months'` }).where(eq(sessions.userId, user!.id)).returning()
      return { id: user!.id, visitedAt: visit!.lastSeenAt }
    }
    // An account that signed in before the day of it was kept, and one that has signed in again since.
    const yesterday = new Date(Date.now() - 86_400_000)
    const [once, again] = [await signedIn(null), await signedIn(yesterday)]
    expect((await countUnusedAccounts()).accounts).toBe(0)
    const deleted = await job()
    expect(await db.select().from(sessions).where(eq(sessions.userId, once.id))).toHaveLength(0)
    expect(await db.select().from(carts).where(eq(carts.userId, once.id))).toHaveLength(1)
    expect((await countUnusedAccounts()).accounts).toBe(0)
    const lastSignedInOf = async (id: string) => (await db.select().from(users).where(eq(users.id, id)))[0]!.lastSignedInAt
    expect(await lastSignedInOf(once.id)).toEqual(once.visitedAt)
    expect(await lastSignedInOf(again.id)).toEqual(yesterday)
    expect(deleted).toEqual({ ...NOTHING, sessions: 2 })
  })
})

describe('sign-in codes', () => {
  it('go a day after they expired', async () => {
    const code = (mobile: string, expiresAt: ReturnType<typeof over>) => ({ mobile, codeHash: 'x', expiresAt, createdAt: over('2 days') })
    await db.insert(otpChallenges).values([code('+919700000001', over('1 day')), code('+919700000002', within('1 day'))])
    const deleted = await job()
    expect((await db.select().from(otpChallenges)).map((c) => c.mobile)).toEqual(['+919700000002'])
    expect(deleted).toEqual({ ...NOTHING, signInCodes: 1 })
    expect(await job()).toEqual(NOTHING)
  })
})

describe('years of old data', () => {
  const codes = (n: number) => db.execute(sql`insert into otp_challenges (mobile, code_hash, expires_at) select '+9198' || lpad(i::text, 8, '0'), 'x', now() - interval '1 week' from generate_series(1, ${n}::int) i`)

  it('go in one run', async () => {
    await codes(1_200)
    expect(await job()).toEqual({ ...NOTHING, signInCodes: 1_200 })
  })

  it('leave the job the time for its other work: what is left goes with the next run', async () => {
    await codes(1_200)
    // A minute passes between one look at the clock and the next.
    let now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => (now += 60_000))
    const first = (await job().finally(() => clock.mockRestore())).signInCodes
    expect(first).toBeGreaterThan(0)
    expect(first).toBeLessThan(1_200)
    expect(await job()).toEqual({ ...NOTHING, signInCodes: 1_200 - first })
  })
})

describe('messages', () => {
  it('go two years after they were written, and never while they wait to be sent', async () => {
    const recipient = 'messages.kept@example.in'
    const message = (body: string, createdAt: ReturnType<typeof over>, state: Partial<typeof outbox.$inferInsert> = {}) => ({ channel: 'email' as const, recipient, template: 'order-confirmed', subject: 'Order SF-0001', body, createdAt, ...state })
    const at = new Date()
    await db.insert(outbox).values([
      message('Sent, over 2 years', over('2 years'), { sentAt: at }),
      message('Failed, over 2 years', over('2 years'), { failedAt: at }),
      message('Not sent, over 2 years', over('2 years')),
      message('Waiting, over 2 years', over('2 years'), { nextAttemptAt: at }),
      message('Sent, within 2 years', within('2 years'), { sentAt: at }),
      message('Not sent, within 2 years', within('2 years')),
    ])
    const left = async () => (await db.select().from(outbox).where(eq(outbox.recipient, recipient)).orderBy(asc(outbox.body))).map((m) => m.body)
    const deleted = await job()
    expect(await left()).toEqual(['Not sent, within 2 years', 'Sent, within 2 years', 'Waiting, over 2 years'])
    expect(deleted).toEqual({ ...NOTHING, messages: 3 })
    // Too old to be sent, it was given up when the run came to the messages waiting.
    expect(await job()).toEqual({ ...NOTHING, messages: 1 })
    expect(await left()).toEqual(['Not sent, within 2 years', 'Sent, within 2 years'])
    expect(await job()).toEqual(NOTHING)
  })
})

describe('complaints', () => {
  it('go with their notes three years after the answer, and never before one', async () => {
    const [neha, arjun] = [await actor('assistant'), await actor('manager')]
    const made = async (answeredAt: ReturnType<typeof over> | null) => {
      const received = istDateTimeValue(new Date(Date.now() - 3_600_000))
      const recorded = await recordComplaint(neha, { name: 'Meera Iyer', mobile: '', email: 'meera@example.in', order: '', channel: 'email', received, words: 'The shirt I received has a torn cuff.', acknowledge: 'on' })
      if (!recorded.ok) throw new Error(recorded.message)
      const number = recorded.number!
      expect(await addComplaintNote(neha, { number, body: 'Photograph received.' })).toMatchObject({ ok: true })
      if (answeredAt) expect(await answerComplaint(arjun, { number, answer: 'We have refunded the shirt in full, because the cuff was torn when it was packed.' })).toMatchObject({ ok: true })
      await db.execute(sql`update complaints set received_at = now() - interval '4 years', acknowledged_at = now() - interval '4 years', answered_at = ${answeredAt ?? sql`null`} where number = ${number}`)
      return number
    }
    const [old, recent, unanswered] = [await made(over('3 years')), await made(within('3 years')), await made(null)]
    const deleted = await job()
    expect(await getComplaint(old)).toBeNull()
    for (const number of [recent, unanswered]) expect(await getComplaint(number)).toMatchObject({ number, notes: [{ body: 'Photograph received.' }] })
    expect(await db.select().from(complaintNotes)).toHaveLength(2)
    // History keeps what staff did, with no link to a page that is gone.
    const { entries } = await listHistory({ section: 'complaints' })
    const subjectOf = (number: string) => entries.find((e) => e.entityId === number)!.subject
    expect(subjectOf(old)).toEqual({ name: `Complaint ${old}`, href: null })
    expect(subjectOf(recent)).toEqual({ name: `Complaint ${recent}`, href: `/admin/complaints/${recent}` })
    expect(deleted).toEqual({ ...NOTHING, complaints: 1 })
    expect(await job()).toEqual(NOTHING)
  })
})

describe('returns', () => {
  /** A return of two shirts completed three years ago, one accepted and refunded, the other refused and sent back, with everything a return can hold about the person. */
  async function completed(extra: Partial<typeof returns.$inferInsert> = {}, at = over('3 years')): Promise<{ order: Placed; number: string }> {
    const [neha, arjun] = [await actor('assistant'), await actor('manager')]
    const order = await place([{ id: oxford }, { id: linen }])
    await packAndShip(order.number, nextAwb())
    await deliver(order.number)
    const bought = await db.select().from(orderLines).where(eq(orderLines.orderId, order.id)).orderBy(asc(orderLines.id))
    const lines = bought.map((line) => ({ orderLineId: line.id, quantity: 1, reason: 'Too big', outcome: 'refund', comment: 'I am between two sizes since my operation' }))
    const booked = await bookReturn(arjun, { number: order.number, lines, sentBy: 'customer', carrier: 'India Post', awb: 'EM123456789IN' })
    if (!booked.ok) throw new Error(booked.message)
    const number = booked.returnNumber!
    const [first, second] = await linesOf(number)
    expect(await markReceived(neha, { number, lines: [{ id: first!.id, restock: true }, { id: second!.id, restock: '0', accepted: false, refusal: 'The item has been worn by Meera' }] })).toMatchObject({ ok: true })
    expect(await refundReturn(arjun, { number, amount: String(first!.paid / 100), method: 'upi', upiId: 'meera@okicici', reference: '412345678901' })).toMatchObject({ ok: true })
    expect(await sendBackRefused(neha, { number, carrier: 'Delhivery', awb: nextAwb() })).toMatchObject({ ok: true })
    await db
      .update(returns)
      .set({ sentBy: 'pickup', lateReason: 'In hospital during the window', refundAccount: { kind: 'upi', upiId: 'meera@okicici' }, exchangeCarrier: 'Blue Dart', exchangeAwb: '77312045881', ...extra, updatedAt: at })
      .where(eq(returns.number, number))
    return { order, number }
  }
  const retOf = async (number: string) => (await db.select().from(returns).where(eq(returns.number, number)))[0]!
  const linesOf = async (number: string) => db.select().from(returnLines).where(eq(returnLines.returnId, (await retOf(number)).id)).orderBy(asc(returnLines.id))
  const paidOf = async (order: Placed) => [await db.select().from(refunds).where(eq(refunds.orderId, order.id)), await db.select().from(creditNotes).where(eq(creditNotes.orderId, order.id)), await orderOf(order.number)]

  it('are left without what identifies the person three years after they were completed, and keep what came back and what was paid', async () => {
    const { order, number } = await completed()
    const [ret, lines, paid] = [await retOf(number), await linesOf(number), await paidOf(order)]
    expect(ret).toMatchObject({ status: 'refunded', pickupAddress: { fullName: 'Meera Iyer' }, awb: 'EM123456789IN' })
    expect(lines[1]).toMatchObject({ comment: expect.any(String), accepted: false, refusal: 'The item has been worn by Meera' })

    const cleared = await job()
    const after = await retOf(number)
    expect(JSON.stringify([after, await linesOf(number)])).not.toMatch(/Meera|meera|Lavelle|560001|9900|operation|hospital|EM123|7741|7731/)
    expect(after).toEqual({
      ...ret,
      pickupAddress: { fullName: '', mobile: '', pin: '', line1: '', line2: '', landmark: null, city: '', stateCode: '', stateName: '' },
      awb: null,
      exchangeAwb: null,
      sentBackAwb: null,
      lateReason: null,
      refundAccount: null,
    })
    expect(await linesOf(number)).toEqual(lines.map((line) => ({ ...line, comment: null, refusal: null })))
    expect(await paidOf(order)).toEqual(paid)
    expect(cleared).toEqual({ ...NOTHING, returns: 1 })
    expect(await job()).toEqual(NOTHING)
  })

  it('still read well in the office, in the customer’s file and on the customer’s own page', async () => {
    const { order, number } = await completed()
    await job()
    expect((await listReturns({ q: number })).rows).toMatchObject([{ number }])
    expect(await exportReturns({ q: number })).toMatchObject([{ number }])

    const office = await asBrowser(newBrowser(), async () => {
      expect(await signInStaff('arjun@stitchford.com', 'stitchford-office-2026')).toMatchObject({ ok: true })
      let failed: unknown
      const { prelude } = await prerender(createElement(() => ReturnPage({ params: Promise.resolve({ number }) })), { onError: (error) => void (failed ??= error) })
      const html = await new Response(prelude).text()
      if (failed) throw failed
      return wordsIn(html)
    })
    expect(office).toContain('From No longer kept Personal details are deleted 3 years after a return is completed.')
    expect(office).toMatch(/Oxford Shirt .* Accepted Returned to stock .* Linen Shirt .* Not accepted(?! (Not r|R)eturned to stock)/)
    expect(office).toContain('Courier India Post')

    const file = (await customerFile(order.mobile.slice(1)))!
    expect(file).toContain(number)
    expect(file).toContain('No longer kept')

    const [user] = await db.insert(users).values({ mobile: order.mobile }).returning()
    const own = await asBrowser(order.browser, async () => {
      await signInAs(user!.id)
      return wordsIn(renderToStaticMarkup(await ReturnProgress({ ret: (await listAccountReturns())[0]! })))
    })
    expect(own).toContain('We could not accept the Linen Shirt.')
    expect(own).toMatch(/back to you on .* with Delhivery\./)
  })

  it('are left as they are until then, and while anything is still to be done', async () => {
    const recent = await completed({}, within('3 years'))
    const toSend = await completed({ sentBackAt: null })
    const open = await completed({ status: 'received' })
    const unpaid = await completed()
    await db.update(refunds).set({ status: 'pending', processedAt: null }).where(eq(refunds.orderId, unpaid.order.id))
    const all = [recent, toSend, open, unpaid]
    const read = () => Promise.all(all.map(async ({ number }) => [await retOf(number), await linesOf(number)]))
    const before = await read()
    expect(await job()).toEqual(NOTHING)
    expect(await read()).toEqual(before)
  })
})

describe('the history', () => {
  it('forgets sign-ins and downloads after a year, and nothing else', async () => {
    const priya = await actor('owner')
    await db.delete(staffActions)
    const access = [
      ['staff.signed_in', 'staff'],
      ['staff.signed_out', 'staff'],
      ['order.exported', 'order'],
      ['order.gst_exported', 'order'],
      ['order.figures_exported', 'order'],
      ['return.exported', 'return'],
      ['customer.exported', 'customer'],
      ['customer.downloaded', 'customer'],
      ['subscriber.exported', 'subscriber'],
      ['history.exported', 'history'],
    ] as const
    const changes = [
      ['order.packed', 'order'],
      ['product.price_changed', 'product'],
      ['customer.updated', 'customer'],
      ['staff.password_changed', 'staff'],
      ['staff.role_changed', 'staff'],
    ] as const
    for (const [action, entity] of [...access, ...changes]) await recordAction(db, priya, action, entity, 'SF-0001')
    await db.update(staffActions).set({ createdAt: over('1 year') })
    await recordAction(db, priya, 'customer.downloaded', 'customer', 'recent')
    await db.update(staffActions).set({ createdAt: within('1 year') }).where(eq(staffActions.entityId, 'recent'))
    const deleted = await job()
    expect((await db.select().from(staffActions)).map((a) => a.action).sort()).toEqual([...changes.map(([action]) => action), 'customer.downloaded'].sort())
    expect(deleted).toEqual({ ...NOTHING, accessEntries: access.length })
    expect(await job()).toEqual(NOTHING)
  })
})

describe('Notify me requests', () => {
  it('go 90 days after they were answered, and never while they wait', async () => {
    await db.delete(notifyRequests)
    await setStock(linen, 0)
    const asked = (contact: string, notifiedAt: ReturnType<typeof over> | null) => ({ variantId: linen, contact, createdAt: over('4 years'), notifiedAt })
    await db.insert(notifyRequests).values([asked('answered.long.ago@example.in', over('90 days')), asked('answered@example.in', within('90 days')), asked('waiting@example.in', null)])
    const deleted = await job()
    expect((await db.select().from(notifyRequests)).map((n) => n.contact).sort()).toEqual(['answered@example.in', 'waiting@example.in'])
    expect(await db.select().from(notifyRequests).where(isNull(notifyRequests.notifiedAt))).toHaveLength(1)
    expect(deleted).toEqual({ ...NOTHING, notifyRequests: 1 })
    expect(await job()).toEqual(NOTHING)
  })
})

describe('the answers kept for the office’s forms', () => {
  it('go after a week, when no form can still be sent again', async () => {
    await db.delete(sentForms)
    const [old, recent] = [randomUUID(), randomUUID()]
    await db.insert(sentForms).values([{ id: old, content: 'a', answer: { ok: true }, createdAt: over('7 days') }, { id: recent, content: 'b', answer: { ok: true }, createdAt: within('7 days') }])
    expect(await job()).toEqual({ ...NOTHING, sentForms: 1 })
    expect((await db.select().from(sentForms)).map((f) => f.id)).toEqual([recent])
  })
})
