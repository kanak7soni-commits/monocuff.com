import { execSync } from 'node:child_process'
import { eq, inArray } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asBrowser, newBrowser } from './setup'
import { actor, contact, deliver, nextAwb, orderOf, packAndShip, place, sent, variant } from './office-orders'
import { guestRef } from '@/lib/admin-customers'
import { auditDetail } from '@/lib/admin-orders'
import { listActions } from '@/server/admin/audit'
import { addCustomerNote, editCustomer, eraseByStaff, setCustomerCod, withdrawConsent } from '@/server/admin/customer-changes'
import { customerFile } from '@/server/admin/customer-file'
import { customerNotesFor, exportCustomers, getCustomer, listCustomers } from '@/server/admin/customers'
import { messagesAbout, mobilesOf, writeToCustomer } from '@/server/admin/messages'
import { correctOrder } from '@/server/admin/order-changes'
import { cancelOrder } from '@/server/admin/orders'
import { addToBag } from '@/server/cart'
import { codBlocked } from '@/server/cod-blocks'
import { db } from '@/server/db/client'
import { addresses, carts, codBlocks, customerNotes, newsletterSubscribers, notifyRequests, orderLines, orders, otpChallenges, outbox, products, rateLimitHits, reviews, sessions, users, wishlistItems } from '@/server/db/schema'
import { subscribe } from '@/server/newsletter'
import { placeOrder } from '@/server/orders'
import { recountReviews } from '@/server/reviews'
import { signInAs } from '@/server/session'

/* What staff see and change about customers (Shop, Customers), and erasing a customer's data. */

let oxford: number
beforeAll(async () => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
  oxford = (await variant('the-oxford-shirt', 'White', 'M')).id
})
beforeEach(async () => {
  await db.delete(rateLimitHits)
})

/** A customer with an account, signed in on a browser of their own; the number and the address both sign them in. */
async function account(extra: Partial<typeof users.$inferInsert> = {}) {
  const who = contact()
  const [user] = await db.insert(users).values({ name: 'Meera Iyer', email: who.email, emailVerifiedAt: new Date(), mobile: who.mobile, ...extra }).returning()
  const browser = newBrowser()
  await asBrowser(browser, () => signInAs(user!.id))
  return { id: user!.id, ...who, browser }
}

const address = { fullName: 'Meera Iyer', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', landmark: '', city: 'Bengaluru', stateCode: '29' }
/** Tries to order one shirt in a customer's own browser. */
async function order(who: { typed: string; email: string; browser: ReturnType<typeof newBrowser> }, method: 'cod' | 'card', newsletter = false) {
  return asBrowser(who.browser, async () => {
    await addToBag(oxford, 1)
    return placeOrder({ mobile: who.typed, email: who.email, whatsappUpdates: false, newsletter, address, billingSame: true, deliveryMethod: 'standard', payment: { method } })
  })
}
const historyOf = async (id: string) => (await listActions({ entity: 'customer', entityId: id })).map((a) => a.action)

describe('the list', () => {
  it('holds accounts and guests, a guest once for each mobile number, found the way staff look for them', async () => {
    const guest = await place([{ id: oxford }], { method: 'cod' })
    const { rows } = await listCustomers({ q: guest.mobile })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ kind: 'guest', id: guestRef(guest.mobile), name: 'Meera Iyer', email: guest.email, orders: 1, spent: guest.total, city: 'Bengaluru' })
    expect((await listCustomers({ q: guest.number })).rows.map((r) => r.id)).toEqual([guestRef(guest.mobile)])
    expect((await listCustomers({ q: guest.email, kind: 'account' })).total).toBe(0)
    // Once the number has an account, the guest's order is on the account's page.
    const [user] = await db.insert(users).values({ mobile: guest.mobile, email: guest.email }).returning()
    const after = await listCustomers({ q: guest.mobile })
    expect(after.rows.map((r) => [r.kind, r.id])).toEqual([['account', user!.id]])
    expect((await getCustomer(guestRef(guest.mobile)))?.id).toBe(user!.id)
    expect((await getCustomer(user!.id))?.guestOrders.map((o) => o.number)).toEqual([guest.number])
  })

  it('narrows by orders, amount spent, last order and newsletter, and downloads what is shown', async () => {
    const guest = await place([{ id: oxford }], { method: 'cod' })
    await subscribe(db, guest.email, 'checkout')
    const only = (filter: object) => listCustomers({ q: guest.mobile, ...filter }).then((r) => r.total)
    expect(await only({ orders: '1' })).toBe(1)
    expect(await only({ orders: '2' })).toBe(0)
    expect(await only({ spent: '1000' })).toBe(1)
    expect(await only({ spent: '25000' })).toBe(0)
    expect(await only({ last: '30' })).toBe(1)
    expect(await only({ last: 'over-180' })).toBe(0)
    expect(await only({ newsletter: 'yes' })).toBe(1)
    expect(await only({ newsletter: 'no' })).toBe(0)
    expect((await exportCustomers({ q: guest.mobile })).map((r) => r.email)).toEqual([guest.email])
    expect((await listCustomers({ sort: { key: 'last', dir: 'asc' } })).total).toBeGreaterThan(2)
  })

  it('finds nobody for an unknown number or address', async () => {
    expect(await getCustomer('919999999999')).toBeNull()
    expect(await getCustomer('nobody')).toBeNull()
  })
})

describe('editing a customer', () => {
  it('needs a manager, a reason, and details no other account has', async () => {
    const customer = await account()
    const other = await account()
    const details = { customer: customer.id, name: 'Meera Rao', mobile: customer.typed, email: customer.email, reason: 'Asked by telephone' }
    expect(await editCustomer(await actor('assistant'), details)).toMatchObject({ ok: false, message: expect.stringContaining('managers') })
    const arjun = await actor('manager')
    expect(await editCustomer(arjun, { ...details, reason: '' })).toMatchObject({ ok: false, fieldErrors: { reason: 'Enter the reason for the change.' } })
    expect(await editCustomer(arjun, { ...details, mobile: other.typed })).toMatchObject({ ok: false, fieldErrors: { mobile: 'This mobile number belongs to another account.' } })
    expect(await editCustomer(arjun, { ...details, email: other.email.toUpperCase() })).toMatchObject({ ok: false, fieldErrors: { email: 'This email address belongs to another account.' } })
    expect(await editCustomer(arjun, { ...details, mobile: '' })).toMatchObject({ ok: false, fieldErrors: { mobile: 'Enter the mobile number. The customer uses it to sign in.' } })
    expect(await editCustomer(arjun, { ...details, email: '' })).toMatchObject({ ok: false, fieldErrors: { email: 'Enter the email address. The customer uses it to sign in.' } })
    expect(await editCustomer(arjun, { ...details, name: 'Meera Iyer' })).toMatchObject({ ok: false, message: 'No details have been changed.' })
    expect(await editCustomer(arjun, details)).toMatchObject({ ok: true })
    // The name alone signs nobody out and tells nobody.
    expect(await db.select().from(sessions).where(eq(sessions.userId, customer.id))).toHaveLength(1)
    expect(await sent(customer.mobile, 'mobile-changed')).toHaveLength(0)
  })

  it('tells both numbers of a new mobile, signs the customer out, and keeps their choices', async () => {
    const customer = await account()
    const arjun = await actor('manager')
    await setCustomerCod(arjun, { customer: customer.id, offered: 'no' })
    await subscribe(db, customer.email, 'footer')
    const now = contact()
    expect(await editCustomer(arjun, { customer: customer.id, name: 'Meera Iyer', mobile: now.typed, email: now.email, reason: 'New number and address' })).toMatchObject({ ok: true })
    expect(await db.select().from(users).where(eq(users.id, customer.id))).toMatchObject([{ mobile: now.mobile, email: now.email }])
    expect(await db.select().from(sessions).where(eq(sessions.userId, customer.id))).toHaveLength(0)
    expect(await sent(customer.mobile, 'mobile-changed')).toHaveLength(1)
    expect(await sent(now.mobile, 'mobile-changed')).toHaveLength(1)
    expect(await sent(customer.email, 'email-changed')).toHaveLength(1)
    expect(await sent(now.email, 'email-changed')).toHaveLength(1)
    expect(await codBlocked([now.mobile])).toBe(true)
    expect(await codBlocked([customer.mobile])).toBe(false)
    const list = await db.select().from(newsletterSubscribers).where(inArray(newsletterSubscribers.email, [customer.email, now.email]))
    expect(list.find((s) => s.email === customer.email)?.unsubscribedAt).toBeInstanceOf(Date)
    expect(list.find((s) => s.email === now.email)).toMatchObject({ unsubscribedAt: null, source: 'footer' })
    const [entry] = await listActions({ entity: 'customer', entityId: customer.id })
    expect(JSON.stringify(entry!.detail)).not.toContain(now.mobile.slice(3))
    expect(entry!.detail).toMatchObject({ changed: ['mobile', 'email'], reason: 'New number and address' })
  })
})

describe('an email address on an account', () => {
  it('that signs the customer in is changed like the mobile number: signed out, both addresses told, the old codes gone', async () => {
    const customer = await account({ mobile: null })
    const arjun = await actor('manager')
    const now = contact()
    await db.insert(otpChallenges).values({ email: customer.email, codeHash: 'x', expiresAt: new Date(Date.now() + 60_000) })
    const details = { customer: customer.id, name: 'Meera Iyer', mobile: '', email: now.email, reason: 'New address' }
    expect(await editCustomer(arjun, details)).toMatchObject({ ok: true, message: 'Customer updated and signed out on all devices.' })
    expect(await db.select().from(users).where(eq(users.id, customer.id))).toMatchObject([{ mobile: null, email: now.email, emailVerifiedAt: expect.any(Date) }])
    expect(await db.select().from(sessions).where(eq(sessions.userId, customer.id))).toHaveLength(0)
    expect(await db.select().from(otpChallenges).where(eq(otpChallenges.email, customer.email))).toHaveLength(0)
    expect((await sent(now.email, 'email-changed'))[0]!.body).toContain('Please use it to sign in.')
    // A number added to the account: nothing was changed, so the message says it was added.
    expect(await editCustomer(arjun, { ...details, mobile: now.typed })).toMatchObject({ ok: true })
    expect((await sent(now.email, 'mobile-changed'))[0]).toMatchObject({ subject: 'A mobile number has been added to your account' })
  })

  it('that was only typed signs no one in: it may be left out, may be another customer’s, and brings nobody’s orders with it', async () => {
    const customer = await account({ emailVerifiedAt: null })
    const other = await account()
    const arjun = await actor('manager')
    const details = { customer: customer.id, name: 'Meera Iyer', mobile: customer.typed, email: other.email, reason: 'Shares an address' }
    expect(await editCustomer(arjun, details)).toMatchObject({ ok: true, message: 'Customer updated.' })
    expect(await db.select().from(users).where(eq(users.id, customer.id))).toMatchObject([{ email: other.email, emailVerifiedAt: null }])
    expect(await db.select().from(sessions).where(eq(sessions.userId, customer.id))).toHaveLength(1)

    // A guest order confirmed to that address is the other customer's, who signs in with it.
    const guest = await place([{ id: oxford }], { method: 'cod' })
    await db.update(orders).set({ email: other.email }).where(eq(orders.number, guest.number))
    expect((await getCustomer(customer.id))!.guestOrders).toEqual([])
    expect((await getCustomer(other.id))!.guestOrders.map((o) => o.number)).toEqual([guest.number])
    expect(await customerFile(customer.id)).not.toContain(guest.number)
    await subscribe(db, other.email, 'footer')
    expect(await eraseByStaff(arjun, { customer: customer.id })).toMatchObject({ ok: true })
    expect(await db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.email, other.email))).toHaveLength(1)
    // Told where they sign in as well as at the address they typed.
    expect(await sent(customer.mobile, 'account-closed')).toHaveLength(1)
    expect((await orderOf(guest.number)).customerErasedAt).toBeNull()
  })
})

describe('no cash on delivery for a customer', () => {
  it('is refused at checkout for their number, signed in or not, while other ways stay open', async () => {
    const customer = await account()
    const arjun = await actor('manager')
    expect(await setCustomerCod(await actor('assistant'), { customer: customer.id, offered: 'no' })).toMatchObject({ ok: false })
    expect(await setCustomerCod(arjun, { customer: customer.id, offered: 'no' })).toMatchObject({ ok: true })
    expect((await getCustomer(customer.id))?.codBlocked).toBe(true)
    expect(await order(customer, 'cod')).toMatchObject({ ok: false })
    // Another number typed while signed in does not get round it, nor does ordering as a guest.
    expect(await order({ ...customer, ...{ typed: contact().typed } }, 'cod')).toMatchObject({ ok: false })
    expect(await order({ ...customer, browser: newBrowser() }, 'cod')).toMatchObject({ ok: false })
    expect(await order(customer, 'card')).toMatchObject({ ok: true })
    expect(await setCustomerCod(arjun, { customer: customer.id, offered: 'yes' })).toMatchObject({ ok: true })
    expect(await order({ ...customer, browser: newBrowser() }, 'cod')).toMatchObject({ ok: true })
    expect(await historyOf(customer.id)).toEqual(['customer.cod_allowed', 'customer.cod_stopped'])
  })
})

describe('consents, notes and writing to a customer', () => {
  it('withdraws a consent at the customer’s request and never gives one', async () => {
    const customer = await account({ marketingWhatsappConsentAt: new Date(), marketingEmailConsentAt: new Date() })
    await subscribe(db, customer.email, 'footer')
    const arjun = await actor('manager')
    expect(await withdrawConsent(arjun, { customer: customer.id, which: 'newsletter' })).toMatchObject({ ok: true })
    expect(await withdrawConsent(arjun, { customer: customer.id, which: 'newsletter' })).toMatchObject({ ok: false })
    expect(await withdrawConsent(arjun, { customer: customer.id, which: 'whatsapp' })).toMatchObject({ ok: true })
    const seen = await getCustomer(customer.id)
    expect(seen?.consents.whatsappUpdates).toBeNull()
    expect(seen?.consents.newsletter).toMatchObject({ subscribed: false, unsubscribedAt: expect.any(Date) })
  })

  it('shows a note on the customer beside each of their orders', async () => {
    const guest = await place([{ id: oxford }], { method: 'cod' })
    const neha = await actor('assistant')
    expect(await addCustomerNote(neha, { number: guestRef(guest.mobile), body: ' ' })).toMatchObject({ ok: false, fieldErrors: { body: 'Enter a note.' } })
    expect(await addCustomerNote(neha, { number: guestRef(guest.mobile), body: 'Prefers calls after 6 pm.' })).toMatchObject({ ok: true })
    expect((await customerNotesFor(null, guest.mobile)).map((n) => n.body)).toEqual(['Prefers calls after 6 pm.'])
    expect((await getCustomer(guestRef(guest.mobile)))?.notes).toHaveLength(1)
  })

  it('queues an email in staff’s own words, listed with the order it is about', async () => {
    const guest = await place([{ id: oxford }], { method: 'cod' })
    const neha = await actor('assistant')
    expect(await writeToCustomer(neha, { about: 'order', ref: guest.number, subject: '', body: 'x' })).toMatchObject({ ok: false, fieldErrors: { subject: 'Enter a subject.', body: 'Enter a message.' } })
    expect(await writeToCustomer(neha, { about: 'order', ref: guest.number, subject: 'Your delivery', body: 'Please confirm the flat number.' })).toMatchObject({ ok: true, message: 'Email queued.' })
    const [email] = await sent(guest.email, 'written')
    expect(email).toMatchObject({ channel: 'email', subject: `Your delivery (${guest.number})`, body: expect.stringContaining('Please confirm the flat number.') })
    expect((await messagesAbout(guest.number, [guest.email, guest.mobile])).map((m) => m.template)).toContain('written')
    expect(await writeToCustomer(neha, { about: 'order', ref: 'SF-9999', subject: 'Hello there', body: 'Hello' })).toMatchObject({ ok: false })
    expect((await mobilesOf([guest.email])).get(guest.email)).toBe(guest.mobile)
  })
})

describe('a customer’s data', () => {
  it('is one file with their orders, reviews and messages, without notes or sign-in codes', async () => {
    const guest = await place([{ id: oxford }], { method: 'cod' })
    await addCustomerNote(await actor('assistant'), { number: guestRef(guest.mobile), body: 'Internal remark' })
    await db.insert(outbox).values({ channel: 'sms', recipient: guest.mobile, template: 'sign-in-code', body: 'Your code is 424242' })
    const page = (await customerFile(guestRef(guest.mobile)))!
    expect(page).toContain(guest.number)
    expect(page).toContain('22 Lavelle Road')
    expect(page).not.toContain('Internal remark')
    expect(page).not.toContain('424242')
    expect(await customerFile('919999999999')).toBeNull()
  })

  it('is erased with the account: the orders stay, everything else goes, and the product is rated again', async () => {
    const customer = await account()
    const placed = await order(customer, 'cod', true)
    if (!placed.ok) throw new Error(placed.message)
    const number = placed.orderNumber
    const [line] = await db.select().from(orderLines).where(eq(orderLines.orderId, (await orderOf(number)).id))
    const productId = line!.productId!
    const [before] = await db.select({ count: products.reviewCount }).from(products).where(eq(products.id, productId))
    const arjun = await actor('manager')

    expect(await eraseByStaff(await actor('assistant'), { customer: customer.id })).toMatchObject({ ok: false })
    expect(await eraseByStaff(arjun, { customer: customer.id })).toMatchObject({ ok: false, message: expect.stringContaining(`Order ${number} is still in progress.`) })
    await packAndShip(number, nextAwb())
    await deliver(number)

    await db.insert(addresses).values({ userId: customer.id, ...address, mobile: customer.mobile, isDefault: true })
    await db.insert(wishlistItems).values({ userId: customer.id, productId, size: null })
    await db.insert(notifyRequests).values({ variantId: oxford, contact: customer.email })
    await db.insert(reviews).values({ productId, userId: customer.id, orderLineId: line!.id, rating: 5, title: 'Good', body: 'A good fabric.', name: 'Meera', city: 'Bengaluru', sizeLabel: 'Size M', colourName: 'White', status: 'published' })
    await db.transaction((tx) => recountReviews(tx, productId))
    await addCustomerNote(arjun, { number: customer.id, body: 'A note' })
    await setCustomerCod(arjun, { customer: customer.id, offered: 'no' })
    await asBrowser(customer.browser, () => addToBag(oxford, 1))

    expect(await eraseByStaff(arjun, { customer: customer.id })).toMatchObject({ ok: true })
    expect(await getCustomer(customer.id)).toBeNull()
    const kept = await orderOf(number)
    expect(kept).toMatchObject({ userId: null, sessionId: null, customerErasedAt: expect.any(Date) })
    expect(kept.shippingAddress.fullName).toBe('Meera Iyer')
    expect((await listCustomers({ q: customer.mobile })).total).toBe(0)
    expect(await db.select().from(addresses).where(eq(addresses.userId, customer.id))).toHaveLength(0)
    expect(await db.select().from(carts).where(eq(carts.userId, customer.id))).toHaveLength(0)
    expect(await db.select().from(notifyRequests).where(eq(notifyRequests.contact, customer.email))).toHaveLength(0)
    expect(await db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.email, customer.email))).toHaveLength(0)
    expect(await db.select().from(customerNotes).where(eq(customerNotes.userId, customer.id))).toHaveLength(0)
    expect(await db.select().from(codBlocks).where(inArray(codBlocks.contact, [customer.mobile, customer.email]))).toHaveLength(0)
    expect(await db.select().from(reviews).where(eq(reviews.orderLineId, line!.id))).toHaveLength(0)
    expect(await db.select({ count: products.reviewCount }).from(products).where(eq(products.id, productId))).toEqual([before])
    // Only the last message is left.
    expect((await db.select().from(outbox).where(inArray(outbox.recipient, [customer.email, customer.mobile]))).map((m) => m.template)).toEqual(['account-closed'])
    const [entry] = await listActions({ entity: 'customer', entityId: customer.id })
    expect(entry!.action).toBe('customer.erased')
    expect(JSON.stringify(entry!.detail)).not.toContain(customer.email)
  })

  it('is erased for a guest found by number, whose number History then hides, and never touches another account', async () => {
    const family = await account()
    // A guest order with the guest's number and the family member's email address.
    const guest = await place([{ id: oxford }], { method: 'cod' })
    await db.update(orders).set({ email: family.email }).where(eq(orders.number, guest.number))
    // The email address is an account's, so this order is on the account's page and the guest is not listed apart.
    expect((await listCustomers({ q: guest.mobile })).rows.map((r) => r.id)).toEqual([])
    const arjun = await actor('manager')
    await addCustomerNote(arjun, { number: guestRef(guest.mobile), body: 'Rang twice' })
    const placed = await orderOf(guest.number)
    expect(await correctOrder(arjun, { number: guest.number, ...address, line1: '24 Residency Road', mobile: guest.mobile, email: family.email, billingName: '', gstin: '', arrives: placed.estimatedDelivery })).toMatchObject({ ok: true })
    expect(JSON.stringify(await listActions({ entity: 'order', entityId: guest.number }))).toContain('24 Residency Road')
    expect(await cancelOrder(arjun, { number: guest.number, reason: 'customer' })).toMatchObject({ ok: true })
    expect(await eraseByStaff(arjun, { customer: guestRef(guest.mobile) })).toMatchObject({ ok: true })
    expect((await orderOf(guest.number)).customerErasedAt).toBeInstanceOf(Date)
    expect(await db.select().from(users).where(eq(users.id, family.id))).toHaveLength(1)
    expect(await listActions({ entity: 'customer', entityId: guestRef(guest.mobile) })).toEqual([])
    expect(await getCustomer(guestRef(guest.mobile))).toBeNull()
    // History still says that the address was corrected, without either address.
    const corrected = (await listActions({ entity: 'order', entityId: guest.number })).find((a) => a.action === 'order.details_changed')!
    expect(corrected.detail).toMatchObject({ changes: [{ field: 'Address' }] })
    expect(auditDetail(corrected.action, corrected.detail)).toBe('Address changed.')
  })
})
