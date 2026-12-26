import { execSync } from 'node:child_process'
import { and, eq, inArray, ne, sql } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser } from './setup'
import { actor, contact, deliver, nextAwb, orderOf, packAndShip, place, sent, setStock, stockOf, variant } from './office-orders'
import { WHOSE_ORDER } from '../whose-name'
import { guestRef } from '@/lib/admin-customers'
import { auditDetail, istDateTimeValue } from '@/lib/admin-orders'
import { asSeen } from '@/lib/admin-products'
import { EXAMPLE_ORDER_NUMBER } from '@/lib/ids'
import { formatINR } from '@/lib/money'
import { updateDetails } from '@/server/account'
import { listActions } from '@/server/admin/audit'
import { answerComplaint, recordComplaint } from '@/server/admin/complaints'
import { addCustomerNote, addOrderToCustomer, editCustomer, eraseByStaff, findOrderToAdd, setCustomerCod, withdrawConsent } from '@/server/admin/customer-changes'
import { customerFile } from '@/server/admin/customer-file'
import { customerName, customerNotesFor, exportCustomers, getCustomer, heldApart, listCustomers } from '@/server/admin/customers'
import { messagesAbout, mobilesOf, writeToCustomer } from '@/server/admin/messages'
import { findCustomer } from '@/server/admin/new-order'
import { correctOrder } from '@/server/admin/order-changes'
import { cancelOrder, getOrderDetail, listOrders } from '@/server/admin/orders'
import { bookReturn, saveRefundAccount } from '@/server/admin/return-changes'
import { addToBag } from '@/server/cart'
import { codBlocked } from '@/server/cod-blocks'
import { OWN_ADDRESS } from '@/server/customer-data'
import { db } from '@/server/db/client'
import { addresses, carts, codBlocks, complaints, customerNotes, newsletterSubscribers, notifyRequests, orderLines, orders, otpChallenges, outbox, productColours, products, rateLimitHits, reviews, sessions, users, wishlistItems } from '@/server/db/schema'
import { leaveNewsletter, subscribe } from '@/server/newsletter'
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
  if ((await stockOf(oxford)) < 2) await setStock(oxford, 5)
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

  it('calls a guest whose order goes to somebody else by the name given for billing, and finds the order by either', async () => {
    const present = { address: { ...address, fullName: 'Nikhil Menon', pin: '682001', line1: '7 Princess Street', line2: 'Fort Kochi', city: 'Kochi', stateCode: '32' }, billingSame: false, billingAddress: { ...address, fullName: 'Farida Khan' } }
    const guest = await place([{ id: oxford }], { method: 'card' }, present)
    const ref = guestRef(guest.mobile)
    expect((await sent(guest.email, 'order-confirmed'))[0]!.body).toContain('Farida')
    expect((await listCustomers({ q: guest.mobile })).rows).toMatchObject([{ id: ref, name: 'Farida Khan', city: 'Bengaluru' }])
    expect(await getCustomer(ref)).toMatchObject({ name: 'Farida Khan' })
    expect(await customerName(ref)).toBe('Farida Khan')
    for (const q of ['farida khan', 'nikhil menon']) expect((await listOrders({ q })).rows.map((r) => r.number), q).toContain(guest.number)
    // Staff take the next order for them.
    expect(await findCustomer(await actor('manager'), guest.mobile)).toMatchObject({ customer: { hasAccount: false, orders: 1, name: 'Farida Khan', address: { line1: '22 Lavelle Road', city: 'Bengaluru' } } })
  })

  it('names the customer of an order in a list as everywhere else', async () => {
    const given = WHOSE_ORDER.map(({ delivered, billed, gstin }, i) => sql`(${i}::int, ${JSON.stringify({ fullName: delivered })}::jsonb, ${JSON.stringify({ fullName: billed })}::jsonb, ${gstin ?? null}::text)`)
    const named = await db.execute(sql`select ${OWN_ADDRESS}->>'fullName' as name from (values ${sql.join(given, sql`, `)}) as orders(i, shipping_address, billing_address, gstin) order by i`)
    expect(named.map(({ name }) => name)).toEqual(WHOSE_ORDER.map((order) => order[order.own]))
  })

  it('takes little work to tell whose name an order is in: a statement the database expects to be costly is prepared for seconds first', async () => {
    const [read] = (await db.execute(sql`explain (format json) select ${OWN_ADDRESS} from orders`)) as unknown as { 'QUERY PLAN': [{ Plan: { 'Total Cost': number; 'Plan Rows': number } }] }[]
    const { 'Total Cost': cost, 'Plan Rows': rows } = read!['QUERY PLAN'][0].Plan
    expect(cost / rows).toBeLessThan(20)
  })

  it('gives an account without saved addresses the city of its own latest order, not of a present', async () => {
    const own = await place([{ id: oxford }], { method: 'cod' })
    const [user] = await db.insert(users).values({ mobile: own.mobile }).returning()
    const gift = await place([{ id: oxford }], { method: 'card' }, { address: { ...address, fullName: 'Nikhil Menon', pin: '682001', city: 'Kochi', stateCode: '32' }, billingSame: false, billingAddress: { ...address, fullName: 'Farida Khan', city: 'Mysuru', pin: '570001' } })
    await db.update(orders).set({ userId: user!.id }).where(inArray(orders.id, [own.id, gift.id]))
    expect((await listCustomers({ q: own.mobile })).rows).toMatchObject([{ kind: 'account', id: user!.id, city: 'Mysuru', orders: 2, spent: own.total + gift.total }])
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

  it('gives the city of the last order that has one: a sale at a stall has none', async () => {
    const guest = await place([{ id: oxford }], { method: 'cod' })
    const at = await orderOf(guest.number)
    const sale = { ...at, id: undefined, number: 'SF-9801', source: 'stall' as const, placedAt: new Date(), shippingAddress: { ...at.shippingAddress, line1: '', line2: '', city: '', pin: '' } }
    await db.insert(orders).values(sale)
    const city = async () => (await exportCustomers({ q: guest.mobile })).map((r) => [r.kind, r.orders, r.city])
    expect(await city()).toEqual([['guest', 2, 'Bengaluru']])
    const [user] = await db.insert(users).values({ mobile: guest.mobile, email: guest.email }).returning()
    await db.update(orders).set({ userId: user!.id }).where(eq(orders.mobile, guest.mobile))
    expect(await city()).toEqual([['account', 2, 'Bengaluru']])
  })

  it('counts every customer found, whichever page is read', async () => {
    const all = await listCustomers({ pageSize: 2 })
    expect(all.rows).toHaveLength(2)
    expect(all.total).toBeGreaterThan(2)
    expect(await listCustomers({ page: all.total, pageSize: 2 })).toEqual({ rows: [], total: all.total })
    expect(await listCustomers({ q: 'nobody.at.all@example.in' })).toEqual({ rows: [], total: 0 })
  })

  it('finds nobody for an unknown number or address', async () => {
    expect(await getCustomer('919999999999')).toBeNull()
    expect(await getCustomer('nobody')).toBeNull()
  })
})

it('counts every order of a customer with hundreds of them, as the list does', async () => {
  const first = await place([{ id: oxford }], { method: 'cod' })
  // The stall's own number, say: 229 more, one a day before it.
  await db.execute(sql`insert into orders select (jsonb_populate_record(o, jsonb_build_object('id', gen_random_uuid(), 'number', 'SF-9' || lpad(n::text, 4, '0'), 'placed_at', o.placed_at - make_interval(days => n)))).* from orders o, generate_series(1, 229) n where o.number = ${first.number}`)
  const customer = (await getCustomer(guestRef(first.mobile)))!
  expect(customer.guestOrders).toHaveLength(230)
  expect(customer.guestOrders[0]!.number).toBe(first.number)
  expect(customer.totals).toMatchObject({ orders: 230, spent: 230 * first.total })
  const { rows } = await listCustomers({ q: first.email })
  expect(rows).toMatchObject([{ orders: 230, spent: customer.totals.spent, joinedAt: customer.joinedAt }])
  await db.delete(orders).where(and(eq(orders.mobile, first.mobile), ne(orders.id, first.id)))
})

describe('an order placed without signing in', () => {
  it('is added to the account by a manager once its details are read out, and is then the customer’s own', async () => {
    const customer = await account({ emailVerifiedAt: null })
    const arjun = await actor('manager')
    const placed = await place([{ id: oxford }], { method: 'cod' }, { email: customer.email })
    const stranger = await place([{ id: oxford }], { method: 'cod' })
    const input = { customer: customer.id, number: placed.number }
    // The address on the account is not confirmed, so the shop’s own rule does not call the order hers.
    expect((await getCustomer(customer.id))!.guestOrders).toEqual([])
    expect(await addOrderToCustomer(await actor('assistant'), input)).toMatchObject({ ok: false, message: expect.stringContaining('managers') })
    expect(await findOrderToAdd(arjun, { ...input, number: placed.number.toLowerCase() })).toMatchObject({ ok: true, order: { number: placed.number, name: 'Meera Iyer', total: placed.total } })
    // As it is read out on the telephone.
    expect(await findOrderToAdd(arjun, { ...input, number: ` ${Number(placed.number.slice(3))} ` })).toMatchObject({ ok: true, order: { number: placed.number } })
    for (const [number, why] of [
      ['SF-9999', 'Order SF-9999 could not be found.'],
      ['no', `Enter an order number, for example ${EXAMPLE_ORDER_NUMBER}.`],
      [stranger.number, `Order ${stranger.number} was placed with a different mobile number and email address, so it cannot be added to this account.`],
    ] as const) {
      expect(await addOrderToCustomer(arjun, { customer: customer.id, number })).toMatchObject({ ok: false, fieldErrors: { number: why } })
    }
    expect(await addOrderToCustomer(arjun, input)).toEqual({ ok: true, message: `Order ${placed.number} added to this account.` })
    expect((await getCustomer(customer.id))!.orders.map((o) => o.number)).toEqual([placed.number])
    expect(await historyOf(customer.id)).toEqual(['customer.order_added'])
    expect(await addOrderToCustomer(arjun, input)).toMatchObject({ ok: false, fieldErrors: { number: `Order ${placed.number} is already in this account.` } })
    const other = await account()
    expect(await addOrderToCustomer(arjun, { ...input, customer: other.id })).toMatchObject({ ok: false, fieldErrors: { number: `Order ${placed.number} is in another customer’s account.` } })
  })

  it('stays out of an account when its mobile number signs in to another', async () => {
    const [one, other] = [await account({ emailVerifiedAt: null }), await account()]
    const placed = await place([{ id: oxford }], { method: 'cod' }, { email: one.email, mobile: other.typed })
    const arjun = await actor('manager')
    expect(await addOrderToCustomer(arjun, { customer: one.id, number: placed.number })).toMatchObject({ ok: false, fieldErrors: { number: expect.stringContaining('belongs to another customer’s account. Please add the order to that account instead.') } })
    expect(await addOrderToCustomer(arjun, { customer: other.id, number: placed.number })).toMatchObject({ ok: true })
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

  it('is refused from a page opened before the details were changed, which it would undo', async () => {
    const customer = await account()
    const [arjun, now] = [await actor('manager'), contact()]
    const seen = async () => {
      const { name, mobile, email } = (await getCustomer(customer.id))!
      return asSeen(name, mobile, email)
    }
    const page = { customer: customer.id, seen: await seen(), name: 'Meera Iyer', mobile: customer.typed, email: customer.email, reason: 'Requested by phone' }
    expect(await editCustomer(await actor('owner'), { ...page, mobile: now.typed })).toMatchObject({ ok: true })
    // Arjun's page still has the old number, and he corrects the name.
    const changed = { ok: false, conflict: true, message: 'These details have been changed since you opened them. Open the latest version to see the changes.' }
    expect(await editCustomer(arjun, { ...page, name: 'Meera Rao' })).toEqual(changed)
    expect(await db.select().from(users).where(eq(users.id, customer.id))).toMatchObject([{ name: 'Meera Iyer', mobile: now.mobile }])
    expect(await sent(customer.mobile, 'mobile-changed')).toHaveLength(1)
    const latest = { ...page, seen: await seen(), mobile: now.typed }
    // The customer may change them too, in their account.
    await db.update(users).set({ name: 'Meera S. Iyer' }).where(eq(users.id, customer.id))
    expect(await editCustomer(arjun, { ...latest, name: 'Meera Rao' })).toEqual(changed)
    expect(await editCustomer(arjun, { ...latest, seen: await seen(), name: 'Meera Rao' })).toMatchObject({ ok: true })
  })

  it('is not refused for an address kept in capitals', async () => {
    const who = await account({ email: `Meera.${contact().email}` })
    const { name, mobile, email } = (await getCustomer(who.id))!
    expect(await editCustomer(await actor('manager'), { customer: who.id, seen: asSeen(name, mobile, email), name: 'Meera Rao', mobile: who.typed, email, reason: 'Married name' })).toMatchObject({ ok: true })
  })

  it('at the very moment the customer saves their own details keeps both, with what the account had before', async () => {
    /** Saves the customer's name while staff, who hold the account, change `set`. */
    const together = async (who: Awaited<ReturnType<typeof account>>, set: Partial<typeof users.$inferInsert>) => {
      let saving!: ReturnType<typeof updateDetails>
      await db.transaction(async (tx) => {
        await tx.select().from(users).where(eq(users.id, who.id)).for('update')
        saving = asBrowser(who.browser, () => updateDetails({ name: 'Meera Nair' }))
        // It has read the account and waits for this change.
        await vi.waitFor(async () => {
          const [waiting] = (await db.execute(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`)) as unknown as { n: number }[]
          expect(waiting!.n).toBeGreaterThan(0)
        }, 10_000)
        await tx.update(users).set(set).where(eq(users.id, who.id))
      })
      return saving
    }
    const until = new Date().toISOString()
    const typed = await account({ emailVerifiedAt: null })
    const next = contact()
    const before = { contact: typed.email, until, signedIn: false }
    expect(await together(typed, { email: next.email, formerContacts: [before] })).toMatchObject({ ok: true })
    expect((await db.select().from(users).where(eq(users.id, typed.id)))[0]).toMatchObject({ name: 'Meera Nair', email: next.email, formerContacts: [before] })

    // A new number signs the customer out, and their page then asks them to sign in.
    const other = await account()
    const number = { contact: other.mobile, until, signedIn: true }
    const now = contact()
    expect(await together(other, { mobile: now.mobile, formerContacts: [number] })).toMatchObject({ ok: false, message: expect.stringContaining('sign in again') })
    expect((await db.select().from(users).where(eq(users.id, other.id)))[0]).toMatchObject({ name: 'Meera Iyer', mobile: now.mobile, formerContacts: [number] })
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
    expect(await db.select().from(newsletterSubscribers).where(inArray(newsletterSubscribers.email, [customer.email, now.email]))).toMatchObject([{ email: now.email, unsubscribedAt: null, source: 'footer' }])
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

describe('the newsletter of a customer whose email address staff change', () => {
  const [MAY, JUNE] = [new Date('2026-05-04T09:00:00Z'), new Date('2026-06-04T09:00:00Z')]
  const onList = async (email: string) => (await db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.email, email)))[0]
  const since = async (id: string) => (await db.select().from(users).where(eq(users.id, id)))[0]!.marketingEmailConsentAt
  const change = async (customer: Awaited<ReturnType<typeof account>>, email: string) =>
    editCustomer(await actor('manager'), { customer: customer.id, name: 'Meera Iyer', mobile: customer.typed, email, reason: 'New address' })

  it('goes along as it was given, and the address they had is not marked as unsubscribed', async () => {
    // Joined in the footer by a customer who signs in with the address, and in the account by one who only typed it.
    const signsIn = await account()
    await subscribe(db, signsIn.email, 'footer', { now: MAY })
    const typed = await account({ emailVerifiedAt: null })
    expect(await asBrowser(typed.browser, () => updateDetails({ newsletter: true }, MAY))).toMatchObject({ ok: true })
    for (const [customer, source] of [[signsIn, 'footer'], [typed, 'account']] as const) {
      const { email } = contact()
      expect(await change(customer, email)).toMatchObject({ ok: true, message: expect.not.stringContaining('newsletter') })
      expect(await onList(customer.email)).toBeUndefined()
      expect(await onList(email)).toMatchObject({ source, consentAt: MAY, unsubscribedAt: null })
      expect(await since(customer.id)).toEqual(MAY)
      expect((await getCustomer(customer.id))!.consents.newsletter).toEqual({ subscribed: true, since: MAY, source })
    }
  })

  it('never touches that of an address that joined by itself and was only typed in their account', async () => {
    const [without, joined] = [await account({ emailVerifiedAt: null }), await account({ emailVerifiedAt: null })]
    for (const customer of [without, joined]) await subscribe(db, customer.email, 'footer', { now: MAY })
    expect(await asBrowser(joined.browser, () => updateDetails({ newsletter: true }, JUNE))).toMatchObject({ ok: true })
    for (const [customer, agreed] of [[without, null], [joined, JUNE]] as const) {
      const { email } = contact()
      expect(await change(customer, email)).toMatchObject({ ok: true, message: 'Customer updated.' })
      expect(await onList(customer.email)).toMatchObject({ source: 'footer', consentAt: MAY, unsubscribedAt: null })
      expect((await onList(email)) ?? null).toEqual(agreed && { email, source: 'account', consentAt: agreed, unsubscribedAt: null })
      expect(await since(customer.id)).toEqual(agreed)
    }
  })

  it('goes off when the new address has unsubscribed, which staff are told', async () => {
    const [signsIn, typed] = [await account(), await account({ emailVerifiedAt: null })]
    for (const customer of [signsIn, typed]) {
      expect(await asBrowser(customer.browser, () => updateDetails({ newsletter: true }, MAY))).toMatchObject({ ok: true })
      const { email } = contact()
      await subscribe(db, email, 'footer', { now: MAY })
      await leaveNewsletter(db, email, JUNE)
      expect(await change(customer, email)).toMatchObject({
        ok: true,
        message: `Customer updated${customer === signsIn ? ' and signed out on all devices' : ''}. The new email address has been unsubscribed from the newsletter, so the customer no longer receives it. To subscribe it again at their request, use Newsletter, Add a subscriber.`,
      })
      expect(await onList(customer.email)).toBeUndefined()
      expect(await onList(email)).toMatchObject({ consentAt: MAY, unsubscribedAt: JUNE })
      expect(await since(customer.id)).toBeNull()
    }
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

  /** Which of these numbers and addresses it is stopped for. */
  const stopped = async (...contacts: string[]) => {
    const rows = await db.select({ contact: codBlocks.contact }).from(codBlocks).where(inArray(codBlocks.contact, contacts))
    return contacts.filter((c) => rows.some((r) => r.contact === c))
  }

  it('is lifted from every number and address it was put on, whatever the customer orders with since', async () => {
    const arjun = await actor('manager')
    // Ravi orders with the family's address, as his sister does, and later with one of his own.
    const [sister, ravi] = [contact(), contact()]
    const family = contact().email
    const page = guestRef(ravi.mobile)
    for (const who of [sister, ravi]) expect(await order({ ...who, email: family, browser: newBrowser() }, 'cod')).toMatchObject({ ok: true })
    expect(await setCustomerCod(arjun, { customer: page, offered: 'no' })).toMatchObject({ ok: true })
    expect(await stopped(ravi.mobile, family, sister.mobile)).toEqual([ravi.mobile, family])
    await place([{ id: oxford }], { method: 'card' }, { mobile: ravi.typed, email: ravi.email })
    expect(await getCustomer(page)).toMatchObject({ email: ravi.email, codBlocked: true })
    expect(await setCustomerCod(arjun, { customer: page, offered: 'yes' })).toMatchObject({ ok: true })
    expect(await stopped(ravi.mobile, family, ravi.email)).toEqual([])
    expect(await getCustomer(page)).toMatchObject({ codBlocked: false })
    expect(await order({ ...ravi, email: family, browser: newBrowser() }, 'cod')).toMatchObject({ ok: true })

    // One on an address that is his alone is seen and lifted, though his latest order carries another.
    await db.insert(codBlocks).values({ contact: ravi.email })
    expect(await getCustomer(page)).toMatchObject({ email: family, codBlocked: true })
    expect(await setCustomerCod(arjun, { customer: page, offered: 'yes' })).toMatchObject({ ok: true })
    expect(await stopped(ravi.email)).toEqual([])
  })

  it('stays for one of two customers stopped at different times who share an address, when it is lifted for the other', async () => {
    const arjun = await actor('manager')
    const [sister, ravi] = [contact(), contact()]
    const family = contact().email
    for (const who of [sister, ravi]) expect(await order({ ...who, email: family, browser: newBrowser() }, 'cod')).toMatchObject({ ok: true })
    const offer = (who: { mobile: string }, offered: 'yes' | 'no') => setCustomerCod(arjun, { customer: guestRef(who.mobile), offered })
    for (const [first, second] of [[sister, ravi], [ravi, sister]] as const) {
      // The family's address is stopped in the first one's step; the second one's lifts it, and not the first one's number.
      for (const who of [first, second]) expect(await offer(who, 'no')).toMatchObject({ ok: true })
      expect(await offer(second, 'yes')).toMatchObject({ ok: true })
      expect(await stopped(first.mobile, second.mobile, family)).toEqual([first.mobile])
      expect(await getCustomer(guestRef(second.mobile))).toMatchObject({ codBlocked: false })
      expect(await getCustomer(guestRef(first.mobile))).toMatchObject({ codBlocked: true })
      expect(await order({ ...first, email: family, browser: newBrowser() }, 'cod')).toMatchObject({ ok: false })
      expect(await order({ ...second, email: family, browser: newBrowser() }, 'cod')).toMatchObject({ ok: true })
      expect(await offer(first, 'yes')).toMatchObject({ ok: true })
      expect(await stopped(first.mobile, second.mobile, family)).toEqual([])
    }
  })

  it('stays for a friend whose number is on an order, when it is lifted for the customer who placed it', async () => {
    const arjun = await actor('manager')
    const customer = await account()
    const friend = contact()
    expect(await order({ ...friend, browser: newBrowser() }, 'cod')).toMatchObject({ ok: true })
    expect(await order({ ...customer, typed: friend.typed }, 'cod')).toMatchObject({ ok: true })
    for (const who of [customer.id, guestRef(friend.mobile)]) expect(await setCustomerCod(arjun, { customer: who, offered: 'no' })).toMatchObject({ ok: true })
    expect(await setCustomerCod(arjun, { customer: customer.id, offered: 'yes' })).toMatchObject({ ok: true })
    expect(await stopped(customer.mobile, customer.email, friend.mobile, friend.email)).toEqual([friend.mobile, friend.email])
    expect(await getCustomer(customer.id)).toMatchObject({ codBlocked: false })
    expect(await getCustomer(guestRef(friend.mobile))).toMatchObject({ codBlocked: true })
  })
})

describe('consents, notes and writing to a customer', () => {
  it('withdraws a consent at the customer’s request and never gives one', async () => {
    const customer = await account({ marketingWhatsappConsentAt: new Date(), marketingEmailConsentAt: new Date() })
    await subscribe(db, customer.email, 'footer')
    const arjun = await actor('manager')
    expect(await withdrawConsent(arjun, { customer: customer.id, which: 'newsletter' })).toMatchObject({ ok: true })
    expect(await withdrawConsent(arjun, { customer: customer.id, which: 'newsletter' })).toMatchObject({ ok: false })
    // An order placed with updates on WhatsApp, still on its way.
    const placed = await order(customer, 'cod')
    if (!placed.ok) throw new Error(placed.message)
    await db.update(orders).set({ whatsappUpdates: true }).where(eq(orders.number, placed.orderNumber))
    await db.update(users).set({ marketingWhatsappConsentAt: new Date() }).where(eq(users.id, customer.id))
    expect(await withdrawConsent(arjun, { customer: customer.id, which: 'whatsapp' })).toMatchObject({ ok: true })
    expect((await orderOf(placed.orderNumber)).whatsappUpdates).toBe(false)
    const seen = await getCustomer(customer.id)
    expect(seen?.consents.whatsappUpdates).toBeNull()
    expect(seen?.consents.newsletter).toMatchObject({ subscribed: false, unsubscribedAt: expect.any(Date) })
  })

  it('shows and ends the newsletter of the customer, never that of somebody else whose address their account only typed', async () => {
    const arjun = await actor('manager')
    const onList = async (email: string) => (await db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.email, email)))[0]
    const seen = async (customer: { id: string; mobile: string }) => ({
      page: (await getCustomer(customer.id))!.consents.newsletter,
      filtered: (await listCustomers({ q: customer.mobile, newsletter: 'yes' })).total,
    })
    // Somebody joined in the footer; the account typed that address and nothing confirmed it.
    const [without, joined] = [await account({ emailVerifiedAt: null }), await account({ emailVerifiedAt: null })]
    for (const { email } of [without, joined]) await subscribe(db, email, 'footer')
    expect(await seen(without)).toEqual({ page: { subscribed: false, unsubscribedAt: null }, filtered: 0 })
    expect(await withdrawConsent(arjun, { customer: without.id, which: 'newsletter' })).toMatchObject({ ok: false, message: 'This customer is not subscribed to the newsletter.' })
    // The other joined in their account as well: that ends, and what was joined in the footer goes on.
    expect(await asBrowser(joined.browser, () => updateDetails({ newsletter: true }))).toMatchObject({ ok: true })
    expect(await seen(joined)).toMatchObject({ page: { subscribed: true, source: 'account' }, filtered: 1 })
    expect(await withdrawConsent(arjun, { customer: joined.id, which: 'newsletter' })).toMatchObject({ ok: true })
    expect(await seen(joined)).toEqual({ page: { subscribed: false, unsubscribedAt: null }, filtered: 0 })
    for (const { email } of [without, joined]) expect(await onList(email)).toMatchObject({ source: 'footer', unsubscribedAt: null })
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

describe('a replacement sent free of charge', () => {
  it('is neither counted among a customer’s orders nor their last one', async () => {
    const customer = await account()
    const placed = await order(customer, 'cod')
    if (!placed.ok) throw new Error(placed.message)
    const bought = await orderOf(placed.orderNumber)
    await db.insert(orders).values({ ...bought, id: undefined, number: 'SF-8801', invoiceNumber: null, source: 'replacement', paymentMethod: null, total: 0, placedAt: new Date(bought.placedAt!.getTime() + 3_600_000) })
    expect((await listCustomers({ q: customer.mobile })).rows).toMatchObject([{ id: customer.id, orders: 1, lastOrderAt: bought.placedAt }])
    expect((await getOrderDetail(placed.orderNumber))!.account).toMatchObject({ id: customer.id, orders: 1 })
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

  it('says how each order was paid, a replacement sent free of charge included', async () => {
    const guest = await place([{ id: oxford }], { method: 'cod' })
    const paid = async (as: Partial<typeof orders.$inferInsert>) => {
      await db.update(orders).set(as).where(eq(orders.id, guest.id))
      return (await customerFile(guestRef(guest.mobile)))!
    }
    const { total } = await orderOf(guest.number)
    expect(await paid({ paymentMethod: 'cod' })).toContain(`${formatINR(total)}, Cash on delivery`)
    expect(await paid({ paymentMethod: 'bank' })).toContain(`${formatINR(total)}, Bank transfer`)
    const replacement = await paid({ source: 'replacement', paymentMethod: null, total: 0 })
    expect(replacement).toContain('Free of charge')
    expect(replacement).not.toContain('null')
  })

  it('has what a return keeps: the items and their reasons, where it was collected, and the account for the refund in part', async () => {
    const neha = await actor('manager')
    const guest = await place([{ id: oxford }], { method: 'cod' })
    await packAndShip(guest.number, nextAwb())
    await deliver(guest.number)
    const [line] = await db.select().from(orderLines).where(eq(orderLines.orderId, guest.id))
    const booked = await bookReturn(neha, { number: guest.number, lines: [{ orderLineId: line!.id, quantity: 1, reason: 'Too big', outcome: 'refund' }], sentBy: 'customer' })
    if (!booked.ok) throw new Error(booked.message)
    expect(await saveRefundAccount(neha, { number: booked.returnNumber!, method: 'upi', upiId: 'meera@okicici' })).toMatchObject({ ok: true })
    const page = (await customerFile(guestRef(guest.mobile)))!
    const returned = page.slice(page.indexOf('<h2>Returns</h2>'), page.indexOf('<h2>Refunds</h2>'))
    for (const words of [booked.returnNumber!, guest.number, '1 x The Oxford Shirt', 'Too big', 'Sent by you', 'UPI ID me••••@okicici']) expect(returned).toContain(words)
    expect(page).not.toContain('meera@okicici')
  })

  it('names the colour of everything in the wishlist, each on its own', async () => {
    const customer = await account()
    const colours = await db.select({ id: productColours.id, name: productColours.name, productId: products.id }).from(productColours).innerJoin(products, eq(products.id, productColours.productId)).where(eq(products.slug, 'the-oxford-shirt'))
    const colour = (name: string) => colours.find((c) => c.name === name)!
    await db.insert(wishlistItems).values([
      { userId: customer.id, productId: colours[0]!.productId, colourId: colour('White').id, size: 'M' },
      { userId: customer.id, productId: colours[0]!.productId, colourId: colour('Pink').id },
    ])
    const page = (await customerFile(customer.id))!
    const wishlist = page.slice(page.indexOf('<h2>Wishlist</h2>'), page.indexOf('<h2>Bag</h2>'))
    for (const words of ['The Oxford Shirt in White, size M', 'The Oxford Shirt in Pink<']) expect(wishlist).toContain(words)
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

/** Every message to a number or address, by what it says. */
const messagesTo = async (contact: string) => (await db.select().from(outbox).where(eq(outbox.recipient, contact))).map((m) => ({ template: m.template, text: `${m.subject ?? ''} ${m.body}` }))

/** A guest who gives a mobile number of their own and this email address, with one order delivered. */
async function delivered(email: string, newsletter = false) {
  const who = { ...contact(), email, browser: newBrowser() }
  const placed = await order(who, 'cod', newsletter)
  if (!placed.ok) throw new Error(placed.message)
  await packAndShip(placed.orderNumber, nextAwb())
  await deliver(placed.orderNumber)
  return { ...who, number: placed.orderNumber, ref: guestRef(who.mobile) }
}

describe('a number or address two customers have', () => {
  it('keeps the messages of a guest who shares an email address when the other is erased, and out of the other’s file', async () => {
    const family = contact().email
    const asha = await delivered(family)
    const ravi = await delivered(family, true)
    await db.insert(notifyRequests).values({ variantId: oxford, contact: family })
    // A number that only starts like hers is another order's.
    await db.insert(outbox).values({ channel: 'email', recipient: family, template: 'order-delivered', subject: `Order ${asha.number}7 delivered`, body: 'Delivered.' })
    const file = (await customerFile(asha.ref))!
    expect(file).toContain(asha.number)
    expect(file).not.toContain(ravi.number)
    expect(file).not.toContain(`${asha.number}7`)
    // What the address receives is not hers alone, so the file does not speak for it.
    expect(file).not.toContain('Newsletter')

    const arjun = await actor('manager')
    const about = async (number: string) => (await messagesTo(family)).filter((m) => m.text.includes(number)).length
    const his = await about(ravi.number)
    expect(his).toBeGreaterThan(1)
    expect(await eraseByStaff(arjun, { customer: asha.ref })).toMatchObject({ ok: true })
    expect(await about(ravi.number)).toBe(his)
    expect(await about(asha.number)).toBe(1)
    expect((await messagesTo(asha.mobile)).map((m) => m.template)).toEqual([])
    expect(await db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.email, family))).toHaveLength(1)
    expect(await db.select().from(notifyRequests).where(eq(notifyRequests.contact, family))).toHaveLength(1)
    expect((await getCustomer(ravi.ref))?.guestOrders.map((o) => o.number)).toEqual([ravi.number])

    // Nobody else has the address now, but he only typed it: he joined the newsletter with his order, and the rest may be another person's.
    expect(await customerFile(ravi.ref)).toContain('Newsletter')
    expect(await heldApart((await getCustomer(ravi.ref))!)).toEqual({ emailShared: false, typed: [family] })
    // Staff know that it is his: everything under it goes too.
    expect(await eraseByStaff(arjun, { customer: ravi.ref, confirmed: 'on' })).toMatchObject({ ok: true })
    expect((await messagesTo(family)).map((m) => m.template)).toEqual(['account-closed'])
    expect(await db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.email, family))).toHaveLength(0)
    expect(await db.select().from(notifyRequests).where(eq(notifyRequests.contact, family))).toHaveLength(0)
  })

  it('leaves a friend’s number alone when the account that sent them a gift is erased', async () => {
    const friend = await delivered(contact().email)
    const customer = await account()
    const gift = await order({ ...customer, typed: friend.typed }, 'cod')
    if (!gift.ok) throw new Error(gift.message)
    await packAndShip(gift.orderNumber, nextAwb())
    await deliver(gift.orderNumber)
    const arjun = await actor('manager')
    await addCustomerNote(arjun, { number: friend.ref, body: 'Refused three parcels' })
    await setCustomerCod(arjun, { customer: friend.ref, offered: 'no' })
    expect(await recordComplaint(arjun, { name: 'A friend', mobile: friend.typed, email: '', order: '', channel: 'phone', received: istDateTimeValue(new Date(Date.now() - 60_000)), words: 'The courier did not call before arriving.' })).toMatchObject({ ok: true })
    const file = (await customerFile(customer.id))!
    expect(file).toContain(gift.orderNumber)
    expect(file).not.toContain(friend.number)
    expect(file).not.toContain('did not call before arriving')

    // Her complaint is not theirs to wait for.
    expect(await eraseByStaff(arjun, { customer: customer.id })).toMatchObject({ ok: true })
    const left = (await messagesTo(friend.mobile)).map((m) => m.text)
    expect(left.some((text) => text.includes(friend.number))).toBe(true)
    expect(left.some((text) => text.includes(gift.orderNumber))).toBe(false)
    expect(await getCustomer(friend.ref)).toMatchObject({ codBlocked: true, notes: [{ body: 'Refused three parcels' }] })
    expect(await historyOf(friend.ref)).toEqual(['customer.cod_stopped', 'customer.note_added'])
  })
})

describe('a browser two customers ordered with', () => {
  it('keeps its bag for the one who has not been erased', async () => {
    const browser = newBrowser()
    const hers = { ...contact(), browser }
    const his = { ...contact(), browser }
    const first = await order(hers, 'cod')
    const second = await order(his, 'cod')
    if (!first.ok || !second.ok) throw new Error('not placed')
    for (const { orderNumber } of [first, second]) {
      await packAndShip(orderNumber, nextAwb())
      await deliver(orderNumber)
    }
    await asBrowser(browser, () => addToBag(oxford, 1))
    const sessionId = (await orderOf(second.orderNumber)).sessionId!
    const bags = async () => (await db.select().from(carts).where(eq(carts.sessionId, sessionId))).length
    const arjun = await actor('manager')
    expect(await eraseByStaff(arjun, { customer: guestRef(hers.mobile) })).toMatchObject({ ok: true })
    expect((await orderOf(first.orderNumber)).sessionId).toBeNull()
    expect(await bags()).toBe(1)
    expect(await eraseByStaff(arjun, { customer: guestRef(his.mobile) })).toMatchObject({ ok: true })
    expect(await bags()).toBe(0)
  })
})

describe('a number or address an account had before', () => {
  it('stays the account’s: its guest orders, the search and what is erased', async () => {
    const customer = await account()
    const placed = await order({ ...customer, browser: newBrowser() }, 'cod')
    if (!placed.ok) throw new Error(placed.message)
    await packAndShip(placed.orderNumber, nextAwb())
    await deliver(placed.orderNumber)
    const arjun = await actor('manager')
    const now = contact()
    expect(await editCustomer(arjun, { customer: customer.id, name: 'Meera Iyer', mobile: now.typed, email: now.email, reason: 'New number and address' })).toMatchObject({ ok: true })

    expect((await getCustomer(customer.id))!.guestOrders.map((o) => o.number)).toEqual([placed.orderNumber])
    for (const q of [customer.mobile, customer.email, now.mobile, placed.orderNumber]) expect((await listCustomers({ q })).rows.map((r) => r.id), q).toEqual([customer.id])
    // The order's page links to the number on it.
    expect((await getCustomer(guestRef(customer.mobile)))?.id).toBe(customer.id)
    const file = (await customerFile(customer.id))!
    expect(file).toContain(placed.orderNumber)
    expect(file).toContain(customer.email)

    expect(await eraseByStaff(arjun, { customer: customer.id })).toMatchObject({ ok: true })
    expect((await orderOf(placed.orderNumber)).customerErasedAt).toBeInstanceOf(Date)
    for (const was of [customer.mobile, customer.email]) expect(await messagesTo(was), was).toEqual([])
    expect((await messagesTo(now.email)).map((m) => m.template)).toEqual(['account-closed'])
    expect((await listCustomers({ q: customer.mobile })).total).toBe(0)
    expect(await getCustomer(guestRef(customer.mobile))).toBeNull()
  })

  it('is somebody else’s once they order with it', async () => {
    const customer = await account()
    const arjun = await actor('manager')
    const now = contact()
    await editCustomer(arjun, { customer: customer.id, name: 'Meera Iyer', mobile: now.typed, email: customer.email, reason: 'New number' })
    await db.insert(notifyRequests).values({ variantId: oxford, contact: customer.mobile })
    // Theirs alone, what was asked for with it is in their file.
    expect(await customerFile(customer.id)).toContain('The Oxford Shirt')
    // The number has been given to another person since.
    const next = { ...contact(), typed: customer.typed, mobile: customer.mobile, browser: newBrowser() }
    const theirs = await order(next, 'cod')
    if (!theirs.ok) throw new Error(theirs.message)
    expect((await getCustomer(customer.id))!.guestOrders).toEqual([])
    expect((await getCustomer(guestRef(customer.mobile)))).toMatchObject({ kind: 'guest', email: next.email })
    const file = await customerFile(customer.id)
    expect(file).not.toContain(theirs.orderNumber)
    expect(file).not.toContain('The Oxford Shirt')
    const before = (await messagesTo(customer.mobile)).length
    expect(await eraseByStaff(arjun, { customer: customer.id })).toMatchObject({ ok: true })
    expect((await messagesTo(customer.mobile)).length).toBe(before)
    expect((await orderOf(theirs.orderNumber)).customerErasedAt).toBeNull()
  })

  it('keeps its earlier orders with that account when another account signs in with it later', async () => {
    const customer = await account()
    const placed = await order({ ...customer, browser: newBrowser() }, 'cod')
    if (!placed.ok) throw new Error(placed.message)
    const arjun = await actor('manager')
    const now = contact()
    await editCustomer(arjun, { customer: customer.id, name: 'Meera Iyer', mobile: now.typed, email: customer.email, reason: 'New number' })
    const [next] = await db.insert(users).values({ name: 'Ravi Menon', mobile: customer.mobile }).returning()
    expect((await getCustomer(next!.id))!.guestOrders).toEqual([])
    expect((await getCustomer(customer.id))!.guestOrders.map((o) => o.number)).toEqual([placed.orderNumber])
    expect((await getCustomer(guestRef(customer.mobile)))?.id).toBe(next!.id)
  })

  it('takes the notes made on the number to the account, where the order’s page finds them', async () => {
    const customer = await account()
    const placed = await order({ ...customer, browser: newBrowser() }, 'cod')
    if (!placed.ok) throw new Error(placed.message)
    const arjun = await actor('manager')
    await db.insert(customerNotes).values({ mobile: customer.mobile, staffId: arjun.id, body: 'Prefers deliveries after 6 pm' })
    const now = contact()
    await editCustomer(arjun, { customer: customer.id, name: 'Meera Iyer', mobile: now.typed, email: customer.email, reason: 'New number' })
    expect((await getCustomer(customer.id))!.notes.map((n) => n.body)).toEqual(['Prefers deliveries after 6 pm'])
    expect((await customerNotesFor(null, customer.mobile)).map((n) => n.body)).toEqual(['Prefers deliveries after 6 pm'])
  })

  it('is kept as well when the customer changes the address in their account', async () => {
    const customer = await account({ emailVerifiedAt: null })
    const now = contact()
    await subscribe(db, customer.email, 'footer')
    await asBrowser(customer.browser, async () => {
      expect(await updateDetails({ newsletter: true })).toMatchObject({ ok: true })
      expect(await updateDetails({ email: now.email })).toMatchObject({ ok: true })
    })
    const joined = async () => (await db.select().from(newsletterSubscribers).where(inArray(newsletterSubscribers.email, [customer.email, now.email]))).map((n) => n.email).sort()
    expect(await joined()).toEqual([customer.email, now.email].sort())
    // They joined with the new address in their account. The old one joined at the foot of a page, where anybody can type it.
    expect(await heldApart((await getCustomer(customer.id))!)).toEqual({ emailShared: false, typed: [customer.email] })
    expect(await eraseByStaff(await actor('manager'), { customer: customer.id })).toMatchObject({ ok: true })
    expect(await joined()).toEqual([customer.email])
  })
})

describe('an address a customer only typed', () => {
  const RASH = 'The shirt from your stall gave me a rash.'

  /** Somebody with neither an account nor an order: their complaint and the message about it, their newsletter and a Notify me request. */
  async function stranger() {
    const { email } = contact()
    const recorded = await recordComplaint(await actor('manager'), { name: 'Leela Menon', mobile: '', email, order: '', channel: 'email', received: istDateTimeValue(new Date(Date.now() - 60_000)), words: RASH, acknowledge: 'on' })
    if (!recorded.ok) throw new Error(recorded.message)
    await subscribe(db, email, 'footer')
    await db.insert(notifyRequests).values({ variantId: oxford, contact: email })
    const held = async () => ({
      complaints: await db.$count(complaints, eq(complaints.email, email)),
      messages: (await messagesTo(email)).map((m) => m.template).filter((template) => template !== 'account-closed'),
      newsletter: await db.$count(newsletterSubscribers, eq(newsletterSubscribers.email, email)),
      requests: await db.$count(notifyRequests, eq(notifyRequests.contact, email)),
    })
    return { email, number: recorded.number!, held }
  }
  const ALL = { complaints: 1, messages: ['complaint-acknowledged'], newsletter: 1, requests: 1 }
  const clean = (file: string | null, who: { email: string; number: string }) => {
    expect(file).not.toBeNull()
    for (const theirs of [RASH, who.number, 'The Oxford Shirt', 'We have received your complaint']) expect(file).not.toContain(theirs)
    expect(file).toContain('Not included')
    expect(file).toContain(`Anything else held for ${who.email}, as this address has not been confirmed as yours. To receive it, please write to us from it.`)
  }

  it('in their account brings nothing of the person who has it: not into the file, not into what is erased', async () => {
    const leela = await stranger()
    const customer = await account({ name: 'Asha Nair', email: leela.email, emailVerifiedAt: null })
    const arjun = await actor('manager')
    clean(await customerFile(customer.id), leela)
    expect(await heldApart((await getCustomer(customer.id))!)).toEqual({ emailShared: false, typed: [leela.email] })
    // A stranger's complaint keeps nobody's account open.
    expect(await eraseByStaff(arjun, { customer: customer.id })).toMatchObject({ ok: true, message: 'Account closed and personal data erased.' })
    expect(await getCustomer(customer.id)).toBeNull()
    expect(await leela.held()).toEqual(ALL)
  })

  it('stays the other person’s once the customer has put it right', async () => {
    const leela = await stranger()
    const customer = await account({ email: leela.email, emailVerifiedAt: null })
    const right = contact().email
    await asBrowser(customer.browser, async () => expect(await updateDetails({ email: right })).toMatchObject({ ok: true }))
    const file = await customerFile(customer.id)
    expect(file).not.toContain(RASH)
    expect(file).not.toContain(leela.number)
    expect(file).toContain(`Anything else held for ${right} and ${leela.email}, as these addresses have not been confirmed as yours. To receive it, please write to us from each of them.`)
    expect(await eraseByStaff(await actor('manager'), { customer: customer.id })).toMatchObject({ ok: true })
    expect(await leela.held()).toEqual(ALL)
  })

  it('at checkout brings a guest their orders’ messages, and nothing else of that address', async () => {
    const leela = await stranger()
    const ravi = await delivered(leela.email)
    const file = await customerFile(ravi.ref)
    expect(file).toContain(`Your Stitchford order ${ravi.number} was delivered`)
    for (const theirs of [RASH, leela.number]) expect(file).not.toContain(theirs)
    const about = async () => (await messagesTo(leela.email)).filter((m) => m.text.includes(ravi.number)).length
    expect(await about()).toBeGreaterThan(1)
    expect(await eraseByStaff(await actor('manager'), { customer: ravi.ref })).toMatchObject({ ok: true })
    expect(await about()).toBe(0)
    expect(await leela.held()).toEqual(ALL)
  })

  it('or a friend’s number on an order, holds the friend’s complaint apart', async () => {
    const friend = contact()
    const customer = await account()
    const gift = await order({ ...customer, typed: friend.typed }, 'cod')
    if (!gift.ok) throw new Error(gift.message)
    await packAndShip(gift.orderNumber, nextAwb())
    await deliver(gift.orderNumber)
    const arjun = await actor('manager')
    const received = istDateTimeValue(new Date(Date.now() - 60_000))
    expect(await recordComplaint(arjun, { name: 'A friend', mobile: friend.typed, email: '', order: '', channel: 'phone', received, words: 'The courier shouted at my mother.' })).toMatchObject({ ok: true })
    // What the friend says of the gift itself is about the customer's order.
    expect(await recordComplaint(arjun, { name: 'A friend', mobile: friend.typed, email: '', order: gift.orderNumber, channel: 'phone', received, words: 'The gift arrived with a loose button.' })).toMatchObject({ ok: true })
    const file = await customerFile(customer.id)
    expect(file).toContain('loose button')
    expect(file).not.toContain('shouted at my mother')
    expect(await heldApart((await getCustomer(customer.id))!)).toMatchObject({ emailShared: false, typed: [expect.stringMatching(/^\+91 \d{5} \d{5}$/)] })
  })

  it('is theirs for what is about their account, and altogether when staff know that it is', async () => {
    const leela = await stranger()
    const customer = await account({ email: null, emailVerifiedAt: null })
    const arjun = await actor('manager')
    // Told of the change at the address itself: about the account, so it is in the file.
    expect(await editCustomer(arjun, { customer: customer.id, name: 'Leela Menon', mobile: customer.typed, email: leela.email, reason: 'Asked by phone' })).toMatchObject({ ok: true })
    const notices = (await leela.held()).messages.filter((template) => template !== 'complaint-acknowledged')
    expect(notices).toEqual(['email-changed'])

    const confirmed = await customerFile(customer.id, { confirmed: true })
    for (const theirs of [RASH, leela.number, 'The Oxford Shirt']) expect(confirmed).toContain(theirs)
    expect(confirmed).not.toContain('Not included')

    // Their own complaint is still to be answered.
    const erase = () => eraseByStaff(arjun, { customer: customer.id, confirmed: 'on' })
    expect(await erase()).toMatchObject({ ok: false, message: `Complaint ${leela.number} has not been answered. Please erase the data once it is complete.` })
    expect(await answerComplaint(arjun, { number: leela.number, answer: 'We have refunded the shirt and written to you.' })).toMatchObject({ ok: true })
    expect(await erase()).toMatchObject({ ok: true })
    // The answered complaint is kept, as the law asks; everything else has gone.
    expect(await leela.held()).toEqual({ complaints: 1, messages: [], newsletter: 0, requests: 0 })
    const [entry] = await listActions({ entity: 'customer', entityId: customer.id })
    expect(auditDetail(entry!.action, entry!.detail)).toContain('With everything held for contact details the customer had not confirmed.')
  })

  it('needs no question when nothing more is held for it', async () => {
    const customer = await account({ emailVerifiedAt: null })
    const placed = await order(customer, 'cod', true)
    if (!placed.ok) throw new Error(placed.message)
    await packAndShip(placed.orderNumber, nextAwb())
    await deliver(placed.orderNumber)
    // The newsletter they joined with the order, and its messages, are theirs for certain.
    expect(await heldApart((await getCustomer(customer.id))!)).toEqual({ emailShared: false, typed: [] })
    expect(await customerFile(customer.id)).toContain('Newsletter')
    expect(await eraseByStaff(await actor('manager'), { customer: customer.id })).toMatchObject({ ok: true })
    expect((await messagesTo(customer.email)).map((m) => m.template)).toEqual(['account-closed'])
    expect(await db.$count(newsletterSubscribers, eq(newsletterSubscribers.email, customer.email))).toBe(0)
  })
})

describe('an order placed without signing in by a customer with an account', () => {
  it('is found by its number', async () => {
    const customer = await account()
    const placed = await order({ ...customer, browser: newBrowser() }, 'cod')
    if (!placed.ok) throw new Error(placed.message)
    expect((await getCustomer(customer.id))!.guestOrders.map((o) => o.number)).toEqual([placed.orderNumber])
    expect((await listCustomers({ q: placed.orderNumber })).rows.map((r) => r.id)).toEqual([customer.id])
    // An address that signs nobody in brings no order with it.
    const typed = await account({ emailVerifiedAt: null })
    const other = await place([{ id: oxford }], { method: 'cod' })
    await db.update(orders).set({ email: typed.email }).where(eq(orders.id, other.id))
    expect((await listCustomers({ q: other.number })).rows.map((r) => r.id)).toEqual([guestRef(other.mobile)])
  })
})
