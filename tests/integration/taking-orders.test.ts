import { execFileSync } from 'node:child_process'
import { NextRequest } from 'next/server'
import { asc, and, eq } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asBrowser, jar, newBrowser, type Browser } from './setup'
import { checkPinAction } from '@/app/actions/checkout'
import { saveSettingsAction } from '@/app/actions/admin/site/settings'
import { policiesToForm, statusToForm } from '@/lib/site/settings-forms'
import { PAY_METHODS, type PayMethod } from '@/lib/pay-methods'
import type { PoliciesSettings } from '@/lib/site/settings'
import { STANDARD_HEADING, type ShopStatus } from '@/lib/site/shop-status'
import { store } from '@/theme/store'
import { proxy } from '@/proxy'
import { signInStaff } from '@/server/admin/auth'
import type { StaffRole } from '@/server/admin/permissions'
import { releaseUnpaidOrder } from '@/server/admin/orders'
import { readDocument } from '@/server/admin/site/documents'
import { adjustStock } from '@/server/admin/stock'
import { answerWaitingRequests } from '@/server/back-in-stock'
import { addToBag, getCart } from '@/server/cart'
import { getStock } from '@/server/catalog'
import { db } from '@/server/db/client'
import { notifyRequests, orders, outbox, products, rateLimitHits, siteDocuments, staff, staffActions, variants } from '@/server/db/schema'
import { applyPaymentOutcome, getOrderForViewer, placeOrder, retryPayment } from '@/server/orders'
import { readShopStatus } from '@/server/shop-status'
import { getPaymentPage } from '@/server/payment-page'
import { getPage, getSettings } from '@/server/site'
import { loadStartingContent } from '@/server/site/load'

/*
 * Whether the shop takes orders, and how they may be paid for, against a real database (Settings,
 * Shop status and Policies): the shop paused and closed, and what goes on working then.
 */

const EMAIL: Record<StaffRole, string> = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' }
const office: Partial<Record<StaffRole, Browser>> = {}

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  await db.delete(rateLimitHits)
  for (const role of ['owner', 'manager'] as const) {
    const browser = newBrowser()
    const signed = await asBrowser(browser, () => signInStaff(EMAIL[role], 'stitchford-office-2026'))
    if (!signed.ok) throw new Error(`could not sign in ${role}`)
    office[role] = browser
  }
}, 180_000)

beforeEach(async () => {
  jar.clear()
  await loadStartingContent(db, { reset: true })
})

const HOUR = 3_600_000
const address = { fullName: 'Meera Iyer', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', landmark: '', city: 'Bengaluru', stateCode: '29' }

function checkout(payment: unknown, overrides: Record<string, unknown> = {}) {
  return { mobile: '99000 12345', email: 'meera.iyer@example.in', whatsappUpdates: false, newsletter: false, address, billingSame: true, deliveryMethod: 'standard', payment, ...overrides }
}

async function variantOf(slug: string, size: string) {
  const [row] = await db.select({ id: variants.id }).from(variants).innerJoin(products, eq(products.id, variants.productId)).where(and(eq(products.slug, slug), eq(variants.size, size))).orderBy(asc(variants.id))
  return row!.id
}

const visit = (path: string, init: { method?: string; cookie?: string } = {}) =>
  proxy(new NextRequest(`https://shop.example${path}`, { method: init.method, headers: init.cookie ? { cookie: init.cookie } : {} }))

/** Sets the status as the office stores it, without the office's own checks. */
async function setStatus(status: Partial<ShopStatus>) {
  const { value } = await readDocument('settings.status')
  await db.update(siteDocuments).set({ published: { ...value, ...status } }).where(eq(siteDocuments.key, 'settings.status'))
}

async function saveStatus(role: StaffRole, change: Pick<ShopStatus, 'mode' | 'message' | 'opensAt'> & Partial<ShopStatus>) {
  const status: ShopStatus = { heading: STANDARD_HEADING, startsAt: null, ...change }
  const { info } = await readDocument('settings.status')
  const form = new FormData()
  for (const [name, value] of Object.entries({ ...statusToForm(status), group: 'status', version: String(info.version) })) form.set(name, value)
  return asBrowser(office[role]!, () => saveSettingsAction(null, form))
}

async function savePolicies(role: StaffRole, change: Partial<PoliciesSettings>) {
  const { info, value } = await readDocument('settings.policies')
  const form = new FormData()
  for (const [name, field] of Object.entries({ ...policiesToForm({ ...value, ...change }), group: 'policies', version: String(info.version) })) form.set(name, field)
  return asBrowser(office[role]!, () => saveSettingsAction(null, form))
}

/** Every way to pay, on only when named, those named first. */
const ways = (...on: PayMethod[]) => [...on.map((method) => ({ method, on: true })), ...PAY_METHODS.filter((m) => !on.includes(m)).map((method) => ({ method, on: false }))]

const orderCount = async () => (await db.select({ id: orders.id }).from(orders)).length

describe('a shop that is not taking orders', () => {
  const message = 'We are counting stock today. Please order again tomorrow.'

  it('keeps the bag, and refuses the order and a new payment with the message, reserving nothing', async () => {
    await setStatus({ mode: 'paused', message })
    expect((await addToBag(await variantOf('the-oxford-shirt', 'M'))).ok).toBe(true)
    const before = await orderCount()
    for (const payment of [{ method: 'card' }, { method: 'cod' }]) {
      expect(await placeOrder(checkout(payment))).toEqual({ ok: false, message, notTaking: true })
    }
    expect(await orderCount()).toBe(before)
    expect((await getCart()).lines).toHaveLength(1)
  })

  it('lets a payment already begun finish, and starts no other for the order', async () => {
    await addToBag(await variantOf('the-oxford-shirt', 'M'))
    const placed = await placeOrder(checkout({ method: 'card' }))
    if (!placed.ok) throw new Error(placed.message)
    await setStatus({ mode: 'closed', message })
    expect(await retryPayment(placed.orderNumber, { method: 'upi', flow: 'qr' })).toEqual({ ok: false, message, notTaking: true })
    expect((await getPaymentPage(placed.paymentId!))?.notTaking).toMatchObject({ mode: 'closed', message })
    await applyPaymentOutcome(placed.paymentId!, { kind: 'captured' })
    expect((await getOrderForViewer(placed.orderNumber))?.status).toBe('confirmed')
  })

  it('takes orders again by itself when the time comes, and counts delivery dates from then', async () => {
    await addToBag(await variantOf('the-oxford-shirt', 'M'))
    const opensAt = new Date(Date.now() + 30 * 24 * HOUR)
    const soon = await checkPinAction('560001')
    await setStatus({ mode: 'paused', message, opensAt: opensAt.toISOString() })
    expect((await checkPinAction('560001')).standardArrives).not.toBe(soon.standardArrives)
    expect((await placeOrder(checkout({ method: 'card' }))).ok).toBe(false)
    expect((await placeOrder(checkout({ method: 'card' }), opensAt)).ok).toBe(true)
  })

  it('takes orders until a planned time, and refuses them from then on', async () => {
    await addToBag(await variantOf('the-oxford-shirt', 'M'))
    const startsAt = new Date(Date.now() + 2 * HOUR)
    const closing = { mode: 'closed' as const, message, startsAt: startsAt.toISOString(), opensAt: new Date(startsAt.getTime() + 30 * 24 * HOUR).toISOString() }
    const usual = await checkPinAction('560001')
    expect(await saveStatus('manager', closing)).toMatchObject({ ok: true })
    expect(await readShopStatus()).toMatchObject({ mode: 'open', planned: 'closed' })
    expect((await visit('/')).status).toBe(200)
    expect((await checkPinAction('560001')).standardArrives).toBe(usual.standardArrives)
    expect((await placeOrder(checkout({ method: 'card' }), startsAt)).ok).toBe(false)
    expect((await placeOrder(checkout({ method: 'card' }))).ok).toBe(true)
    // Once begun, nothing has to be saved for the shop to be closed.
    await setStatus({ ...closing, startsAt: new Date(Date.now() - HOUR).toISOString() })
    expect((await readShopStatus()).mode).toBe('closed')
    // Neither time may be in the past when it is saved.
    const past = { ...closing, startsAt: new Date(Date.now() - HOUR).toISOString() }
    expect(await saveStatus('manager', past)).toMatchObject({ ok: false, fieldErrors: { startsAt: 'Choose a date and time in the future, or leave the field blank.' } })
  })

  it('tells customers that a size is in stock again only once they can order it', async () => {
    const size = await variantOf('the-oxford-shirt', 'S')
    const [arjun] = await db.select().from(staff).where(eq(staff.email, EMAIL.manager))
    const waits = (contact: string) => db.insert(notifyRequests).values({ variantId: size, contact })
    const told = async (contact: string) => (await db.select().from(outbox).where(and(eq(outbox.recipient, contact), eq(outbox.template, 'back-in-stock')))).length
    const received = () => adjustStock(arjun!, { variantId: size, reason: 'received', quantity: 5, expected: null, note: null })
    await db.update(variants).set({ stock: 0 }).where(eq(variants.id, size))
    await setStatus({ mode: 'paused', message })
    await waits('waits@example.in')
    expect(await received()).toMatchObject({ ok: true, notified: 0 })
    expect(await answerWaitingRequests()).toBe(0)
    // Another message for the closed shop opens nothing.
    expect(await saveStatus('manager', { mode: 'paused', message: 'We are counting stock until Friday.', opensAt: null })).toEqual(expect.objectContaining({ ok: true, message: expect.not.stringContaining('queued') }))
    expect(await told('waits@example.in')).toBe(0)
    expect(await saveStatus('manager', { mode: 'open', message: '', opensAt: null })).toMatchObject({ ok: true, message: expect.stringMatching(/ 1 message has been queued for a customer to say an item is in stock\.$/) })
    expect(await told('waits@example.in')).toBe(1)

    // Until a planned closing begins, the shop is open, and they are told at once.
    await setStatus({ mode: 'closed', message, startsAt: new Date(Date.now() + 2 * HOUR).toISOString() })
    await waits('soon@example.in')
    expect(await received()).toMatchObject({ ok: true, notified: 1 })
    expect(await told('soon@example.in')).toBe(1)
  })

  it('is set by managers and owners, never to open at a time already past', async () => {
    const past = await saveStatus('manager', { mode: 'paused', message, opensAt: new Date(Date.now() - HOUR).toISOString() })
    expect(past).toMatchObject({ ok: false, fieldErrors: { opensAt: 'Choose a date and time in the future, or leave the field blank.' } })
    expect((await readDocument('settings.status')).value.mode).toBe('open')
    expect(await saveStatus('manager', { mode: 'paused', message, opensAt: null })).toMatchObject({ ok: true })
    // An open shop keeps its message for next time, and no time.
    expect(await saveStatus('owner', { mode: 'open', message, opensAt: new Date(Date.now() - HOUR).toISOString() })).toMatchObject({ ok: true })
    expect((await readDocument('settings.status')).value).toEqual({ mode: 'open', heading: STANDARD_HEADING, message, startsAt: null, opensAt: null })
  })
})

describe('a closed shop', () => {
  it('answers 503 at every page but those an order already placed needs, at once, for everyone but staff', async () => {
    expect((await visit('/men/oxford-shirts')).status).toBe(200)
    expect(await saveStatus('owner', { mode: 'closed', message: 'Our online shop is closed today.', opensAt: null })).toMatchObject({ ok: true })
    for (const path of ['/', '/men/oxford-shirts', '/products/the-oxford-shirt', '/checkout', '/nothing-here']) {
      const answer = await visit(path)
      expect(answer.status, path).toBe(503)
      expect(answer.headers.get('retry-after'), path).toBe('3600')
      expect(answer.headers.get('cache-control'), path).toContain('no-store')
      expect(answer.headers.get('x-middleware-rewrite'), path).toBe('https://shop.example/closed')
    }
    for (const path of ['/track', '/checkout/pay/x', '/order/SF-0419', '/robots.txt', '/admin/sign-in']) expect((await visit(path)).status, path).toBe(200)
    // A Server Action answers for itself.
    expect((await visit('/', { method: 'POST' })).status).toBe(200)
    // Signed-in staff see the shop; a cookie that is no session does not open it.
    const name = store.storageKeys.staff
    expect((await visit('/', { cookie: `${name}=${office.manager!.jar.get(name)}` })).status).toBe(200)
    expect((await visit('/', { cookie: `${name}=made-up` })).status).toBe(503)
    expect(await saveStatus('manager', { mode: 'open', message: 'Our online shop is closed today.', opensAt: null })).toMatchObject({ ok: true })
    expect((await visit('/')).status).toBe(200)
  })
})

describe('the payment methods', () => {
  it('that are off are refused by the server and named nowhere on the shop', async () => {
    expect(await savePolicies('manager', { payMethods: ways('netbanking', 'card') })).toMatchObject({ ok: true })
    await addToBag(await variantOf('the-oxford-shirt', 'M'))
    const before = await orderCount()
    for (const [payment, name] of [
      [{ method: 'upi', flow: 'qr' }, 'UPI'],
      [{ method: 'cod' }, 'Cash on delivery'],
    ] as const) {
      const message = `${name} is currently unavailable. Please choose another payment method.`
      expect(await placeOrder(checkout(payment))).toEqual({ ok: false, message, fieldErrors: { payment: message } })
    }
    expect(await orderCount()).toBe(before)
    const { footer } = (await getSettings()).menus
    expect(footer.acceptedPayments).toEqual(store.footer.acceptedPayments.filter((mark) => mark !== 'UPI' && mark !== 'Cash on delivery'))
    expect(footer.acceptedPaymentsSentence).not.toMatch(/UPI|cash on delivery/i)
    expect(JSON.stringify(await getPage('/help/faqs'))).not.toMatch(/pay with UPI|cash on delivery\?/i)
    expect(JSON.stringify(await getPage('/help/delivery'))).not.toMatch(/cash on delivery/i)
    expect(JSON.stringify(await getPage('/about'))).toContain('You can pay by net banking or credit or debit card.')
    const placed = await placeOrder(checkout({ method: 'card' }))
    if (!placed.ok) throw new Error(placed.message)
    expect((await getPaymentPage(placed.paymentId!))?.rules.payMethods).toEqual(['netbanking', 'card'])
    expect(await retryPayment(placed.orderNumber, { method: 'upi', flow: 'qr' })).toMatchObject({ ok: false, message: /^UPI is currently unavailable/ })
  })

  it('cannot all be turned off', async () => {
    expect(await savePolicies('owner', { payMethods: ways() })).toMatchObject({ ok: false, fieldErrors: { payMethods: 'Turn on at least one payment method.' } })
  })
})

describe('cash on delivery', () => {
  it('is refused below its smallest order and at the PIN codes without it', async () => {
    expect(await savePolicies('owner', { codMinOrder: 2_000_00, codExcludedPins: [] })).toMatchObject({ ok: true })
    await addToBag(await variantOf('the-oxford-shirt', 'M'))
    expect(await placeOrder(checkout({ method: 'cod' }))).toMatchObject({ ok: false, message: 'Cash on delivery is available on orders of ₹2,000 or more. Please choose another payment method.' })
    expect(await savePolicies('owner', { codMinOrder: 0, codExcludedPins: ['56'] })).toMatchObject({ ok: true })
    expect(await placeOrder(checkout({ method: 'cod' }))).toMatchObject({ ok: false, message: 'Cash on delivery is not available for PIN code 560001. Please choose another payment method.' })
    expect(await savePolicies('owner', { codExcludedPins: ['79'] })).toMatchObject({ ok: true })
    expect(await placeOrder(checkout({ method: 'cod' }))).toMatchObject({ ok: true })
  })

  it('can take over an order whose online payment failed, with its fee, once the customer has seen the total', async () => {
    await addToBag(await variantOf('the-oxford-shirt', 'M'))
    const placed = await placeOrder(checkout({ method: 'card' }))
    if (!placed.ok) throw new Error(placed.message)
    await applyPaymentOutcome(placed.paymentId!, { kind: 'failed', reason: 'Declined by your bank' })
    const page = (await getPaymentPage(placed.paymentId!))!
    expect(page.codAtPin).toBe(true)
    expect(page.codTotals.total).toBe(page.order.total + 49_00)

    expect(await retryPayment(placed.orderNumber, { method: 'cod' }, page.order.total)).toMatchObject({ ok: false, changed: { total: page.codTotals.total } })
    expect(await retryPayment(placed.orderNumber, { method: 'cod' }, page.codTotals.total)).toMatchObject({ ok: true, next: { kind: 'complete' } })

    const order = (await getOrderForViewer(placed.orderNumber))!
    expect(order).toMatchObject({ status: 'confirmed', paymentStatus: 'cash_on_delivery', paymentMethod: 'cod', codFee: 49_00, total: page.codTotals.total, taxTotal: page.codTotals.tax, paymentDueBy: null })
    expect(order.cgst + order.sgst + order.igst).toBe(order.taxTotal)
    expect(order.payments[0]).toMatchObject({ method: 'cod', amount: order.total })
    expect((await getCart()).lines).toHaveLength(0)
    // The first payment, should the bank take it after all, is refunded rather than counted.
    await applyPaymentOutcome(placed.paymentId!, { kind: 'captured' })
    expect((await getOrderForViewer(placed.orderNumber))?.paymentStatus).toBe('cash_on_delivery')
  })
})

describe('the items of an unpaid order', () => {
  const stockOf = async (id: number) => (await db.select({ stock: variants.stock, productId: variants.productId }).from(variants).where(eq(variants.id, id)))[0]!
  const statusOf = async (number: string) => (await db.select({ status: orders.status }).from(orders).where(eq(orders.number, number)))[0]!.status
  const lapse = (number: string) => db.update(orders).set({ paymentDueBy: new Date(Date.now() - 1000) }).where(eq(orders.number, number))

  /** The last piece of a size, held by an order that is not paid. */
  async function heldLast(slug: string) {
    const id = await variantOf(slug, 'M')
    await db.update(variants).set({ stock: 1 }).where(eq(variants.id, id))
    const number = await asBrowser(newBrowser(), async () => {
      await addToBag(id)
      const placed = await placeOrder(checkout({ method: 'card' }))
      if (!placed.ok) throw new Error(placed.message)
      return placed.orderNumber
    })
    expect((await stockOf(id)).stock).toBe(0)
    return { id, number }
  }

  it('are held for the time the office sets', async () => {
    expect(await savePolicies('manager', { holdMinutes: 40 })).toMatchObject({ ok: true })
    const { number } = await heldLast('the-oxford-shirt')
    const [order] = await db.select().from(orders).where(eq(orders.number, number))
    const minutes = (order!.paymentDueBy!.getTime() - Date.now()) / 60_000
    expect(minutes).toBeGreaterThan(38)
    expect(minutes).toBeLessThanOrEqual(40)
    expect(await savePolicies('manager', { holdMinutes: 5 })).toMatchObject({ ok: false })
  })

  it('are on sale again once the time is over, as soon as a product page or a bag reads the stock', async () => {
    const page = await heldLast('the-linen-shirt')
    const { productId } = await stockOf(page.id)
    expect((await getStock(productId))[page.id]).toBe(0)
    await lapse(page.number)
    expect((await getStock(productId))[page.id]).toBe(1)
    expect(await statusOf(page.number)).toBe('cancelled')

    const bag = await heldLast('the-poplin-shirt')
    await addToBag(await variantOf('the-oxford-shirt', 'L'))
    await lapse(bag.number)
    await getCart()
    expect((await stockOf(bag.id)).stock).toBe(1)
  })

  it('can be released by managers and owners before then, once', async () => {
    const { id, number } = await heldLast('the-denim-shirt')
    const member = async (role: StaffRole) => (await db.select({ id: staff.id, role: staff.role }).from(staff).where(eq(staff.email, EMAIL[role])))[0]!
    expect(await releaseUnpaidOrder(await member('assistant'), { number })).toMatchObject({ ok: false })
    expect((await stockOf(id)).stock).toBe(0)
    const manager = await member('manager')
    expect(await releaseUnpaidOrder(manager, { number })).toEqual({ ok: true, message: `Order ${number} cancelled and its items returned to stock.` })
    expect((await stockOf(id)).stock).toBe(1)
    expect(await releaseUnpaidOrder(manager, { number })).toEqual({ ok: false, message: `Order ${number} is no longer awaiting payment. Please reload the page.` })
    expect((await stockOf(id)).stock).toBe(1)
    const audit = await db.select({ staffId: staffActions.staffId }).from(staffActions).where(and(eq(staffActions.action, 'order.released'), eq(staffActions.entityId, number)))
    expect(audit).toEqual([{ staffId: manager.id }])
  })
})
