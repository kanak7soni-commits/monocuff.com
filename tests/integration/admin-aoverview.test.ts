import { execSync } from 'node:child_process'
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asBrowser, jar, newBrowser, type Browser } from './setup'
import { addStaffAction, changeStaffRoleAction, deactivateStaffAction, reactivateStaffAction, resetStaffPasswordAction } from '@/app/actions/admin/staff'
import { hashPassword } from '@/lib/password'
import { REFUND_DUE } from '@/lib/refunds'
import { listActions } from '@/server/admin/audit'
import { STAFF_SIGN_IN_FAILED, signInStaff } from '@/server/admin/auth'
import { getCustomer, listCustomers } from '@/server/admin/customers'
import { listOrders } from '@/server/admin/orders'
import { overviewFigures, overviewWork } from '@/server/admin/overview'
import { permissionForPath, type StaffRole } from '@/server/admin/permissions'
import { listRefundsOwed, type Actor } from '@/server/admin/refunds'
import { STAFF_COOKIE, authorizeStaff, requireStaff, staffForToken } from '@/server/admin/session'
import { addStaff, changeStaffRole, deactivateStaff, getStaffMember, listStaff, reactivateStaff, resetStaffPassword } from '@/server/admin/staff'
import { db } from '@/server/db/client'
import {
  newsletterSubscribers,
  notifyRequests,
  orders,
  payments,
  products,
  rateLimitHits,
  refunds,
  returns,
  staff,
  staffActions,
  users,
  variants,
  type AddressSnapshot,
} from '@/server/db/schema'
import { moveStock } from '@/server/stock-movements'

/*
 * The overview, customers and staff screens against a real database: the figures by the day in
 * India with orders either side of midnight, the lists of work waiting, the customer search and a
 * customer's record, who may open and change what, and the rules for staff accounts (temporary
 * passwords shown once, no owner locking themselves or the shop out, sessions ended, every change
 * audited).
 */

const env = { ...process.env }
const PASSWORD = 'stitchford-office-2026'
const EMAIL: Record<StaffRole, string> = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' }

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env, stdio: 'pipe' })
})

beforeEach(async () => {
  jar.clear()
  await db.delete(rateLimitHits)
})

async function actor(role: StaffRole): Promise<Actor & { name: string }> {
  const [row] = await db.select({ id: staff.id, role: staff.role, name: staff.name }).from(staff).where(eq(staff.email, EMAIL[role]))
  return row!
}

/** A browser signed in to the office. */
async function office(email: string, password = PASSWORD): Promise<Browser> {
  const browser = newBrowser()
  const signedIn = await asBrowser(browser, () => signInStaff(email, password))
  if (!signedIn.ok) throw new Error(signedIn.message)
  return browser
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

/** The redirect a call made, from the error Next.js throws for redirect(). */
async function redirectOf(promise: Promise<unknown>): Promise<string | null> {
  try {
    await promise
    return null
  } catch (error) {
    const digest = (error as { digest?: string }).digest ?? ''
    if (digest.startsWith('NEXT_REDIRECT')) return digest.split(';')[2]!
    throw error
  }
}

let made = 0
const unique = () => `${Date.now().toString(36)}${(made += 1)}`

/** A staff member made for one test, so the seeded staff stay as they are. */
async function makeStaff(role: StaffRole, options: { active?: boolean } = {}) {
  const email = `staff.${unique()}@example.in`
  const [row] = await db
    .insert(staff)
    .values({ email, name: `Test ${role} ${made}`, role, passwordHash: await hashPassword(PASSWORD), active: options.active ?? true })
    .returning()
  return row!
}

const address: AddressSnapshot = {
  fullName: 'Meera Iyer',
  mobile: '+919900100001',
  pin: '560001',
  line1: '22 Lavelle Road',
  line2: 'Ashok Nagar',
  landmark: null,
  city: 'Bengaluru',
  stateCode: '29',
  stateName: 'Karnataka',
}

let numbers = 9000

/** An order row as the shop stores it, placed at `placedAt` (null: a checkout never paid for). */
async function insertOrder(input: {
  placedAt: Date | null
  total: number
  tax?: number
  status?: (typeof orders.$inferSelect)['status']
  paymentStatus?: (typeof orders.$inferSelect)['paymentStatus']
  userId?: string | null
  email?: string
  mobile?: string
  paymentDueBy?: Date | null
  createdAt?: Date
}) {
  numbers += 1
  const tax = input.tax ?? Math.round(input.total - (input.total * 100) / 112)
  const [row] = await db
    .insert(orders)
    .values({
      number: `SF-${numbers}`,
      userId: input.userId ?? null,
      email: input.email ?? 'meera.iyer@example.in',
      mobile: input.mobile ?? '+919900100001',
      status: input.status ?? 'confirmed',
      paymentStatus: input.paymentStatus ?? (input.placedAt ? 'paid' : 'unpaid'),
      paymentMethod: 'card',
      deliveryMethod: 'standard',
      deliveryFee: 0,
      feeGstRate: 5,
      deliveryFeeTax: 0,
      subtotal: input.total,
      taxTotal: tax,
      igst: tax,
      total: input.total,
      placeOfSupply: '29',
      shippingAddress: address,
      estimatedDelivery: '2031-03-15',
      placedAt: input.placedAt,
      paymentDueBy: input.paymentDueBy ?? null,
      createdAt: input.createdAt ?? input.placedAt ?? new Date(),
    })
    .returning()
  return row!
}

const ist = (local: string) => new Date(`${local}+05:30`)

/* ───────────────────────── Figures ───────────────────────── */

describe('the overview’s figures', () => {
  // A week no other test places orders in: Monday 10 March 2031, 10 am in India.
  const now = ist('2031-03-10T10:00:00')

  it('counts orders by the day they were placed in India, either side of midnight, from their stored totals', async () => {
    // 11:59 pm on Sunday in India (18:29 UTC on Sunday): yesterday.
    const lateSunday = await insertOrder({ placedAt: ist('2031-03-09T23:59:00'), total: 10_000_00, tax: 1_071_43 })
    // 12:01 am on Monday in India (18:31 UTC on Sunday, still Sunday in UTC): today.
    const earlyMonday = await insertOrder({ placedAt: ist('2031-03-10T00:01:00'), total: 68_500_00, tax: 10_449_15 })
    const later = await insertOrder({ placedAt: ist('2031-03-10T09:30:00'), total: 14_500_00, tax: 1_553_57, status: 'delivered' })
    // Cancelled since: counted apart, not in the sales.
    await insertOrder({ placedAt: ist('2031-03-10T08:00:00'), total: 99_000_00, status: 'cancelled', paymentStatus: 'refunded' })
    // A checkout never paid for was never placed.
    await insertOrder({ placedAt: null, total: 55_000_00, status: 'pending_payment', createdAt: ist('2031-03-10T09:00:00') })
    // The first moment of the seven days counts; the moment before it does not.
    const firstDay = await insertOrder({ placedAt: ist('2031-03-04T00:00:00'), total: 20_000_00, tax: 2_142_86 })
    await insertOrder({ placedAt: ist('2031-03-03T23:59:59'), total: 77_000_00 })
    // After today (a clock elsewhere running ahead) is not counted either.
    await insertOrder({ placedAt: ist('2031-03-11T00:00:00'), total: 33_000_00 })

    const figures = await overviewFigures(now)
    expect(figures.today).toMatchObject({
      day: '2031-03-10',
      orders: 2,
      sales: earlyMonday.total + later.total,
      tax: earlyMonday.taxTotal + later.taxTotal,
      net: earlyMonday.total + later.total - earlyMonday.taxTotal - later.taxTotal,
      average: Math.round((earlyMonday.total + later.total) / 2),
      cancelled: 1,
    })
    expect(figures.week).toMatchObject({
      from: '2031-03-04',
      to: '2031-03-10',
      orders: 4,
      sales: lateSunday.total + earlyMonday.total + later.total + firstDay.total,
      net: lateSunday.total + earlyMonday.total + later.total + firstDay.total - (lateSunday.taxTotal + earlyMonday.taxTotal + later.taxTotal + firstDay.taxTotal),
      cancelled: 1,
    })
    expect(figures.days.map((d) => [d.day, d.orders])).toEqual([
      ['2031-03-04', 1],
      ['2031-03-05', 0],
      ['2031-03-06', 0],
      ['2031-03-07', 0],
      ['2031-03-08', 0],
      ['2031-03-09', 1],
      ['2031-03-10', 2],
    ])

    // "View today’s orders" opens the Orders screen for the same day in India.
    const listed = await listOrders({ from: '2031-03-10', to: '2031-03-10' })
    const numbers = listed.rows.map((o) => o.number)
    expect(numbers).toEqual(expect.arrayContaining([earlyMonday.number, later.number]))
    expect(numbers).not.toContain(lateSunday.number)
    const week = await listOrders({ from: '2031-03-04', to: '2031-03-10' })
    expect(week.rows.map((o) => o.number)).toEqual(expect.arrayContaining([lateSunday.number, earlyMonday.number, later.number, firstDay.number]))
  })

  it('reads zero, with no average, for a day without orders', async () => {
    const figures = await overviewFigures(ist('2031-06-01T12:00:00'))
    expect(figures.today).toMatchObject({ orders: 0, sales: 0, net: 0, average: null, cancelled: 0 })
  })
})

/* ───────────────────────── Work waiting ───────────────────────── */

async function sizes(count: number) {
  return db
    .select({ id: variants.id, stock: variants.stock })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(eq(products.status, 'active'))
    .orderBy(asc(variants.id))
    .limit(count)
}

async function setStock(variantId: number, stock: number) {
  const [row] = await db.select({ stock: variants.stock }).from(variants).where(eq(variants.id, variantId))
  if (row!.stock === stock) return
  await db.transaction((tx) => moveStock(tx, { variantId, delta: stock - row!.stock, reason: stock > row!.stock ? 'received' : 'correction', note: 'Test stock' }))
}

describe('the overview’s work waiting', () => {
  it('lists orders to pack oldest first, money owed back, returns to pick up and receive, low and waited-for sizes, and unpaid checkouts', async () => {
    const priya = await actor('owner')
    const older = await insertOrder({ placedAt: ist('2020-01-01T10:00:00'), total: 12_000_00 })
    const newer = await insertOrder({ placedAt: ist('2020-01-02T10:00:00'), total: 13_000_00 })
    await insertOrder({ placedAt: ist('2020-01-02T11:00:00'), total: 13_000_00, status: 'packed' })
    const open = await insertOrder({ placedAt: null, total: 9_000_00, status: 'pending_payment', paymentDueBy: new Date(Date.now() + 10 * 60_000), createdAt: ist('2020-01-03T10:00:00') })
    const lapsed = await insertOrder({ placedAt: null, total: 9_000_00, status: 'pending_payment', paymentDueBy: ist('2020-01-01T10:15:00'), createdAt: ist('2020-01-01T09:55:00') })
    const owed = await insertOrder({ placedAt: ist('2020-01-04T10:00:00'), total: 21_000_00, status: 'cancelled' })
    await db.insert(refunds).values({ orderId: owed.id, amount: 21_000_00, method: 'original', reason: 'order_cancelled', status: 'pending', staffId: priya.id, createdAt: ist('2020-01-04T11:00:00') })
    const delivered = await insertOrder({ placedAt: ist('2020-01-05T10:00:00'), total: 15_000_00, status: 'delivered' })
    const [pickup] = await db
      .insert(returns)
      .values({ number: 'RT-9001', orderId: delivered.id, status: 'pickup_scheduled', resolution: 'refund', refundAmount: 15_000_00, pickupDate: '2020-01-07', pickupAddress: address })
      .returning()
    await db.insert(returns).values({ number: 'RT-9002', orderId: delivered.id, status: 'picked_up', resolution: 'exchange', refundAmount: 0, pickupDate: '2020-01-08', pickupAddress: address })

    const [low, soldOut] = await sizes(2)
    await setStock(low!.id, 2)
    await setStock(soldOut!.id, 0)
    await db.insert(notifyRequests).values([
      { variantId: soldOut!.id, contact: 'a@example.in' },
      { variantId: soldOut!.id, contact: 'b@example.in' },
    ])

    const work = await overviewWork(100)
    const packNumbers = work.toPack.rows.map((o) => o.number)
    expect(packNumbers.indexOf(older.number)).toBeGreaterThanOrEqual(0)
    expect(packNumbers.indexOf(older.number)).toBeLessThan(packNumbers.indexOf(newer.number))
    expect(work.toPack.total).toBe(await count(sql`status = 'confirmed'`))
    expect(work.toShip).toBe(await count(sql`status = 'packed'`))

    // Still open first, then those whose time ran out.
    const unpaid = work.unpaid.rows.map((o) => o.number)
    expect(unpaid.indexOf(open.number)).toBeLessThan(unpaid.indexOf(lapsed.number))
    expect(work.unpaid.total).toBe(await count(sql`status = 'pending_payment'`))

    const refund = work.refundsOwed.rows.find((r) => r.orderNumber === owed.number)
    expect(refund).toMatchObject({ kind: 'pending', amount: 21_000_00 })
    expect(work.refundsOwed.amount).toBeGreaterThanOrEqual(21_000_00)

    expect(work.toPickUp.rows.map((r) => r.number)).toContain(pickup!.number)
    expect(work.toReceive.rows.map((r) => r.number)).toContain('RT-9002')

    expect(work.lowStock.rows.find((s) => s.variantId === low!.id)).toMatchObject({ stock: 2 })
    expect(work.lowStock.rows.every((s) => s.stock >= 1 && s.stock <= 3)).toBe(true)
    expect(work.soldOutWaiting.rows.find((s) => s.variantId === soldOut!.id)).toMatchObject({ stock: 0, waiting: 2 })
    expect(work.soldOutWaiting.rows.every((s) => s.stock <= 0 && s.waiting > 0)).toBe(true)

    // The sample customer's review that is still to be checked.
    expect(work.reviews.rows.map((r) => [r.productName, r.name, r.rating])).toEqual([['The Cuban Collar Shirt', 'Ananya R.', 3]])
    expect(work.reviews.total).toBe(1)

    // The first few only, with the total.
    const few = await overviewWork(1)
    expect(few.toPack.rows).toHaveLength(1)
    expect(few.toPack.total).toBe(work.toPack.total)
  })

  it('finds money still to be refunded behind that refunded since, however much there is of it', async () => {
    const priya = await actor('owner')
    const order = await insertOrder({ placedAt: ist('2019-12-01T10:00:00'), total: 1_000_00 })
    /** A payment that came after the order had been paid. */
    const tooMany = (day: string) => {
      const at = ist(`${day}T11:00:00`)
      return { orderId: order.id, provider: 'razorpay', method: 'upi' as const, amount: 1_000_00, status: 'cancelled' as const, createdAt: at, events: [{ at: at.toISOString(), type: 'captured' }, { at: at.toISOString(), type: REFUND_DUE }] }
    }
    const [refunded, owed] = await db.insert(payments).values([tooMany('2019-12-01'), tooMany('2019-12-02')]).returning()
    await db.insert(refunds).values({ orderId: order.id, paymentId: refunded!.id, amount: 1_000_00, method: 'original', reason: 'duplicate_payment', status: 'processed', staffId: priya.id })
    expect((await listRefundsOwed(1)).map((r) => [r.orderNumber, r.paymentId, r.amount])).toEqual([[order.number, owed!.id, 1_000_00]])
  })
})

async function count(where: ReturnType<typeof sql>): Promise<number> {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(orders).where(where)
  return Number(row!.n)
}

/* ───────────────────────── Customers ───────────────────────── */

describe('customers', () => {
  async function ananya() {
    const [row] = await db.select().from(users).where(eq(users.email, 'ananya.rao@gmail.com'))
    return row!
  }

  it('finds a customer by name, mobile number however typed, email address or one of their order numbers', async () => {
    const id = (await ananya()).id
    for (const q of ['ananya', 'Rao', '98200 41873', '+91 98200 41873', '9820041873', 'ANANYA.RAO@gmail', 'SF-0396', 'sf396']) {
      const { rows } = await listCustomers({ q })
      expect(rows.map((r) => r.id), q).toContain(id)
    }
    const kabir = await listCustomers({ q: 'kabir.mehta' })
    expect(kabir.rows.map((r) => r.name)).toEqual(['Kabir Mehta'])
    expect((await listCustomers({ q: 'nobody-at-all' })).total).toBe(0)
    // A % typed is a percent sign, not "anything".
    expect((await listCustomers({ q: '%' })).total).toBe(0)
  })

  it('shows each customer’s orders placed and what they spent, and sorts by it', async () => {
    const { rows } = await listCustomers({ sort: { key: 'spent', dir: 'desc' } })
    const row = rows.find((r) => r.email === 'ananya.rao@gmail.com')!
    const [mine] = await db
      .select({ n: sql<number>`count(*)::int`, spent: sql<string>`sum(total) filter (where status <> 'cancelled')` })
      .from(orders)
      .where(and(eq(orders.userId, row.id), sql`placed_at is not null`))
    expect(row.orders).toBe(Number(mine!.n))
    expect(row.spent).toBe(Number(mine!.spent))
    expect(row.lastOrderAt).toBeInstanceOf(Date)
    const spent = rows.map((r) => r.spent)
    expect(spent).toEqual([...spent].sort((a, b) => b - a))
  })

  it('reads one customer: contact, consents with their dates, addresses, orders, guest orders and returns', async () => {
    const user = await ananya()
    const since = new Date('2026-09-01T06:30:00Z')
    await db.update(users).set({ marketingWhatsappConsentAt: since }).where(eq(users.id, user.id))
    await db.insert(newsletterSubscribers).values({ email: user.email!, source: 'checkout', consentAt: since }).onConflictDoNothing()
    // A guest order placed with her email address in capitals: hers once she has confirmed that address.
    const guest = await insertOrder({ placedAt: ist('2026-10-01T10:00:00'), total: 5_000_00, email: 'Ananya.Rao@Gmail.com', mobile: '+919999999999' })

    const customer = (await getCustomer(user.id))!
    expect(customer).toMatchObject({ name: 'Ananya Rao', email: 'ananya.rao@gmail.com', mobile: '+919820041873', emailSignsIn: false })
    expect(customer.consents.whatsappUpdates).toEqual({ since })
    // Somebody has joined with this address, which the account has only typed: not her newsletter, until she agrees to it herself.
    expect(customer.consents.newsletter).toMatchObject({ subscribed: false })
    await db.update(users).set({ marketingEmailConsentAt: since }).where(eq(users.id, user.id))
    expect((await getCustomer(user.id))!.consents.newsletter).toMatchObject({ subscribed: true, source: 'checkout' })
    expect(customer.addresses).toHaveLength(1)
    expect(customer.addresses[0]).toMatchObject({ city: 'Mumbai', stateName: 'Maharashtra', isDefault: true })
    expect(customer.orders.map((o) => o.number)).toEqual(expect.arrayContaining(['SF-0287', 'SF-0322', 'SF-0371', 'SF-0396']))
    expect(customer.orders.every((o) => !o.asGuest)).toBe(true)
    expect(customer.guestOrders).toEqual([])
    await db.update(users).set({ emailVerifiedAt: since }).where(eq(users.id, user.id))
    expect((await getCustomer(user.id))!).toMatchObject({ emailSignsIn: true, guestOrders: [{ number: guest.number, asGuest: true }] })
    expect(customer.returns.map((r) => r.number)).toContain('RT-0119')
    expect(customer.returns.find((r) => r.number === 'RT-0119')).toMatchObject({ orderNumber: 'SF-0371', status: 'refunded', items: 1 })
    expect(customer.totals.orders).toBe(customer.orders.length)

    await db.update(newsletterSubscribers).set({ unsubscribedAt: new Date() }).where(eq(newsletterSubscribers.email, user.email!))
    expect((await getCustomer(user.id))!.consents.newsletter).toMatchObject({ subscribed: false, unsubscribedAt: expect.any(Date) })
    await db.update(users).set({ marketingWhatsappConsentAt: null, emailVerifiedAt: null }).where(eq(users.id, user.id))
    await db.delete(newsletterSubscribers).where(eq(newsletterSubscribers.email, user.email!))
  })

  it('sets refunds against what the customer spent: refunds of cancelled orders and of guest orders are not counted', async () => {
    const [user] = await db.insert(users).values({ name: 'Leela Bose', email: `leela.${unique()}@example.in`, mobile: '+919811100077' }).returning()
    const owner = await actor('owner')
    const kept = await insertOrder({ placedAt: ist('2026-09-02T10:00:00'), total: 40_000_00, userId: user!.id, email: user!.email!, status: 'delivered' })
    const cancelled = await insertOrder({ placedAt: ist('2026-09-03T10:00:00'), total: 25_000_00, userId: user!.id, email: user!.email!, status: 'cancelled', paymentStatus: 'refunded' })
    const guest = await insertOrder({ placedAt: ist('2026-09-04T10:00:00'), total: 9_000_00, email: user!.email!, mobile: '+919811100077', paymentStatus: 'refunded' })
    await db.insert(refunds).values([
      { orderId: kept.id, amount: 12_000_00, method: 'original', reason: 'Returned', status: 'processed', staffId: owner.id, processedAt: new Date() },
      { orderId: kept.id, amount: 1_000_00, method: 'original', reason: 'Not yet paid', status: 'pending', staffId: owner.id },
      { orderId: cancelled.id, amount: 25_000_00, method: 'original', reason: 'Cancelled', status: 'processed', staffId: owner.id, processedAt: new Date() },
      { orderId: guest.id, amount: 9_000_00, method: 'original', reason: 'Cancelled', status: 'processed', staffId: owner.id, processedAt: new Date() },
    ])
    try {
      const customer = (await getCustomer(user!.id))!
      expect(customer.orders.map((o) => o.number)).toEqual([cancelled.number, kept.number])
      expect(customer.guestOrders.map((o) => o.number)).toEqual([guest.number])
      expect(customer.totals).toEqual({ orders: 2, spent: 40_000_00, refunded: 12_000_00 })
    } finally {
      await db.delete(refunds).where(inArray(refunds.orderId, [kept.id, cancelled.id, guest.id]))
      await db.delete(orders).where(inArray(orders.id, [kept.id, cancelled.id, guest.id]))
      await db.delete(users).where(eq(users.id, user!.id))
    }
  })

  it('answers nothing for an unknown or malformed id', async () => {
    expect(await getCustomer('00000000-0000-4000-8000-000000000000')).toBeNull()
    expect(await getCustomer('not-an-id')).toBeNull()
    expect(await getCustomer("1' or '1'='1")).toBeNull()
  })

  it('a customer with no saved address or order reads as such', async () => {
    const [user] = await db.insert(users).values({ mobile: '+919811100099' }).returning()
    const customer = (await getCustomer(user!.id))!
    expect(customer).toMatchObject({ name: null, email: null, addresses: [], orders: [], guestOrders: [], returns: [], totals: { orders: 0, spent: 0, refunded: 0 } })
    expect(customer.consents).toEqual({ whatsappUpdates: null, newsletter: { subscribed: false, unsubscribedAt: null } })
    await db.delete(users).where(eq(users.id, user!.id))
  })
})

/* ───────────────────────── Who may open and change what ───────────────────────── */

describe('permissions', () => {
  it('lets every role open the overview and customers, and only owners Staff', async () => {
    for (const role of ['owner', 'manager', 'assistant'] as const) {
      const browser = await office(EMAIL[role])
      expect(await asBrowser(browser, () => redirectOf(requireStaff('overview.view', '/admin')))).toBeNull()
      expect(await asBrowser(browser, () => redirectOf(requireStaff('customers.view', '/admin/customers')))).toBeNull()
      const staffPage = await asBrowser(browser, () => redirectOf(requireStaff('staff.manage', '/admin/staff')))
      expect(staffPage).toBe(role === 'owner' ? null : '/admin/no-access')
    }
    expect(permissionForPath('/admin/staff')).toBe('staff.manage')
    expect(permissionForPath('/admin/staff/3f1c2b1e-0000-4000-8000-000000000000')).toBe('staff.manage')
    expect(permissionForPath('/admin/customers/3f1c2b1e-0000-4000-8000-000000000000')).toBe('customers.view')
    expect(permissionForPath('/admin')).toBe('overview.view')
    // Signed out: to sign in, and back.
    expect(await asBrowser(newBrowser(), () => redirectOf(requireStaff('staff.manage', '/admin/staff')))).toBe('/admin/sign-in?next=%2Fadmin%2Fstaff')
  })

  it('refuses every staff change to managers, assistants and the signed out, in the actions and in the server functions', async () => {
    const target = await makeStaff('assistant')
    const actions = [
      () => addStaffAction(null, form({ name: 'Ravi Menon', email: `ravi.${unique()}@example.in`, role: 'owner' })),
      () => changeStaffRoleAction(null, form({ id: target.id, role: 'owner' })),
      () => deactivateStaffAction(null, form({ id: target.id })),
      () => reactivateStaffAction(null, form({ id: target.id })),
      () => resetStaffPasswordAction(null, form({ id: target.id })),
    ]
    for (const role of ['manager', 'assistant'] as const) {
      const browser = await office(EMAIL[role])
      for (const run of actions) expect(await asBrowser(browser, run)).toEqual({ ok: false, message: 'Only owners can do this.' })
      const me = await actor(role)
      expect(await addStaff(me, { name: 'Ravi Menon', email: 'ravi@example.in', role: 'owner' })).toEqual({ ok: false, message: 'Only owners can do this.' })
      expect(await changeStaffRole(me, { id: target.id, role: 'owner' })).toMatchObject({ ok: false })
      expect(await deactivateStaff(me, { id: target.id })).toMatchObject({ ok: false })
      expect(await resetStaffPassword(me, { id: target.id })).toMatchObject({ ok: false })
      await expect(listStaff(me)).rejects.toThrow('Only owners can do this.')
      await expect(getStaffMember(me, target.id)).rejects.toThrow('Only owners can do this.')
    }
    for (const run of actions) expect(await asBrowser(newBrowser(), run)).toEqual({ ok: false, message: 'You have been signed out. Please sign in again.' })
    const [after] = await db.select().from(staff).where(eq(staff.id, target.id))
    expect(after).toMatchObject({ role: 'assistant', active: true, passwordHash: target.passwordHash })
    expect(await db.select().from(staffActions).where(and(eq(staffActions.entity, 'staff'), eq(staffActions.entityId, target.id)))).toEqual([])
    expect((await db.select().from(staff).where(sql`email like 'ravi%'`)).length).toBe(0)
  })
})

/* ───────────────────────── Staff accounts ───────────────────────── */

describe('staff accounts', () => {
  it('adds a staff member with a temporary password shown once, who can sign in with it and must then choose their own', async () => {
    const priya = await office(EMAIL.owner)
    const email = `ravi.${unique()}@example.in`
    const result = await asBrowser(priya, () => addStaffAction(null, form({ name: '  Ravi Menon ', email: email.toUpperCase(), role: 'manager' })))
    expect(result).toMatchObject({ ok: true, message: 'Ravi Menon added as a manager.', name: 'Ravi Menon' })
    const password = (result as { password: string }).password
    expect(password).toMatch(/^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/)

    const [row] = await db.select().from(staff).where(eq(staff.email, email))
    expect(row).toMatchObject({ name: 'Ravi Menon', role: 'manager', active: true, mustChangePassword: true })
    expect(row!.passwordHash).not.toContain(password)
    // The audit says who was added, in which role, and never the password.
    const [entry] = await db.select().from(staffActions).where(and(eq(staffActions.action, 'staff.created'), eq(staffActions.entityId, row!.id)))
    expect(entry).toMatchObject({ entity: 'staff', detail: { role: 'manager', email } })
    expect(JSON.stringify(entry)).not.toContain(password)

    const signedIn = await asBrowser(newBrowser(), () => signInStaff(email, password))
    expect(signedIn).toMatchObject({ ok: true, staff: { role: 'manager', mustChangePassword: true } })
  })

  it('refuses an email address already in use (in any case) beside the field, and checks every field', async () => {
    const owner = await actor('owner')
    expect(await addStaff(owner, { name: 'Neha Again', email: 'NEHA@stitchford.com', role: 'assistant' })).toEqual({
      ok: false,
      message: 'Please check the details.',
      fieldErrors: { email: 'This email address already belongs to Neha Kulkarni.' },
    })
    const away = await makeStaff('assistant', { active: false })
    expect(await addStaff(owner, { name: 'Someone', email: away.email, role: 'assistant' })).toMatchObject({
      fieldErrors: { email: `This email address belongs to ${away.name}, who is deactivated. Reactivate the account instead.` },
    })
    const bad = await addStaff(owner, { name: 'R', email: 'not-an-address', role: 'director' })
    expect(bad).toMatchObject({ ok: false, fieldErrors: { name: expect.any(String), email: expect.any(String), role: 'Choose a role.' } })
  })

  it('changes a role at once (the next request reads it), with the change in the audit', async () => {
    const owner = await actor('owner')
    const member = await makeStaff('manager')
    const browser = await office(member.email)
    expect((await asBrowser(browser, () => authorizeStaff('orders.cancel'))).ok).toBe(true)

    expect(await changeStaffRole(owner, { id: member.id, role: 'assistant' })).toEqual({ ok: true, message: `${member.name} is now an assistant.` })
    expect(await asBrowser(browser, () => authorizeStaff('orders.cancel'))).toEqual({ ok: false, message: 'Only managers and owners can do this.' })
    expect(await changeStaffRole(owner, { id: member.id, role: 'assistant' })).toEqual({ ok: false, message: `${member.name} is already an assistant.` })
    const trail = await listActions({ entity: 'staff', entityId: member.id })
    expect(trail[0]).toMatchObject({ action: 'staff.role_changed', label: 'Role changed', detail: { from: 'manager', to: 'assistant' }, staff: { id: owner.id } })
  })

  it('never lets an owner change their own role, deactivate themselves or reset their own password', async () => {
    const owner = await actor('owner')
    expect(await changeStaffRole(owner, { id: owner.id, role: 'manager' })).toEqual({ ok: false, message: 'You cannot change your own role. Please ask another owner.' })
    expect(await deactivateStaff(owner, { id: owner.id })).toEqual({ ok: false, message: 'You cannot deactivate your own account. Please ask another owner.' })
    expect(await resetStaffPassword(owner, { id: owner.id })).toEqual({ ok: false, message: 'To change your own password, use Change password.' })
    const [me] = await db.select().from(staff).where(eq(staff.id, owner.id))
    expect(me).toMatchObject({ role: 'owner', active: true })
  })

  it('never leaves the shop without an active owner, even when two owners demote each other at the same moment', async () => {
    const first = await makeStaff('owner')
    const second = await makeStaff('owner')
    // Priya steps aside for this test, so these two are the only owners.
    const priya = await actor('owner')
    await db.update(staff).set({ role: 'manager' }).where(eq(staff.id, priya.id))
    try {
      const results = await Promise.all([
        changeStaffRole({ id: first.id, role: 'owner' }, { id: second.id, role: 'manager' }),
        changeStaffRole({ id: second.id, role: 'owner' }, { id: first.id, role: 'manager' }),
      ])
      expect(results.filter((r) => r.ok)).toHaveLength(1)
      expect(results.find((r) => !r.ok)).toEqual({ ok: false, message: 'Only owners can do this.' })
      const owners = await db.select({ id: staff.id }).from(staff).where(and(eq(staff.role, 'owner'), eq(staff.active, true)))
      expect(owners).toHaveLength(1)

      // The one owner left cannot be deactivated or demoted by anyone, as the only active owner.
      const [left] = owners
      const [other] = [first, second].filter((s) => s.id !== left!.id)
      expect(await deactivateStaff({ id: other!.id, role: 'manager' }, { id: left!.id })).toEqual({ ok: false, message: 'Only owners can do this.' })
      // Deactivating each other at once leaves one of them too.
      await db.update(staff).set({ role: 'owner' }).where(eq(staff.id, other!.id))
      const both = await Promise.all([deactivateStaff({ id: first.id, role: 'owner' }, { id: second.id }), deactivateStaff({ id: second.id, role: 'owner' }, { id: first.id })])
      expect(both.filter((r) => r.ok)).toHaveLength(1)
      expect(await db.select({ id: staff.id }).from(staff).where(and(eq(staff.role, 'owner'), eq(staff.active, true)))).toHaveLength(1)
    } finally {
      await db.update(staff).set({ role: 'owner' }).where(eq(staff.id, priya.id))
      await db.update(staff).set({ role: 'assistant', active: false }).where(inArray(staff.id, [first.id, second.id]))
    }
  })

  it('deactivates a staff member: signed out everywhere at once, unable to sign in, history kept', async () => {
    const owner = await actor('owner')
    const member = await makeStaff('assistant')
    const one = await office(member.email)
    const two = await office(member.email)
    const tokens = [one.jar.get(STAFF_COOKIE)!, two.jar.get(STAFF_COOKIE)!]

    const result = await asBrowser(await office(EMAIL.owner), () => deactivateStaffAction(null, form({ id: member.id })))
    expect(result).toEqual({ ok: true, message: `${member.name} is deactivated and signed out.` })
    for (const token of tokens) expect(await staffForToken(token)).toBeNull()
    expect(await asBrowser(newBrowser(), () => signInStaff(member.email, PASSWORD))).toEqual({ ok: false, message: STAFF_SIGN_IN_FAILED })
    const [entry] = await db.select().from(staffActions).where(and(eq(staffActions.action, 'staff.deactivated'), eq(staffActions.entityId, member.id)))
    expect(entry).toMatchObject({ staffId: owner.id, detail: { sessionsEnded: 2 } })
    expect(await deactivateStaff(owner, { id: member.id })).toEqual({ ok: false, message: `${member.name} is already deactivated.` })
    expect(await resetStaffPassword(owner, { id: member.id })).toMatchObject({ ok: false, message: expect.stringMatching(/Reactivate the account instead/) })
  })

  it('reactivates with a new temporary password: the old one no longer works', async () => {
    const owner = await actor('owner')
    const member = await makeStaff('manager', { active: false })
    const result = await reactivateStaff(owner, { id: member.id })
    expect(result).toMatchObject({ ok: true, message: `${member.name} is active again.`, name: member.name })
    const password = (result as { password: string }).password
    expect(await asBrowser(newBrowser(), () => signInStaff(member.email, PASSWORD))).toEqual({ ok: false, message: STAFF_SIGN_IN_FAILED })
    expect(await asBrowser(newBrowser(), () => signInStaff(member.email, password))).toMatchObject({ ok: true, staff: { role: 'manager', mustChangePassword: true } })
    expect(await reactivateStaff(owner, { id: member.id })).toEqual({ ok: false, message: `${member.name} is already active.` })
    const trail = (await listActions({ entity: 'staff', entityId: member.id })).map((a) => a.action)
    expect(trail).toContain('staff.reactivated')
  })

  it('resets a password: a temporary one shown once, every session ended, the old password refused', async () => {
    const owner = await actor('owner')
    const member = await makeStaff('assistant')
    const browser = await office(member.email)
    const token = browser.jar.get(STAFF_COOKIE)!
    const result = await asBrowser(await office(EMAIL.owner), () => resetStaffPasswordAction(null, form({ id: member.id })))
    expect(result).toMatchObject({ ok: true, message: `${member.name} has a new temporary password.` })
    const password = (result as { password: string }).password
    expect(await staffForToken(token)).toBeNull()
    expect(await asBrowser(newBrowser(), () => signInStaff(member.email, PASSWORD))).toEqual({ ok: false, message: STAFF_SIGN_IN_FAILED })
    expect(await asBrowser(newBrowser(), () => signInStaff(member.email, password))).toMatchObject({ ok: true, staff: { mustChangePassword: true } })
    const [entry] = await db
      .select()
      .from(staffActions)
      .where(and(eq(staffActions.action, 'staff.password_reset'), eq(staffActions.entityId, member.id)))
      .orderBy(desc(staffActions.id))
    expect(entry).toMatchObject({ staffId: owner.id, detail: { sessionsEnded: 1 } })
    expect(JSON.stringify(entry)).not.toContain(password)
  })

  it('lifts the sign-in lock with a reset or a reactivation, so the person locked out signs in with the temporary password at once', async () => {
    const owner = await actor('owner')
    const member = await makeStaff('manager')
    // Five wrong passwords lock the address: even the right one is refused.
    for (let i = 0; i < 5; i += 1) await asBrowser(newBrowser(), () => signInStaff(member.email, 'not the password at all'))
    expect(await asBrowser(newBrowser(), () => signInStaff(member.email, PASSWORD))).toMatchObject({ ok: false, message: expect.stringMatching(/^Too many sign-in attempts/) })

    const reset = await resetStaffPassword(owner, { id: member.id })
    const temporary = (reset as { password: string }).password
    expect(await asBrowser(newBrowser(), () => signInStaff(member.email, temporary))).toMatchObject({ ok: true, staff: { mustChangePassword: true } })

    // The same for someone deactivated while locked out, then reactivated.
    for (let i = 0; i < 5; i += 1) await asBrowser(newBrowser(), () => signInStaff(member.email, 'not the password at all'))
    expect(await deactivateStaff(owner, { id: member.id })).toMatchObject({ ok: true })
    const back = await reactivateStaff(owner, { id: member.id })
    expect(await asBrowser(newBrowser(), () => signInStaff(member.email, (back as { password: string }).password))).toMatchObject({ ok: true })

    // A refused change lifts nothing.
    for (let i = 0; i < 5; i += 1) await asBrowser(newBrowser(), () => signInStaff(member.email, 'not the password at all'))
    const manager = await actor('manager')
    expect(await resetStaffPassword(manager, { id: member.id })).toMatchObject({ ok: false })
    expect(await asBrowser(newBrowser(), () => signInStaff(member.email, (back as { password: string }).password))).toMatchObject({
      ok: false,
      message: expect.stringMatching(/^Too many sign-in attempts/),
    })
  })

  it('refuses a malformed or unknown staff member', async () => {
    const owner = await actor('owner')
    expect(await deactivateStaff(owner, { id: 'nobody' })).toMatchObject({ ok: false, fieldErrors: { id: 'Choose a staff member.' } })
    expect(await deactivateStaff(owner, { id: '00000000-0000-4000-8000-000000000000' })).toEqual({ ok: false, message: 'This staff member could not be found. Please reload the page.' })
    expect(await changeStaffRole(owner, { id: '00000000-0000-4000-8000-000000000000', role: 'manager' })).toEqual({ ok: false, message: 'This staff member could not be found. Please reload the page.' })
  })

  it('lists staff for owners, and shows one with what they did and what was done to the account', async () => {
    const owner = await actor('owner')
    const neha = await actor('assistant')
    const list = await listStaff(owner)
    expect(list.map((s) => s.email)).toEqual(expect.arrayContaining([EMAIL.owner, EMAIL.manager, EMAIL.assistant]))
    // Active staff come first.
    const firstInactive = list.findIndex((s) => !s.active)
    if (firstInactive >= 0) expect(list.slice(firstInactive).every((s) => !s.active)).toBe(true)

    // Neha adjusts stock, then is given a new password.
    const [size] = await sizes(1)
    await db.insert(staffActions).values({ staffId: neha.id, action: 'stock.adjusted', entity: 'variant', entityId: String(size!.id), detail: { delta: 2 } })
    await db.insert(staffActions).values({ staffId: neha.id, action: 'order.packed', entity: 'order', entityId: 'SF-0396' })
    await asBrowser(newBrowser(), () => signInStaff(EMAIL.assistant, PASSWORD))

    const detail = (await getStaffMember(owner, neha.id))!
    expect(detail).toMatchObject({ name: 'Neha Kulkarni', role: 'assistant', active: true, isSelf: false, activeOwners: 1 })
    expect(detail.sessions).toBeGreaterThanOrEqual(1)
    // Sign-ins are left out of what they did; what they did names its subject.
    expect(detail.activity.map((a) => a.action)).not.toContain('staff.signed_in')
    expect(detail.activity.find((a) => a.action === 'order.packed')).toMatchObject({ subject: 'Order SF-0396' })
    expect(detail.activity.find((a) => a.action === 'stock.adjusted')?.subject).toMatch(/, size /)
    expect((await getStaffMember(owner, owner.id))!.isSelf).toBe(true)
    expect(await getStaffMember(owner, 'nobody')).toBeNull()
  })
})
