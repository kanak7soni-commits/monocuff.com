import { execSync } from 'node:child_process'
import { eq } from 'drizzle-orm'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asBrowser, jar, newBrowser } from './setup'
import { actor, auditOf, contact, deliver, nextAwb, orderOf, packAndShip, place, sent, setStock, stockOf, variant, type Placed } from './office-orders'
import { ReturnProgress } from '@/app/(shop)/account/ReturnProgress'
import { istDateValue } from '@/lib/admin-orders'
import { STARTING_PACKING } from '@/lib/return-terms'
import { returnAddress } from '@/lib/site/parcels'
import type { PoliciesSettings } from '@/lib/site/settings'
import { policiesFromForm, policiesToForm } from '@/lib/site/settings-forms'
import { listAccountReturns } from '@/server/account'
import { overviewWork } from '@/server/admin/overview'
import { bookReturn, changePickup, customerSends, getBookable, sendNewSize } from '@/server/admin/return-changes'
import { accountMark, getReturnDetail, listReturns, markReceived, refundReturn, reimburseCourier, returnQueueCounts } from '@/server/admin/returns'
import { readDocument, saveDocument } from '@/server/admin/site/documents'
import { addToBag } from '@/server/cart'
import { db } from '@/server/db/client'
import { orderLines, orders, rateLimitHits, refunds, returnLines, returns, users } from '@/server/db/schema'
import { placeOrder } from '@/server/orders'
import { getReturnable, giveRefundAccount, requestReturn } from '@/server/returns'
import { signInAs } from '@/server/session'
import { getSettings } from '@/server/site'

/*
 * How items come back, as the owner sets it in Settings, Policies: collected by the courier at the
 * door, or sent by the customer. An order keeps what it was promised; the customer's request, the
 * messages, the account and the office follow it.
 */

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
})
beforeEach(async () => {
  jar.clear()
  await db.delete(rateLimitHits)
})

/** Saves Settings, Policies as the owner's form does, with some values changed. */
async function savePolicies(change: Partial<PoliciesSettings>) {
  const document = await readDocument('settings.policies')
  const value = policiesFromForm(policiesToForm({ ...(document.published as PoliciesSettings), ...change }))
  const saved = await saveDocument(await actor('owner'), 'settings.policies', value, document.info.version, { publish: true })
  if (!saved.ok) throw new Error(saved.message)
}
const promises = async (selfShipCap: number) => ({ ...((await readDocument('settings.policies')).published as PoliciesSettings).promises, selfShipCap })
const collected = async () => savePolicies({ returnsBy: 'pickup', returnFee: 0, promises: await promises(500_00) })
const sentByCustomers = async (selfShipCap = 300_00) => savePolicies({ returnsBy: 'customer', promises: await promises(selfShipCap) })

const linen = (size: string) => variant('the-linen-shirt', 'White', size)

async function delivered(lines: { id: number; quantity?: number }[], payment?: Record<string, unknown>): Promise<Placed> {
  const order = await place(lines, payment)
  await packAndShip(order.number, nextAwb())
  await deliver(order.number)
  return order
}

const infoOf = (order: Placed) => asBrowser(order.browser, async () => (await getReturnable(order.number))!)

/** A return the customer asks for, of everything in the order. */
async function asked(order: Placed, { reason = 'Too big', exchangeSize, pickupDate, refundAccount }: { reason?: string; exchangeSize?: string; pickupDate?: string; refundAccount?: Record<string, string> } = {}) {
  const info = await infoOf(order)
  return asBrowser(order.browser, () =>
    requestReturn({
      orderNumber: order.number,
      lines: info.lines.map((l) => ({ orderLineId: l.orderLineId, quantity: l.quantity, reason, ...(exchangeSize ? { resolution: 'exchange', exchangeSize } : { resolution: 'refund' }) })),
      pickupDate,
      refundTo: 'original',
      refundAccount,
    }),
  )
}
async function returned(...args: Parameters<typeof asked>): Promise<string> {
  const result = await asked(...args)
  if (!result.ok) throw new Error(result.message)
  return result.returnNumber
}

const retOf = async (number: string) => (await db.select().from(returns).where(eq(returns.number, number)))[0]!
const linesOf = async (number: string) => db.select().from(returnLines).where(eq(returnLines.returnId, (await retOf(number)).id)).orderBy(returnLines.id)

/** Gives the order an account and signs its customer in. */
async function withAccount(order: Placed): Promise<Placed> {
  const [user] = await db.insert(users).values({ mobile: order.mobile, email: order.email }).returning()
  await db.update(orders).set({ userId: user!.id }).where(eq(orders.id, order.id))
  await asBrowser(order.browser, () => signInAs(user!.id))
  return order
}

/** The order's latest return in the customer's account, and what the page says of it. */
const progressOf = (order: Placed) =>
  asBrowser(order.browser, async () => {
    const ret = (await listAccountReturns())[0]!
    return { ret, words: renderToStaticMarkup(await ReturnProgress({ ret })).replace(/<[^>]+>/g, '') }
  })

describe('a return the customer sends', () => {
  afterEach(collected)

  it('is what an order placed from then on is promised, and every order keeps its own promise', async () => {
    const before = await delivered([{ id: (await linen('M')).id }])
    await sentByCustomers()
    const repaid = await delivered([{ id: (await linen('M')).id }])
    await sentByCustomers(0)
    const unpaid = await delivered([{ id: (await linen('M')).id }])
    expect(await Promise.all([before, repaid, unpaid].map(async (o) => (await orderOf(o.number)).returnCourierCap))).toEqual([null, 300_00, 0])

    // The order placed before still has its pickup, whatever the shop does now; the others have none to choose.
    expect(await infoOf(before)).toMatchObject({ terms: { by: 'pickup', fee: 0 }, exchangeAt: 'pickup', pickupDates: [expect.any(String), expect.any(String), expect.any(String)] })
    await collected()
    expect(await infoOf(repaid)).toMatchObject({ terms: { by: 'customer', courierCap: 300_00 }, exchangeAt: 'after', pickupDates: [] })
    expect(await infoOf(unpaid)).toMatchObject({ terms: { by: 'customer', courierCap: 0 }, pickupDates: [] })

    // Each order's messages said what it was promised.
    const confirmed = async (order: Placed) => (await sent(order.email, 'order-confirmed'))[0]!.body
    expect(await confirmed(before)).toContain('Both are free, with doorstep pickup.')
    expect(await confirmed(repaid)).toContain('You will need to send the parcel to us by tracked courier, and we will reimburse the courier charge, up to ₹300.')
    expect(await confirmed(unpaid)).toContain('You will need to send the parcel to us by tracked courier, at your own cost.')
    for (const order of [repaid, unpaid]) expect(await confirmed(order)).not.toMatch(/pickup|free returns/i)
  })

  it('is requested without a date, and says where the parcel goes in the message, the account and the office', async () => {
    await sentByCustomers()
    const order = await withAccount(await delivered([{ id: (await linen('M')).id }]))
    const queues = await returnQueueCounts()
    const result = await asked(order)
    expect(result).toMatchObject({ ok: true, pickup: null })
    const number = result.ok ? result.returnNumber : ''
    expect(await retOf(number)).toMatchObject({ status: 'pickup_scheduled', sentBy: 'customer', pickupDate: null, exchangeAt: 'after', carrier: null, refundAmount: 1_199_00 })

    const settings = await getSettings()
    const charge = `Please email a photograph of the courier receipt to ${settings.contact.clientServices.email}, and we will reimburse the courier charge, up to ₹300.`
    const [message] = await sent(order.email, 'return-scheduled')
    expect(message!.body).toContain(`Please send your parcel by tracked courier to ${returnAddress(settings)}, with the return number inside the parcel.`)
    expect(message!.body).toContain(charge)
    expect(message!.body).not.toMatch(/pickup|collect/i)

    const { ret, words } = await progressOf(order)
    expect(ret).toMatchObject({ sentBy: 'customer', pickupDate: null, courierCharge: { cap: 300_00, fault: false }, courierPaid: null })
    expect(words).toContain(`Please send the Linen Shirt by tracked courier to ${returnAddress(settings)}, with return number ${number} inside the parcel.`)
    expect(words).toContain(charge)
    expect(words).not.toMatch(/pickup/i)

    // The office waits for the parcel: it is to receive, and never among the pickups.
    const found = async (status: 'awaiting_parcel' | 'to_receive' | 'pickup_scheduled') => (await listReturns({ q: number, status })).total
    expect([await found('awaiting_parcel'), await found('to_receive'), await found('pickup_scheduled')]).toEqual([1, 1, 0])
    expect(await returnQueueCounts()).toEqual({ ...queues, toReceive: queues.toReceive + 1 })
    const work = await overviewWork(100)
    expect(work.toReceive.rows.map((r) => r.number)).toContain(number)
    expect(work.toPickUp.rows.map((r) => r.number)).not.toContain(number)
    expect(await getReturnDetail(number)).toMatchObject({ courierCharge: { cap: 300_00, fault: false } })
  })

  it('can still be collected when staff book the courier, and sent when the order was promised a pickup', async () => {
    await sentByCustomers()
    const [neha, order] = [await actor('assistant'), await delivered([{ id: (await linen('M')).id }])]
    const page = (await getBookable(order.number))!
    expect(page).toMatchObject({ terms: { by: 'customer' } })
    const number = await returned(order)
    const day = page.pickupDates[0]!
    expect(await changePickup(neha, { number, pickupDate: day, ...addressFields(await retOf(number)) })).toMatchObject({ ok: true })
    expect(await retOf(number)).toMatchObject({ sentBy: 'pickup', pickupDate: day })

    await collected()
    const promised = await delivered([{ id: (await linen('M')).id }])
    const [bought] = await db.select().from(orderLines).where(eq(orderLines.orderId, promised.id))
    const booked = await bookReturn(neha, { number: promised.number, lines: [{ orderLineId: bought!.id, quantity: 1, reason: 'Too big', outcome: 'refund' }], sentBy: 'customer' })
    expect(booked).toMatchObject({ ok: true })
    // The order kept no amount, so the customer is told what the shop repays now.
    expect((await sent(promised.email, 'return-scheduled'))[0]!.body).toContain('we will reimburse the courier charge, up to ₹500.')
  })

  it('is repaid the courier in full when the fault is ours, whatever the limit', async () => {
    await sentByCustomers(0)
    const [neha, arjun, order] = [await actor('assistant'), await actor('manager'), await delivered([{ id: (await linen('M')).id }])]
    const number = await returned(order, { reason: 'Arrived damaged' })
    expect((await sent(order.email, 'return-scheduled'))[0]!.body).toContain('and we will reimburse the courier charge in full.')
    await markReceived(neha, { number, lines: [{ id: (await linesOf(number))[0]!.id, restock: false }] })
    const refund = { number, amount: '1199', method: 'original', courierPaid: 'on', courierAmount: '640', courierReference: 'UTR880011' }
    expect(await refundReturn(arjun, refund)).toMatchObject({ ok: true })
    expect(await retOf(number)).toMatchObject({ status: 'refunded', courierPaid: 640_00, courierPaidReference: 'UTR880011' })
  })

  it('has its courier charge recorded by itself for an exchange, once and up to what the customer was told', async () => {
    await sentByCustomers()
    const [neha, arjun, order] = [await actor('assistant'), await actor('manager'), await withAccount(await delivered([{ id: (await linen('M')).id }]))]
    await setStock((await linen('L')).id, 3)
    const number = await returned(order, { exchangeSize: 'L' })
    const paid = { number, courierAmount: '250', courierReference: 'UTR880022' }
    // Not before the parcel is here.
    expect(await reimburseCourier(arjun, paid)).toMatchObject({ ok: false, message: expect.stringContaining('cannot be recorded here') })
    await markReceived(neha, { number, lines: [{ id: (await linesOf(number))[0]!.id, restock: true }] })
    expect(await sendNewSize(neha, { number, carrier: 'Delhivery', awb: nextAwb(), sentOn: istDateValue(new Date()) })).toMatchObject({ ok: true })
    expect(await retOf(number)).toMatchObject({ status: 'exchanged' })

    // What the shop promises now makes no difference to an order placed before.
    await sentByCustomers(900_00)
    expect(await reimburseCourier(neha, paid)).toMatchObject({ ok: false })
    expect(await reimburseCourier(arjun, { ...paid, courierReference: '' })).toMatchObject({ ok: false, fieldErrors: { courierReference: expect.stringContaining('UTR') } })
    expect(await reimburseCourier(arjun, { ...paid, courierAmount: '301' })).toMatchObject({ ok: false, fieldErrors: { courierAmount: 'Enter an amount of up to ₹300, the maximum promised to the customer.' } })
    expect(await reimburseCourier(arjun, paid)).toMatchObject({ ok: true, message: `Courier charge of ₹250 recorded for return ${number}.` })
    expect(await reimburseCourier(arjun, paid)).toMatchObject({ ok: false, message: 'The courier charge has already been reimbursed for this return.' })
    expect((await auditOf(number, 'return'))[0]).toBe('return.courier_paid')
    expect((await progressOf(order)).words).toContain('We have reimbursed your courier charge of ₹250')
  })

  it('stops checkout once when the pickup it showed is no longer offered', async () => {
    const who = contact()
    const line = await linen('M')
    if ((await stockOf(line.id)) < 2) await setStock(line.id, 2)
    const order = (shown: 'pickup' | 'customer') =>
      placeOrder({
        mobile: who.typed,
        email: who.email,
        whatsappUpdates: false,
        newsletter: false,
        address: { fullName: 'Meera Iyer', pin: '560001', line1: '22 Lavelle Road', line2: 'Shanthala Nagar', landmark: '', city: 'Bengaluru', stateCode: '29' },
        billingSame: true,
        deliveryMethod: 'standard',
        payment: { method: 'cod' },
        expected: { lines: [{ variantId: line.id, quantity: 1 }], total: 1_248_00, returnFee: 0, returnsBy: shown },
      })
    await addToBag(line.id, 1)
    await sentByCustomers()
    expect(await order('pickup')).toMatchObject({ ok: false, message: expect.stringMatching(/^Returns are now sent to us by tracked courier, as doorstep pickup is no longer available\. You have not been charged\./) })
    expect(await order('customer')).toMatchObject({ ok: true })
  })
})

describe('the first pickup day and the packing instructions', () => {
  afterEach(() => savePolicies({ firstPickupDay: 1, packing: STARTING_PACKING }))

  it('move the three days offered to customers, and the one staff start with, who may still choose an earlier one', async () => {
    const order = await delivered([{ id: (await linen('M')).id }])
    const soon = (await infoOf(order)).pickupDates
    await savePolicies({ firstPickupDay: 3 })
    const later = (await infoOf(order)).pickupDates
    expect(later).toHaveLength(3)
    expect(later[0]).toBe(soon[2])
    const page = (await getBookable(order.number))!
    expect(page.firstPickup).toBe(later[0])
    expect(page.pickupDates.slice(0, 3)).toEqual(soon)
    // The day the page offered before the change is refused, and staff can still book it.
    expect(await asked(order, { pickupDate: soon[0] })).toMatchObject({ ok: false, message: expect.stringContaining('no longer available') })
    const number = await returned(order, { pickupDate: later[1] })
    expect(await changePickup(await actor('assistant'), { number, pickupDate: soon[0], ...addressFields(await retOf(number)) })).toMatchObject({ ok: true })
    expect((await retOf(number)).pickupDate).toBe(soon[0])
  })

  it('are sent with the return as the owner wrote them, or not at all', async () => {
    await savePolicies({ packing: 'Please fold each item into a strong bag.' })
    const first = await delivered([{ id: (await linen('M')).id }])
    await returned(first, { pickupDate: (await infoOf(first)).pickupDates[0] })
    const [message] = await sent(first.email, 'return-scheduled')
    expect(message!.body).toContain('Please fold each item into a strong bag. We will check the items')
    expect(message!.body).not.toContain('original bag')
    await savePolicies({ packing: '' })
    const second = await delivered([{ id: (await linen('M')).id }])
    await returned(second, { pickupDate: (await infoOf(second)).pickupDates[0] })
    expect((await sent(second.email, 'return-scheduled'))[0]!.body).toMatch(/and 6 pm\. We will check the items/)
  })
})

describe('the account for a refund, given online', () => {
  const upi = { method: 'upi', upiId: 'meera.iyer@okaxis' }
  const bank = { method: 'bank', accountName: 'Meera Iyer', accountNumber: '1234 5678 9012', ifsc: 'hdfc0000123' }
  const inCash = async () => withAccount(await delivered([{ id: (await linen('M')).id }], { method: 'cod' }))

  it('is asked for an order paid in cash, checked, and kept with the return for the office’s refund', async () => {
    const order = await inCash()
    const info = await infoOf(order)
    expect(info.needsAccount).toBe(true)
    const pickupDate = info.pickupDates[0]
    expect(await asked(order, { pickupDate, refundAccount: { method: 'upi', upiId: 'meera' } })).toMatchObject({ ok: false, fieldErrors: { upiId: 'Enter your UPI ID, for example name@okicici.' } })
    const number = await returned(order, { pickupDate, refundAccount: bank })
    const kept = { kind: 'bank', accountName: 'Meera Iyer', accountNumber: '123456789012', ifsc: 'HDFC0000123' }
    expect((await retOf(number)).refundAccount).toEqual(kept)
    expect((await getReturnDetail(number))!.ret.refundAccount).toEqual(kept)
    const { ret, words } = await progressOf(order)
    expect(ret.takesAccount).toBe(true)
    expect(words).toContain('to your bank account ending 9012')
    expect(words).toContain('Refund creditedWithin 5 to 7 working days')
    expect(words).toContain('Change refund account')
    expect(words).not.toMatch(/We will call you|123456789012/)
    for (const message of await sent(order.email, 'return-scheduled')) expect(message.body).not.toContain('123456789012')
  })

  it('can be left for a call, then given and changed in the account until the refund is paid', async () => {
    const order = await inCash()
    const number = await returned(order, { pickupDate: (await infoOf(order)).pickupDates[0] })
    expect((await retOf(number)).refundAccount).toBeNull()
    expect((await progressOf(order)).words).toMatch(/We will call you on \+91 [\d ]+ for your account details\. You can also enter them here\./)
    expect((await progressOf(order)).words).toContain('Refund creditedWithin 3 working days for UPI and within 5 to 7 working days for bank accounts')
    const give = (raw: unknown, who = order) => asBrowser(who.browser, () => giveRefundAccount(raw))
    expect(await give({ returnNumber: number, ...bank, ifsc: 'HDFC' })).toMatchObject({ ok: false, fieldErrors: { ifsc: expect.any(String) } })
    // Only the order's own customer.
    expect(await give({ returnNumber: number, ...upi }, await inCash())).toMatchObject({ ok: false, message: expect.stringContaining('could not find this return') })
    expect(await asBrowser(newBrowser(), () => giveRefundAccount({ returnNumber: number, ...upi }))).toMatchObject({ ok: false, message: expect.stringContaining('sign in') })
    expect((await retOf(number)).refundAccount).toBeNull()

    expect(await give({ returnNumber: number, ...bank })).toEqual({ ok: true, message: 'Saved. Your refund will be sent to bank account •••• 9012, HDFC0000123.' })
    const seen = accountMark((await retOf(number)).refundAccount!)
    expect(await give({ returnNumber: number, ...upi })).toMatchObject({ ok: true })
    const { history } = (await getReturnDetail(number))!
    expect(history.filter((entry) => entry.action === 'return.account_saved').map((entry) => entry.staff.name)).toEqual(['the customer', 'the customer'])
    expect(JSON.stringify(history)).not.toContain('meera.iyer@')

    // Staff who have the first account before them are stopped; the account paid is the one now kept.
    const [neha, arjun] = [await actor('assistant'), await actor('manager')]
    await customerSends(neha, { number, carrier: 'DTDC', awb: 'D7654321' })
    await markReceived(neha, { number, lines: [{ id: (await linesOf(number))[0]!.id, restock: true }] })
    expect((await sent(order.email, 'return-received'))[0]!.body).toContain('to UPI ID me••••@okaxis within 3 working days, and notify you')
    const pay = { number, amount: '1199', method: 'saved', reference: 'UTR990011' }
    for (const account of [seen, undefined]) expect(await refundReturn(arjun, { ...pay, account })).toMatchObject({ ok: false, message: expect.stringContaining('has changed the account') })
    expect(await refundReturn(arjun, { ...pay, account: accountMark((await retOf(number)).refundAccount!) })).toMatchObject({ ok: true })
    expect(await db.select().from(refunds).where(eq(refunds.returnId, (await retOf(number)).id))).toEqual([expect.objectContaining({ method: 'upi', payee: { kind: 'upi', upiId: upi.upiId }, status: 'processed' })])
    expect(await give({ returnNumber: number, ...bank })).toMatchObject({ ok: false, message: expect.stringContaining('can no longer be changed') })
    expect((await progressOf(order)).words).not.toContain('refund account')
  })

  it('is not asked for an order whose refund goes back the way it was paid, nor kept if sent', async () => {
    const order = await withAccount(await delivered([{ id: (await linen('M')).id }]))
    const info = await infoOf(order)
    expect(info.needsAccount).toBe(false)
    const number = await returned(order, { pickupDate: info.pickupDates[0], refundAccount: upi })
    expect((await retOf(number)).refundAccount).toBeNull()
    expect((await progressOf(order)).ret.takesAccount).toBe(false)
    expect(await asBrowser(order.browser, () => giveRefundAccount({ returnNumber: number, ...upi }))).toMatchObject({ ok: false })
  })
})

/** The pickup's address as the office's form sends it back. */
function addressFields(ret: Awaited<ReturnType<typeof retOf>>) {
  const { fullName, line1, line2, landmark, city, stateCode, pin, mobile } = ret.pickupAddress
  return { fullName, line1, line2: line2 ?? '', landmark: landmark ?? '', city, stateCode, pin, mobile }
}
