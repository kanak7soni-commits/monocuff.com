import { execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { prerender } from 'react-dom/static'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser, type Browser } from './setup'
import { checkOut, contact, place, setStock, variant, type Placed } from './office-orders'
import { wordsOf } from './page-words'
import CustomersPage from '@/app/(admin)/admin/(office)/customers/page'
import CustomerPage from '@/app/(admin)/admin/(office)/customers/[id]/page'
import OrderPage from '@/app/(admin)/admin/(office)/orders/[number]/page'
import { PaymentSection } from '@/app/(admin)/admin/(office)/orders/[number]/parts'
import OverviewPage from '@/app/(admin)/admin/(office)/page'
import ReviewScreen from '@/app/(admin)/admin/(office)/reviews/[id]/page'
import ContactPage from '@/app/(admin)/admin/(office)/settings/contact/page'
import SettingsPage from '@/app/(admin)/admin/(office)/settings/page'
import StatusPage from '@/app/(admin)/admin/(office)/settings/status/page'
import StaffPage from '@/app/(admin)/admin/(office)/staff/page'
import ClosedPreview from '@/app/(admin)/admin/(preview)/preview/closed/page'
import Closed from '@/app/(closed)/closed/page'
import { ReviewEditor } from '@/app/(shop)/account/orders/[number]/review/[line]/ReviewEditor'
import { guestRef } from '@/lib/admin-customers'
import { historyDetail } from '@/lib/admin-history'
import type { OpeningKey } from '@/lib/before-opening'
import { formatINR } from '@/lib/money'
import type { ShopStatus } from '@/lib/site/shop-status'
import { startingSettings } from '@/lib/site/starting-settings'
import { listActions } from '@/server/admin/audit'
import { subjectsOf } from '@/server/admin/audit-subjects'
import { signInStaff } from '@/server/admin/auth'
import { confirmOpening, hideOpening, openingList, openingStatus, reopenOpening, sampleContactValues, showOpening } from '@/server/admin/before-opening'
import { customerFile } from '@/server/admin/customer-file'
import { setDiscountActive } from '@/server/admin/discounts'
import { updateImage } from '@/server/admin/images'
import { createOrder } from '@/server/admin/new-order'
import { cancelOrder, getOrderDetail, releaseUnpaidOrder } from '@/server/admin/orders'
import type { StaffRole } from '@/server/admin/permissions'
import { setProductStatus, updateProductPrice } from '@/server/admin/products'
import { createRecoveryCodes } from '@/server/admin/recovery'
import { bookReturn } from '@/server/admin/return-changes'
import { getReturnDetail, markReceived } from '@/server/admin/returns'
import { clearSampleData } from '@/server/admin/sample-data'
import { saveDocument } from '@/server/admin/site/documents'
import { deactivateStaff } from '@/server/admin/staff'
import { db } from '@/server/db/client'
import { discounts, openingChecks, orderLines, orders, payments, productImages, products, rateLimitHits, reviews, siteDocuments, staff, users } from '@/server/db/schema'
import { applyPaymentOutcome } from '@/server/orders'
import { getReviewForm, submitReview } from '@/server/reviews'
import { signInAs } from '@/server/session'

/*
 * The office itself, against a real database: what each role is shown (the pages are drawn, as the
 * person signed in to them reads them), and Before you open, which follows what the shop knows and what
 * people confirm.
 */

// The pages are drawn without a browser, so nothing is mounted for a link or a button to move.
vi.mock('next/navigation', async (original) => ({ ...(await original<object>()), useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, prefetch: () => {} }) }))

const EMAIL: Record<StaffRole, string> = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' }
const PASSWORD = 'stitchford-office-2026'
const office = {} as Record<StaffRole, Browser>
const actor = {} as Record<StaffRole, { id: string; role: StaffRole }>

beforeAll(async () => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: { ...process.env }, stdio: 'pipe' })
  for (const role of ['owner', 'manager', 'assistant'] as const) {
    office[role] = newBrowser()
    expect(await asBrowser(office[role], () => signInStaff(EMAIL[role], PASSWORD))).toMatchObject({ ok: true })
    actor[role] = { id: (await db.select({ id: staff.id }).from(staff).where(eq(staff.email, EMAIL[role])))[0]!.id, role }
  }
})

beforeEach(async () => {
  await db.delete(rateLimitHits)
})

/** The words of a page, as one role reads them. */
async function pageFor(role: StaffRole, page: () => ReactNode): Promise<string> {
  return asBrowser(office[role], async () => {
    let failed: unknown
    const { prelude } = await prerender(createElement(page), { onError: (error) => void (failed ??= error) })
    const html = await new Response(prelude).text()
    if (failed) throw failed
    return html.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/g, ' ').replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  })
}

describe('the shop’s takings', () => {
  it('are on Overview for managers and owners, and an assistant’s starts at what needs attention', async () => {
    for (const role of ['owner', 'manager'] as const) {
      const words = await pageFor(role, OverviewPage)
      expect(words, role).toContain('Sales, including GST')
      expect(words, role).toContain('Last 7 days')
    }
    const words = await pageFor('assistant', OverviewPage)
    expect(words).toContain('Needs attention')
    expect(words).toContain('Orders to pack')
    expect(words).not.toMatch(/Sales|Average order value|Last 7 days/)
  })

  it('are in Customers for managers and owners alone', async () => {
    const guest = await place([{ id: (await variant('the-oxford-shirt', 'White', 'M')).id }], { method: 'cod' })
    const list = (params: Record<string, string>) => () => CustomersPage({ searchParams: Promise.resolve(params) })
    const customer = () => CustomerPage({ params: Promise.resolve({ id: guestRef(guest.mobile) }) })
    const spent = formatINR(guest.total)

    expect(await pageFor('manager', list({ q: guest.mobile }))).toContain('Spent')
    expect(await pageFor('manager', customer)).toContain(`Total spent ${spent}`)

    const seen = await pageFor('assistant', list({ q: guest.mobile }))
    expect(seen).toContain(guest.email)
    expect(seen).not.toMatch(/spent/i)
    expect(seen).not.toContain(spent)
    // Asking for it in the address says nothing either.
    expect(await pageFor('assistant', list({ q: guest.mobile, spent: '25000', sort: 'spent', dir: 'desc' }))).toContain(guest.email)
    expect(await pageFor('assistant', customer)).not.toMatch(/spent/i)
  })
})

describe('what needs attention', () => {
  const poplin = async () => (await variant('the-poplin-shirt', 'White', 'M')).id

  it('names the customer of a sale at a stall, whose order has no city, alone', async () => {
    const id = await poplin()
    await setStock(id, 5)
    const [{ price } = { price: 0 }] = await db.select({ price: products.price }).from(products).where(eq(products.slug, 'the-poplin-shirt'))
    const who = contact()
    const [rohan] = await db.insert(users).values({ mobile: who.mobile, name: 'Rohan Mehta' }).returning()
    const sale = { id: randomUUID(), source: 'stall', handedOver: true, lines: [{ variantId: id, quantity: 1 }], mobile: who.typed, email: who.email, fullName: 'Rohan Mehta', address: {}, payment: 'cash', expectedTotal: price }
    const sold = await createOrder(actor.manager, sale)
    if (!sold.ok) throw new Error(sold.message)
    const number = sold.number!
    const [line] = await db.select({ id: orderLines.id }).from(orderLines).innerJoin(orders, eq(orders.id, orderLines.orderId)).where(eq(orders.number, number))

    const booked = await bookReturn(actor.assistant, { number, lines: [{ orderLineId: line!.id, quantity: 1, reason: 'Too small', outcome: 'refund' }], sentBy: 'customer' })
    if (!booked.ok) throw new Error(booked.message)
    expect(await pageFor('assistant', OverviewPage)).toContain(`Rohan Mehta. 1 item from order ${number}.`)
    const { lines } = (await getReturnDetail(booked.returnNumber!))!
    expect(await markReceived(actor.assistant, { number: booked.returnNumber, lines: [{ id: lines[0]!.id, restock: true }] })).toMatchObject({ ok: true })
    expect(await pageFor('assistant', OverviewPage)).toContain(`Rohan Mehta. 1 item from order ${number}, received today`)

    // Their review is signed with the name alone, as they are told where they write it.
    const browser = newBrowser()
    await asBrowser(browser, () => signInAs(rohan!.id))
    const form = (await asBrowser(browser, () => getReviewForm(number, line!.id)))!
    expect(renderToStaticMarkup(createElement(ReviewEditor, { form }))).toContain('published under the name “Rohan M.”, with the colour and size you bought')
    expect(await asBrowser(browser, () => submitReview(number, line!.id, { rating: 4, title: '', body: 'Soft, and true to its size.', fit: 'true' }))).toMatchObject({ ok: true })
    expect(await pageFor('assistant', OverviewPage)).toContain('The Poplin Shirt Rohan M. Written today')
    const [review] = await db.select({ id: reviews.id }).from(reviews).where(eq(reviews.userId, rohan!.id))
    expect(await pageFor('assistant', () => ReviewScreen({ params: Promise.resolve({ id: String(review!.id) }) }))).toContain('Signed Rohan M. Customer Rohan Mehta')
    const file = (await customerFile(rohan!.id))!
    for (const written of ['Rohan Mehta\nMaharashtra\nMobile', 'Rohan M.</td>']) expect(file).toContain(written)
  })

  it('says why money received is due back: its order had been placed already, or had been cancelled unpaid', async () => {
    const order = (number: string) => pageFor('manager', () => OrderPage({ params: Promise.resolve({ number }) }))
    const dialogs = async (number: string) => wordsOf(await PaymentSection({ detail: (await getOrderDetail(number))!, role: 'manager', now: new Date() }))
    /** A UPI request the customer approves only after the order has been placed another way. */
    const upiAfter = async ({ id, total }: Placed) => {
      const [request] = await db
        .insert(payments)
        .values({ orderId: id, provider: 'test', method: 'upi', amount: total, status: 'cancelled', upiId: 'meera@okicici', events: [{ at: new Date().toISOString(), type: 'created' }] })
        .returning()
      await applyPaymentOutcome(request!.id, { kind: 'captured' })
    }

    const twice = await place([{ id: await poplin() }])
    await upiAfter(twice)
    const inCash = await place([{ id: await poplin() }], { method: 'cod' })
    await upiAfter(inCash)
    const cancelledSince = await place([{ id: await poplin() }], { method: 'cod' })
    expect(await cancelOrder(actor.manager, { number: cancelledSince.number, reason: 'customer' })).toMatchObject({ ok: true })
    await upiAfter(cancelledSince)
    const neverPlaced = await checkOut([{ id: await poplin() }])
    expect(await releaseUnpaidOrder(actor.manager, { number: neverPlaced.number })).toMatchObject({ ok: true })
    await applyPaymentOutcome(neverPlaced.paymentId, { kind: 'captured' })

    const overview = await pageFor('manager', OverviewPage)
    for (const [paid, why] of [
      [twice, 'for an order already placed'],
      [inCash, 'for an order already placed'],
      [cancelledSince, 'for an order already placed'],
      [neverPlaced, 'after the order was cancelled'],
    ] as const) {
      expect(overview).toContain(`Order ${paid.number} Payment received ${why}. Refund due since`)
      expect(await order(paid.number)).toContain(`This payment was received ${why}. ${formatINR(paid.total)} is due to the customer.`)
      expect(await dialogs(paid.number)).toContain(`Refund this payment\nReceived ${why}.\n`)
    }
    // The reasons offered are true of it too: "Order cancelled" once it is, "Duplicate payment" once it had been placed without this one.
    const reasons = async (number: string) => (await dialogs(number)).split('\n').filter((words) => ['Duplicate payment', 'Order cancelled', 'Other reason'].includes(words))
    expect(await reasons(twice.number)).toEqual(['Duplicate payment', 'Other reason'])
    expect(await reasons(cancelledSince.number)).toEqual(['Duplicate payment', 'Order cancelled', 'Other reason'])
    expect(await reasons(neverPlaced.number)).toEqual(['Order cancelled', 'Other reason'])

    // Cancelling the order records both refunds, each with its own reason.
    expect(await cancelOrder(actor.manager, { number: twice.number, reason: 'customer' })).toMatchObject({ ok: true })
    const page = await order(twice.number)
    for (const why of ['order cancelled', 'payment received for an order already placed']) expect(page).toContain(`by Arjun Shah (${why}). Not yet paid.`)
  })
})

describe('Before you open', () => {
  const line = async (key: OpeningKey) => (await openingList())?.find((l) => l.key === key)
  const done = async (key: OpeningKey) => (await line(key))!.done

  it('is on Overview for managers and owners, and never for an assistant', async () => {
    const owner = await pageFor('owner', OverviewPage)
    expect(owner).toContain('Before you open')
    expect(owner).toContain('Your GST registration number.')
    expect(owner).toContain('This is correct (Legal name)')
    expect(owner).toContain('Hide this list')
    const manager = await pageFor('manager', OverviewPage)
    expect(manager).toContain('Before you open')
    // What only an owner can do is said once over the group, and has no button.
    expect(manager).toContain('Only owners can change these.')
    expect(manager).not.toMatch(/Hide this list|\(Legal name\)/)
    expect(manager).toContain('Mark as checked (Holidays)')
    expect(await pageFor('assistant', OverviewPage)).not.toContain('Before you open')
    expect(await pageFor('assistant', SettingsPage)).not.toContain('Before you open')
  })

  it('takes a company detail off the list once it is no longer the starting one, and marks the others Sample', async () => {
    expect(await done('legal-name')).toBe(false)
    expect(await pageFor('owner', ContactPage)).toContain('Some of these details are samples.')
    const samples = await sampleContactValues()
    expect(samples).toMatchObject({ legalName: startingSettings.contact.legalName, gstin: startingSettings.contact.gstin })

    const saved = await saveDocument(actor.owner, 'settings.contact', { ...startingSettings.contact, legalName: 'Asha Clothing Private Limited' }, 1, { publish: true })
    expect(saved).toMatchObject({ ok: true })
    expect(await line('legal-name')).toMatchObject({ done: true, text: null, confirmed: null })
    expect(await done('gstin')).toBe(false)
  })

  it('follows the starting catalogue: what is changed, taken off the shop or no longer on sale at an invented price', async () => {
    const count = async () => Number((await line('products'))!.text?.match(/^\d+/)?.[0] ?? 0)
    const before = await count()
    expect(before).toBeGreaterThan(5)
    expect(await setProductStatus(actor.owner, 'the-oxford-shirt', 'archived')).toMatchObject({ ok: true })
    expect(await count()).toBe(before - 1)

    // A photograph described by the owner makes the product theirs; a new price alone does not.
    const [picture] = await db.select({ id: productImages.id, role: productImages.role, colourId: productImages.colourId, caption: productImages.caption }).from(productImages).innerJoin(products, eq(products.id, productImages.productId)).where(eq(products.slug, 'the-poplin-shirt')).limit(1)
    expect(await updateProductPrice(actor.owner, 'the-poplin-shirt', { price: 1_199_00, salePrice: null })).toMatchObject({ ok: true })
    expect(await count()).toBe(before - 1)
    expect(await updateImage(actor.owner, 'the-poplin-shirt', picture!.id, { role: picture!.role, colourId: picture!.colourId, caption: picture!.caption, alt: 'Our poplin shirt, buttoned', place: undefined })).toMatchObject({ ok: true })
    expect(await count()).toBe(before - 2)

    expect(await line('starting-sale')).toMatchObject({ done: false, href: '/admin/products/the-chambray-shirt' })
    expect(await updateProductPrice(actor.owner, 'the-chambray-shirt', { price: 1_049_00, salePrice: null })).toMatchObject({ ok: true })
    expect(await line('starting-sale')).toBeUndefined()
  })

  it('follows the starting discounts and the sample orders', async () => {
    expect((await line('discounts'))!.text).toContain('the code WELCOME10')
    for (const { id } of await db.select({ id: discounts.id }).from(discounts)) expect(await setDiscountActive(actor.owner, id, false)).toMatchObject({ ok: true })
    expect(await done('discounts')).toBe(true)

    expect((await line('sample-orders'))!.text).toMatch(/^Clear the \d+ orders and 2 customers supplied as samples/)
    expect(await clearSampleData(actor.owner)).toMatchObject({ ok: true })
    expect(await done('sample-orders')).toBe(true)
  })

  it('asks for a second way in until the owner has recovery codes, and names the sample accounts still in use', async () => {
    // The page of the staff advises the same, and no longer than it is needed.
    expect(await done('second-way-in')).toBe(false)
    expect(await pageFor('owner', StaffPage)).toContain('There is one owner. Add a second, or create recovery codes')
    expect(await asBrowser(office.owner, () => createRecoveryCodes(PASSWORD))).toMatchObject({ ok: true })
    expect(await done('second-way-in')).toBe(true)
    expect(await pageFor('owner', StaffPage)).not.toContain('There is one owner')

    expect((await line('sample-staff'))!.text).toContain('arjun@stitchford.com, neha@stitchford.com and priya@stitchford.com')
    expect(await deactivateStaff(actor.owner, { id: actor.assistant.id })).toMatchObject({ ok: true })
    expect((await line('sample-staff'))!.text).not.toContain('neha@stitchford.com')
  })

  it('keeps who confirmed what by hand, lets only those who may do a line confirm it, and writes it in History', async () => {
    expect(await confirmOpening(actor.manager, 'couriers')).toMatchObject({ ok: true })
    expect(await line('couriers')).toMatchObject({ done: true, confirmed: { by: 'Arjun Shah' } })
    expect(await confirmOpening(actor.manager, 'gstin')).toEqual({ ok: false, message: 'Only owners can do this.' })
    expect(await confirmOpening(actor.assistant, 'couriers')).toMatchObject({ ok: false })
    // Only the shop itself can show that emails are sent.
    expect(await confirmOpening(actor.owner, 'emails')).toMatchObject({ ok: false })
    expect(await confirmOpening(actor.owner, 'list')).toMatchObject({ ok: false })

    // Confirmed as its own, a detail is no longer marked Sample.
    expect(await confirmOpening(actor.owner, 'gstin')).toMatchObject({ ok: true, message: 'GSTIN confirmed.' })
    expect(await confirmOpening(actor.owner, 'gstin')).toMatchObject({ ok: true })
    expect(await sampleContactValues()).not.toHaveProperty('gstin')
    expect(await reopenOpening(actor.owner, 'gstin')).toMatchObject({ ok: true })
    expect(await done('gstin')).toBe(false)
    expect(await sampleContactValues()).toHaveProperty('gstin')

    const entries = (await listActions({ entity: 'site', entityId: 'opening' })).reverse()
    expect(entries.map((entry) => [entry.label, historyDetail(entry.entity, entry.action, entry.detail), entry.staff.name])).toEqual([
      ['Confirmed', 'Couriers and tracking.', 'Arjun Shah'],
      ['Confirmed', 'GSTIN.', 'Priya Nair'],
      ['Confirmation withdrawn', 'GSTIN.', 'Priya Nair'],
    ])
    expect((await subjectsOf(entries.slice(0, 1)))[0]).toEqual({ name: 'Before you open', href: '/admin/settings#opening' })
  })

  it('is hidden by an owner alone, and shown again from Settings', async () => {
    const { left } = await openingStatus()
    expect(left).toBeGreaterThan(5)
    expect(await hideOpening(actor.manager)).toEqual({ ok: false, message: 'Only owners can do this.' })
    expect(await hideOpening(actor.owner)).toMatchObject({ ok: true })
    expect(await openingList()).toBeNull()
    expect(await pageFor('owner', OverviewPage)).not.toContain('Before you open')
    const settings = await pageFor('owner', SettingsPage)
    expect(settings).toMatch(new RegExp(`${left} steps to complete\\. The list was hidden today at .* by Priya Nair\\.`))
    expect(settings).toContain('Show the list on Overview')
    expect(await pageFor('manager', SettingsPage)).not.toContain('Show the list on Overview')

    expect(await showOpening(actor.owner)).toMatchObject({ ok: true })
    expect(await openingStatus()).toEqual({ left, hidden: null })
    expect(await pageFor('owner', OverviewPage)).toContain('Before you open')
    // What was confirmed is still confirmed.
    expect(await db.select({ key: openingChecks.key }).from(openingChecks)).toEqual([{ key: 'couriers' }])
  })
})

describe('the page of a closed shop', () => {
  const from = '2099-12-26T15:30:00.000Z'
  const until = '2099-12-28T04:30:00.000Z'
  const opens = 'We will be open from Monday 28 December at 10 am.'
  const keep = (status: Partial<ShopStatus>) => db.update(siteDocuments).set({ published: { ...startingSettings.status, ...status } }).where(eq(siteDocuments.key, 'settings.status'))
  afterEach(async () => {
    await keep({})
  })

  it('says when the shop opens from its first minute, though the status kept from before a planned closing still says open', async () => {
    await keep({ mode: 'closed', heading: 'Closed for Diwali', startsAt: from, opensAt: until })
    const page = await pageFor('owner', Closed)
    expect(page).toContain('Closed for Diwali')
    expect(page).toContain(opens)
  })

  it('is previewed with what is typed, to the last of its 300 characters, and what is saved for what cannot be kept', async () => {
    const saved = 'We are closed for the festival and will be back shortly.'
    await keep({ message: saved })
    const preview = (typed: Record<string, string>) => pageFor('owner', () => createElement(ClosedPreview, { searchParams: Promise.resolve(typed) }))
    const long = `${'We are getting ready for you. '.repeat(9)}See you soon.`
    const page = await preview({ heading: 'Opening soon', message: long, opensAt: '2099-12-28T10:00' })
    for (const words of ['Opening soon', long, opens]) expect(page).toContain(words)
    // A message still too short is not shown, and the heading typed above it is.
    const early = await preview({ heading: 'Opening soon', message: 'We', opensAt: '' })
    expect(early).toContain('Opening soon')
    expect(early).toContain(saved)
    expect(early).not.toContain('We will be open from')
  })

  it('is not offered the last closing’s dates again once the shop has opened by itself', async () => {
    await keep({ mode: 'closed', startsAt: '2026-10-01T04:30:00.000Z', opensAt: '2026-10-02T04:30:00.000Z' })
    const html = await asBrowser(office.owner, async () => new Response((await prerender(createElement(StatusPage))).prelude).text())
    expect(html).toMatch(/value="open"[^>]*checked|checked[^>]*value="open"/)
    expect(html).not.toContain('2026-10-0')
  })
})
