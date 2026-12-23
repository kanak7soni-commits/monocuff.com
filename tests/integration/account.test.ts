import { execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asBrowser, jar, newBrowser } from './setup'
import { db } from '@/server/db/client'
import { addresses, newsletterSubscribers, orders, outbox, returns, users } from '@/server/db/schema'
import {
  deleteAddress,
  getAccountDetails,
  listAccountReturns,
  listAddresses,
  ordersInAnotherAccount,
  paymentsForOrders,
  saveAddress,
  setDefaultAddress,
  updateDetails,
  type AccountDetails,
} from '@/server/account'
import { listOrdersForUser } from '@/server/orders'
import { privatePathVerdict } from '@/server/private-paths'
import { formatWeekdayDate } from '@/lib/dates'
import { FORM_KEY } from '@/lib/form-key'
import { MAX_ADDRESSES } from '@/lib/order-limits'
import { getBookable } from '@/server/admin/return-changes'
import { subscribe } from '@/server/newsletter'
import { getReturnable, requestReturn, returnsCloseOn } from '@/server/returns'
import { requireViewer, signInAs } from '@/server/session'
import { NOT_FOUND_MESSAGE, normaliseOrderNumber, TRACK_LIMIT, trackOrder } from '@/server/track'

const env = { ...process.env }

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env, stdio: 'pipe' })
})

beforeEach(() => jar.clear())

async function userId(mobile: string) {
  const [user] = await db.select().from(users).where(eq(users.mobile, mobile))
  if (!user) throw new Error(`no user ${mobile}`)
  return user.id
}

const ANANYA = '+919820041873'
const KABIR = '+919811027364'

async function signIn(mobile: string) {
  jar.clear()
  await signInAs(await userId(mobile))
}

const officeAddress = {
  fullName: 'Ananya Rao',
  mobile: '98200 41873',
  pin: '400001',
  line1: '3rd floor, Kala Ghoda House',
  line2: 'Rampart Row, Fort',
  landmark: '',
  city: 'Mumbai',
  stateCode: '27',
}

describe('account details', () => {
  it('needs a signed-in customer', async () => {
    expect(await getAccountDetails()).toBeNull()
    const result = await updateDetails({ name: 'Someone Else' })
    expect(result.ok).toBe(false)
    expect(await listAddresses()).toEqual([])
  })

  it('reads and changes the name, email address and communication choices', async () => {
    await signIn(ANANYA)
    const before = await getAccountDetails()
    expect(before).toMatchObject({ name: 'Ananya Rao', email: 'ananya.rao@gmail.com', mobile: ANANYA, whatsappUpdates: false, newsletter: false })

    const named = await updateDetails({ name: '  Ananya S. Rao ' })
    expect(named.ok && named.details.name).toBe('Ananya S. Rao')

    // Consent is opt-in, recorded with its time, and withdrawn as easily.
    const on = await updateDetails({ whatsappUpdates: true, newsletter: true })
    expect(on.ok).toBe(true)
    if (on.ok) expect(on.details).toMatchObject({ whatsappUpdates: true, newsletter: true })
    const [user] = await db.select().from(users).where(eq(users.mobile, ANANYA))
    expect(user!.marketingWhatsappConsentAt).toBeInstanceOf(Date)
    expect(user!.marketingEmailConsentAt).toBeInstanceOf(Date)
    const [sub] = await db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.email, 'ananya.rao@gmail.com'))
    expect(sub).toMatchObject({ source: 'account', unsubscribedAt: null })

    // A new address moves the newsletter with it.
    const moved = await updateDetails({ email: 'Ananya.Rao@Outlook.in' })
    expect(moved).toMatchObject({ ok: true, details: { email: 'ananya.rao@outlook.in', newsletter: true } })
    const subs = await db.select().from(newsletterSubscribers)
    expect(subs.filter((s) => s.email.startsWith('ananya.rao@'))).toMatchObject([{ email: 'ananya.rao@outlook.in', unsubscribedAt: null }])

    const off = await updateDetails({ whatsappUpdates: false, newsletter: false })
    expect(off.ok && off.details).toMatchObject({ whatsappUpdates: false, newsletter: false })
    const [after] = await db.select().from(users).where(eq(users.mobile, ANANYA))
    expect(after!.marketingWhatsappConsentAt).toBeNull()
    expect(after!.marketingEmailConsentAt).toBeNull()

    // Put the seeded details back for the tests that follow.
    expect((await updateDetails({ name: 'Ananya Rao', email: 'ananya.rao@gmail.com' })).ok).toBe(true)
  })

  it('ends updates on WhatsApp for the orders still on their way, and leaves the delivered ones as they were', async () => {
    await signIn(ANANYA)
    const mine = await db.select({ id: orders.id, status: orders.status, whatsapp: orders.whatsappUpdates }).from(orders).where(eq(orders.userId, await userId(ANANYA)))
    const [onItsWay, delivered] = [mine.find((o) => o.status === 'shipped' || o.status === 'out_for_delivery')!, mine.find((o) => o.status === 'delivered')!]
    const both = inArray(orders.id, [onItsWay.id, delivered.id])
    await db.update(orders).set({ whatsappUpdates: true }).where(both)
    expect((await updateDetails({ whatsappUpdates: true })).ok).toBe(true)
    // Another choice changes nothing of it.
    expect((await updateDetails({ name: 'Ananya Rao' })).ok).toBe(true)
    const kept = async () => Object.fromEntries((await db.select().from(orders).where(both)).map((o) => [o.id, o.whatsappUpdates]))
    expect(await kept()).toEqual({ [onItsWay.id]: true, [delivered.id]: true })
    expect((await updateDetails({ whatsappUpdates: false })).ok).toBe(true)
    expect(await kept()).toEqual({ [onItsWay.id]: false, [delivered.id]: true })
    for (const o of mine) await db.update(orders).set({ whatsappUpdates: o.whatsapp }).where(eq(orders.id, o.id))
  })

  it('neither shows nor ends the newsletter of an address that was only typed here', async () => {
    await signIn(ANANYA)
    const consentAt = new Date('2026-05-04T09:00:00Z')
    await db.insert(newsletterSubscribers).values({ email: 'kavya.nair@example.in', source: 'footer', consentAt })
    const theirs = async () => (await db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.email, 'kavya.nair@example.in')))[0]
    const typed = await updateDetails({ email: 'kavya.nair@example.in' })
    expect(typed.ok && typed.details).toMatchObject({ email: 'kavya.nair@example.in', newsletter: false })
    expect((await getAccountDetails())!.newsletter).toBe(false)
    expect(await updateDetails({ newsletter: false })).toMatchObject({ ok: true })
    expect(await updateDetails({ email: 'ananya.rao@gmail.com' })).toMatchObject({ ok: true })
    expect(await theirs()).toMatchObject({ consentAt, unsubscribedAt: null })
  })

  describe('the newsletter', () => {
    const [MAY, JUNE, JULY] = [new Date('2026-05-04T09:00:00Z'), new Date('2026-06-04T09:00:00Z'), new Date('2026-07-04T09:00:00Z')]
    const onList = async (email: string) => (await db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.email, email)))[0]
    /** A signed-in customer with this email address, only typed unless `confirmed`; answers when their account joined the newsletter. */
    async function customer(mobile: string, email: string, confirmed = false) {
      const [user] = await db.insert(users).values({ mobile, email, name: 'Vikram Shah', emailVerifiedAt: confirmed ? MAY : null }).returning()
      jar.clear()
      await signInAs(user!.id)
      return async () => (await db.select().from(users).where(eq(users.id, user!.id)))[0]!.marketingEmailConsentAt
    }
    const saved = (details: Partial<AccountDetails>, notice?: string) => ({ ok: true, details: expect.objectContaining(details), ...(notice ? { notice } : {}) })
    const TURNED_OFF = 'You have unsubscribed from our newsletter. If you still receive it, please use the unsubscribe link in the email.'

    it('keeps the day it was joined when other details are saved, on the list as in the account', async () => {
      const email = 'vikram.shah@example.in'
      const joined = await customer('+919833010001', email)
      expect(await updateDetails({ newsletter: true }, MAY)).toMatchObject({ ok: true })
      expect(await updateDetails({ name: 'Vikram R. Shah', email }, JUNE)).toMatchObject({ ok: true, details: { newsletter: true } })
      expect(await onList(email)).toMatchObject({ source: 'account', consentAt: MAY, unsubscribedAt: null })
      expect(await joined()).toEqual(MAY)
      // Joined in the footer: the account takes over the date on the list.
      const footer = 'leela.shah@example.in'
      await db.insert(newsletterSubscribers).values({ email: footer, source: 'footer', consentAt: MAY })
      const joinedToo = await customer('+919833010002', footer, true)
      expect(await updateDetails({ name: 'Leela R. Shah' }, JUNE)).toMatchObject({ ok: true, details: { newsletter: true } })
      expect(await onList(footer)).toMatchObject({ source: 'footer', consentAt: MAY })
      expect(await joinedToo()).toEqual(MAY)
    })

    it('goes to a new address and back as it was given, a typing mistake corrected, and leaves nothing behind', async () => {
      const [right, wrong] = ['rohan.mehta@example.in', 'rohan.metha@example.in']
      const joined = await customer('+919833010006', right)
      expect(await updateDetails({ newsletter: true }, MAY)).toMatchObject({ ok: true })
      const given = { source: 'account', consentAt: MAY, unsubscribedAt: null }
      for (const [from, to] of [[right, wrong], [wrong, right]] as const) {
        expect(await updateDetails({ email: to }, JUNE)).toEqual(saved({ email: to, newsletter: true }))
        expect(await onList(from)).toBeUndefined()
        expect(await onList(to)).toMatchObject(given)
        expect(await joined()).toEqual(MAY)
      }
    })

    it('goes off when the new address has unsubscribed, which the customer is told, and leaves nothing behind', async () => {
      const [before, after] = ['imran.shah@example.in', 'imran.ali.shah@example.in']
      await db.insert(newsletterSubscribers).values({ email: after, source: 'checkout', consentAt: MAY, unsubscribedAt: MAY })
      const joined = await customer('+919833010005', before)
      expect(await updateDetails({ newsletter: true }, MAY)).toMatchObject({ ok: true })
      expect(await updateDetails({ email: after }, JUNE)).toEqual(
        saved(
          { email: after, newsletter: false },
          'You will no longer receive our newsletter, as this email address has been unsubscribed from it. To subscribe again, please sign in with this email address.',
        ),
      )
      expect(await onList(before)).toBeUndefined()
      expect(await onList(after)).toMatchObject({ source: 'checkout', unsubscribedAt: MAY })
      expect(await joined()).toBeNull()
      // Without the newsletter there is nothing to tell.
      expect(await updateDetails({ email: before }, JUNE)).toEqual(saved({ email: before, newsletter: false }))
      expect(await updateDetails({ email: after }, JUNE)).toEqual(saved({ email: after, newsletter: false }))
    })

    it('is turned off for a typed address by taking it off the list, so it can join again, and for one that signs in by marking it', async () => {
      const [typed, signsIn] = ['om.shah@example.in', 'uma.shah@example.in']
      const joined = await customer('+919833010007', typed)
      expect(await updateDetails({ newsletter: true }, MAY)).toMatchObject({ ok: true })
      expect(await updateDetails({ newsletter: false }, JUNE)).toEqual(saved({ newsletter: false }, TURNED_OFF))
      expect(await onList(typed)).toBeUndefined()
      expect(await joined()).toBeNull()
      expect(await updateDetails({ newsletter: true }, JULY)).toEqual(saved({ newsletter: true }))
      expect(await onList(typed)).toMatchObject({ source: 'account', consentAt: JULY, unsubscribedAt: null })

      await customer('+919833010008', signsIn, true)
      await db.insert(newsletterSubscribers).values({ email: signsIn, source: 'footer', consentAt: MAY })
      expect(await updateDetails({ newsletter: false }, JUNE)).toEqual(saved({ newsletter: false }))
      expect(await onList(signsIn)).toMatchObject({ source: 'footer', consentAt: MAY, unsubscribedAt: JUNE })
    })

    it('never ends that of an address that joined by itself and is only typed here', async () => {
      for (const [i, source] of ['footer', 'checkout'].entries()) {
        const [email, next] = [`nisha.${source}@example.in`, `nisha.new.${source}@example.in`]
        const theirs = { source, consentAt: MAY, unsubscribedAt: null }
        await db.insert(newsletterSubscribers).values({ email, ...theirs })
        const joined = await customer(`+91983301002${i}`, email)
        expect(await updateDetails({ newsletter: true }, JUNE)).toEqual(saved({ newsletter: true }))
        expect(await joined()).toEqual(JUNE)
        expect(await updateDetails({ newsletter: false }, JULY)).toEqual(saved({ newsletter: false }, TURNED_OFF))
        expect(await onList(email)).toMatchObject(theirs)

        expect(await updateDetails({ newsletter: true }, JULY)).toMatchObject({ ok: true })
        expect(await updateDetails({ email: next })).toEqual(saved({ email: next, newsletter: true }))
        expect(await onList(email)).toMatchObject(theirs)
        expect(await onList(next)).toMatchObject({ source: 'account', consentAt: JULY, unsubscribedAt: null })
      }
    })

    it('never ends that of an address that joins by itself after it was joined here', async () => {
      for (const [i, [here, source]] of ([['account', 'footer'], ['account', 'checkout'], ['checkout', 'footer']] as const).entries()) {
        const email = `pooja.${here}.${source}@example.in`
        const joined = await customer(`+91983301004${i}`, email)
        // From the account, or beside an order placed while signed in to it.
        await db.insert(newsletterSubscribers).values({ email, source: here, consentAt: MAY })
        await db.update(users).set({ marketingEmailConsentAt: MAY }).where(eq(users.email, email))
        await subscribe(db, email, source, { theirs: source === 'checkout', now: JUNE })
        expect(await getAccountDetails()).toMatchObject({ newsletter: true })
        expect(await joined()).toEqual(MAY)
        expect(await updateDetails({ newsletter: false }, JULY)).toEqual(saved({ newsletter: false }, TURNED_OFF))
        expect(await onList(email)).toMatchObject({ source, consentAt: JUNE, unsubscribedAt: null })
      }
      // An address that signs in was joined by its owner already, whose day stays.
      const signsIn = 'pooja.nair@example.in'
      await customer('+919833010049', signsIn, true)
      expect(await updateDetails({ newsletter: true }, MAY)).toMatchObject({ ok: true })
      await subscribe(db, signsIn, 'footer', { now: JUNE })
      expect(await onList(signsIn)).toMatchObject({ source: 'account', consentAt: MAY, unsubscribedAt: null })
    })

    it('stays for another account that joined with the same address, until that one ends it too', async () => {
      const email = 'the.shahs@example.in'
      const [first, second] = [newBrowser(), newBrowser()]
      await asBrowser(first, () => customer('+919833010030', email))
      await asBrowser(second, () => customer('+919833010031', email))
      for (const browser of [first, second]) expect(await asBrowser(browser, () => updateDetails({ newsletter: true }, MAY))).toMatchObject({ ok: true })
      expect(await asBrowser(first, () => updateDetails({ newsletter: false }, JUNE))).toMatchObject({ ok: true, details: { newsletter: false } })
      expect(await asBrowser(second, getAccountDetails)).toMatchObject({ newsletter: true })
      expect(await asBrowser(second, () => updateDetails({ newsletter: false }, JUNE))).toMatchObject({ ok: true, details: { newsletter: false } })
      expect(await onList(email)).toBeUndefined()
    })

    it('takes back an address that has unsubscribed only from the customer who signs in with it', async () => {
      const email = 'farah.khan@example.in'
      await db.insert(newsletterSubscribers).values({ email, source: 'footer', consentAt: MAY, unsubscribedAt: JUNE })
      const typed = await customer('+919833010003', email)
      expect(await updateDetails({ name: 'Farah Khan', newsletter: true })).toEqual({
        ok: false,
        message: 'This email address has been unsubscribed from our newsletter. To subscribe again, please sign in with this email address.',
      })
      expect(await getAccountDetails()).toMatchObject({ name: 'Vikram Shah', newsletter: false })
      expect(await onList(email)).toMatchObject({ source: 'footer', consentAt: MAY, unsubscribedAt: JUNE })
      expect(await typed()).toBeNull()

      const confirmed = await customer('+919833010004', email, true)
      const now = new Date()
      expect(await updateDetails({ newsletter: true }, now)).toMatchObject({ ok: true, details: { newsletter: true } })
      expect(await onList(email)).toMatchObject({ source: 'account', consentAt: now, unsubscribedAt: null })
      expect(await confirmed()).toEqual(now)
    })
  })

  it('explains what is wrong instead of saving', async () => {
    await signIn(ANANYA)
    const short = await updateDetails({ name: 'A' })
    expect(short.ok).toBe(false)
    if (!short.ok) expect(short.fieldErrors?.name).toBe('Enter your full name.')

    const bad = await updateDetails({ email: 'ananya at gmail' })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.fieldErrors?.email).toMatch(/^Enter an email address/)

    // The newsletter needs somewhere to go.
    const noEmail = await updateDetails({ email: '', newsletter: true })
    expect(noEmail.ok).toBe(false)
    expect((await getAccountDetails())!.email).toBe('ananya.rao@gmail.com')
  })
})

describe('saved addresses', () => {
  it('adds, edits, makes default and deletes, keeping one default', async () => {
    await signIn(ANANYA)
    const seeded = await listAddresses()
    expect(seeded).toHaveLength(1)
    expect(seeded[0]).toMatchObject({ fullName: 'Ananya Rao', pin: '400050', isDefault: true, stateName: 'Maharashtra' })

    const added = await saveAddress(officeAddress)
    expect(added.ok).toBe(true)
    if (!added.ok) return
    expect(added.addresses).toHaveLength(2)
    const office = added.addresses.find((a) => a.id === added.savedId)!
    expect(office).toMatchObject({ isDefault: false, mobile: ANANYA, landmark: null, line1: '3rd floor, Kala Ghoda House' })

    const edited = await saveAddress({ ...officeAddress, id: office.id, landmark: 'Opposite the Jehangir Art Gallery' })
    expect(edited.ok && edited.addresses.find((a) => a.id === office.id)?.landmark).toBe('Opposite the Jehangir Art Gallery')

    const made = await setDefaultAddress(office.id)
    expect(made.ok).toBe(true)
    if (made.ok) {
      expect(made.addresses[0]!.id).toBe(office.id)
      expect(made.addresses.filter((a) => a.isDefault)).toHaveLength(1)
    }

    // Deleting the default passes it to the address that remains.
    const removed = await deleteAddress(office.id)
    expect(removed.ok).toBe(true)
    if (removed.ok) {
      expect(removed.addresses).toHaveLength(1)
      expect(removed.addresses[0]).toMatchObject({ pin: '400050', isDefault: true })
    }
  })

  it('adds an address sent again after the connection was lost once', async () => {
    await signIn(ANANYA)
    const added = await saveAddress(officeAddress)
    const again = await saveAddress({ ...officeAddress, fullName: ` ${officeAddress.fullName}`, makeDefault: true })
    if (!added.ok || !again.ok) throw new Error('not saved')
    expect(again.savedId).toBe(added.savedId)
    expect(again.addresses).toHaveLength(2)
    expect(again.addresses.find((a) => a.isDefault)?.id).toBe(added.savedId)
    expect((await deleteAddress(added.savedId!)).ok).toBe(true)
  })

  it('checks the PIN code against the state, and every field', async () => {
    await signIn(ANANYA)
    const wrongState = await saveAddress({ ...officeAddress, stateCode: '07' })
    expect(wrongState.ok).toBe(false)
    if (!wrongState.ok) expect(wrongState.fieldErrors?.stateCode).toBe('PIN code 400001 is in Maharashtra.')

    const unknownPin = await saveAddress({ ...officeAddress, pin: '999999' })
    expect(!unknownPin.ok && unknownPin.fieldErrors?.pin).toMatch(/^We could not find this PIN code\./)

    const empty = await saveAddress({ ...officeAddress, fullName: '', mobile: '12345', line1: '' })
    expect(empty.ok).toBe(false)
    if (!empty.ok) {
      expect(empty.fieldErrors?.fullName).toBe('Enter the full name.')
      expect(empty.fieldErrors?.mobile).toMatch(/10-digit mobile number/)
      expect(empty.fieldErrors?.line1).toBe('Enter the flat or house number and building.')
    }

    // A field takes a longer text than it keeps, so what is wrong is said beside it.
    const long = await saveAddress({ ...officeAddress, fullName: 'n'.repeat(81), line1: 'a'.repeat(121), line2: 'b'.repeat(121), landmark: 'c'.repeat(121), city: 'd'.repeat(61) })
    const lineProblem = 'Please keep the address to 120 characters.'
    expect(!long.ok && long.fieldErrors).toEqual({ fullName: 'Please keep the name to 80 characters.', line1: lineProblem, line2: lineProblem, landmark: 'Please keep the landmark to 120 characters.', city: 'Please keep the city to 60 characters.' })
    expect(await listAddresses()).toHaveLength(1)
  })

  it('keeps to the limit on saved addresses', async () => {
    await signIn(KABIR)
    const start = (await listAddresses()).length
    for (let i = start; i < MAX_ADDRESSES; i++) {
      expect((await saveAddress({ ...officeAddress, fullName: 'Kabir Mehta', line1: `Flat ${i + 1}, Kala Ghoda House` })).ok).toBe(true)
    }
    const over = await saveAddress({ ...officeAddress, fullName: 'Kabir Mehta' })
    expect(over.ok).toBe(false)
    if (!over.ok) expect(over.message).toMatch(/up to 10 addresses/)
    const all = await listAddresses()
    for (const a of all.slice(1)) expect((await deleteAddress(a.id)).ok).toBe(true)
  })

  it('never lets one customer read, change or delete another customer’s address', async () => {
    await signIn(ANANYA)
    const [ananyaAddress] = await listAddresses()
    await signIn(KABIR)
    expect((await listAddresses()).map((a) => a.id)).not.toContain(ananyaAddress!.id)

    const edit = await saveAddress({ ...officeAddress, id: ananyaAddress!.id })
    expect(edit.ok).toBe(false)
    expect((await setDefaultAddress(ananyaAddress!.id)).ok).toBe(false)
    expect((await deleteAddress(ananyaAddress!.id)).ok).toBe(false)
    expect((await deleteAddress('not-an-id')).ok).toBe(false)

    const [still] = await db.select().from(addresses).where(eq(addresses.id, ananyaAddress!.id))
    expect(still).toMatchObject({ pin: '400050', isDefault: true, line1: 'Flat 12B, Sea Breeze Apartments' })
  })
})

describe('returns and payments for the account pages', () => {
  it('lists the customer’s returns with their items and where the refund goes', async () => {
    await signIn(ANANYA)
    const list = await listAccountReturns()
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({
      number: 'RT-0119',
      orderNumber: 'SF-0371',
      status: 'refunded',
      refundAmount: 949_00,
      refundExpectedBy: '2026-11-02',
      pickupDate: '2026-10-20',
      lines: [{ name: 'The Madras Check Shirt', quantity: 1, reason: 'Too big', exchangeSize: null }],
      paidWith: { method: 'card', cardLast4: '4417' },
    })

    await signIn(KABIR)
    expect(await listAccountReturns()).toEqual([])
  })

  it('tells a customer without orders that theirs are in the account they first signed in to the other way', async () => {
    // Someone whose orders are in an account opened by email signs in by mobile number, which opens a new one.
    const [first] = await db.insert(users).values({ email: 'rohan.pillai@example.in', emailVerifiedAt: new Date() }).returning({ id: users.id })
    const [second] = await db.insert(users).values({ mobile: '+919000000871' }).returning({ id: users.id })
    const [order] = await db.select({ id: orders.id, userId: orders.userId, mobile: orders.mobile, email: orders.email }).from(orders).where(eq(orders.number, 'SF-0287'))
    jar.clear()
    await signInAs(second!.id)
    expect(await ordersInAnotherAccount()).toBeNull()
    await db.update(orders).set({ userId: first!.id, mobile: '+919000000871', email: 'rohan.pillai@example.in' }).where(eq(orders.id, order!.id))
    expect(await ordersInAnotherAccount()).toEqual({ placedWith: 'mobile', signsInWith: 'email' })

    // The other way round; an address no code has confirmed says nothing.
    await db.update(orders).set({ userId: second!.id }).where(eq(orders.id, order!.id))
    jar.clear()
    await signInAs(first!.id)
    expect(await ordersInAnotherAccount()).toEqual({ placedWith: 'email', signsInWith: 'mobile' })
    await db.update(users).set({ emailVerifiedAt: null, mobile: '+919000000872' }).where(eq(users.id, first!.id))
    expect(await ordersInAnotherAccount()).toBeNull()
    await db.update(orders).set({ userId: order!.userId, mobile: order!.mobile, email: order!.email }).where(eq(orders.id, order!.id))
    await db.delete(users).where(inArray(users.id, [first!.id, second!.id]))
  })

  it('reads payments only for the customer’s own orders', async () => {
    const ananyaOrders = await listOrdersForUser(await userId(ANANYA))
    const ids = ananyaOrders.map((o) => o.id)
    await signIn(ANANYA)
    const mine = await paymentsForOrders(ids)
    expect(mine.size).toBe(4)
    const sf0396 = ananyaOrders.find((o) => o.number === 'SF-0396')!
    expect(mine.get(sf0396.id)).toMatchObject({ method: 'upi', upiId: 'ananyarao@okicici' })

    await signIn(KABIR)
    expect((await paymentsForOrders(ids)).size).toBe(0)
  })

  it('lists the seeded orders with their fees: ₹79 for delivery on SF-0287 alone (STITCHFORD.md §5)', async () => {
    const list = await listOrdersForUser(await userId(ANANYA))
    const figures = Object.fromEntries(list.map((o) => [o.number, { deliveryFee: o.deliveryFee, codFee: o.codFee, total: o.total }]))
    expect(figures).toMatchObject({
      'SF-0287': { deliveryFee: 79_00, codFee: 0, total: 778_00 },
      'SF-0322': { deliveryFee: 0, codFee: 0, total: 1_848_00 },
      'SF-0371': { deliveryFee: 0, codFee: 0, total: 1_848_00 },
      'SF-0396': { deliveryFee: 0, codFee: 0, total: 1_149_00 },
    })
    const sf0287 = list.find((o) => o.number === 'SF-0287')!
    // ₹699 at 5% holds ₹33.29 of GST, and the ₹79 fee ₹3.76, split within Maharashtra.
    expect(sf0287).toMatchObject({ feeGstRate: 5, deliveryFeeTax: 3_76, taxTotal: 33_29 + 3_76 })
    expect(sf0287.cgst + sf0287.sgst).toBe(33_29 + 3_76)
  })

  it('works out the return window from an order in the account list', async () => {
    const list = await listOrdersForUser(await userId(ANANYA))
    const sf0371 = list.find((o) => o.number === 'SF-0371')!
    // Delivered at 1.22 pm on 6 October, with the 15-day window it was sold with: open to the end of 21 October in India.
    expect(sf0371.returnDays).toBe(15)
    expect(returnsCloseOn(sf0371)?.toISOString()).toBe(new Date('2026-10-21T23:59:59.999+05:30').toISOString())
    expect(returnsCloseOn(list.find((o) => o.number === 'SF-0396')!)).toBeNull()
  })
})

describe('guest order tracking', () => {
  it('reads order numbers as customers type them', () => {
    expect(normaliseOrderNumber('SF-0396')).toBe('SF-0396')
    expect(normaliseOrderNumber(' sf 0396 ')).toBe('SF-0396')
    expect(normaliseOrderNumber('sf396')).toBe('SF-0396')
    expect(normaliseOrderNumber('396')).toBe('SF-0396')
    expect(normaliseOrderNumber('RT-0119')).toBeNull()
    expect(normaliseOrderNumber('')).toBeNull()
    expect(normaliseOrderNumber('SF-0000')).toBeNull()
  })

  it('shows progress and tracking for the right order number and mobile number', async () => {
    const now = new Date('2026-10-26T12:00:00+05:30')
    const result = await trackOrder('sf-0396', '+91 98200 41873', now)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const order = result.order
    expect(order).toMatchObject({
      number: 'SF-0396',
      placedOn: 'Wednesday 21 October',
      status: 'shipped',
      statusName: 'On its way',
      headline: 'Arrives Tuesday 27 October',
      parcel: { carrier: 'Delhivery', awb: '77312045881', trackingUrl: null },
      deliverTo: 'Mumbai, Maharashtra',
      mobileEnding: '873',
    })
    expect(order.lines).toEqual([expect.objectContaining({ name: 'The Denim Shirt', colourName: 'Indigo', sizeLabel: 'Size L (42)', quantity: 1 })])
    expect(order.events.map((e) => e.label)).toEqual([
      'Order placed',
      'Packed',
      'Dispatched with Delhivery',
      'Left the sorting centre',
      'Arrived at the Mumbai hub',
    ])
    // Never the delivery code, the address or the amounts.
    const text = JSON.stringify(result)
    expect(text).not.toContain('4821')
    expect(text).not.toContain('Sea Breeze')
    expect(text).not.toContain('114900')

    const delivered = await trackOrder('SF-0371', '9820041873', now)
    expect(delivered.ok && delivered.order.headline).toBe('Delivered on Tuesday 6 October')
  })

  it('gives the same answer for a wrong order number or a wrong mobile number', async () => {
    const wrongMobile = await trackOrder('SF-0396', '98110 27364')
    const wrongNumber = await trackOrder('SF-0399', '98200 41873')
    const noSuchOrder = await trackOrder('SF-9999', '91234 56789')
    for (const r of [wrongMobile, wrongNumber, noSuchOrder]) {
      expect(r).toEqual({ ok: false, message: NOT_FOUND_MESSAGE })
    }
  })

  it('asks for both details in the right form, without counting it as an attempt', async () => {
    const result = await trackOrder('the shirt', '12345')
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.fieldErrors?.number).toMatch(/order number from your confirmation email/)
    expect(result.fieldErrors?.mobile).toMatch(/10-digit mobile number/)
  })

  it('allows ten look-ups an hour for each browser session', async () => {
    const now = new Date('2026-10-26T12:00:00+05:30')
    for (let i = 0; i < TRACK_LIMIT; i++) {
      const r = await trackOrder(`SF-${String(500 + i).padStart(4, '0')}`, '98200 41873', now)
      expect(r.ok).toBe(false)
    }
    // Even the right details are refused until the hour has passed.
    const limited = await trackOrder('SF-0396', '98200 41873', new Date(now.getTime() + 20 * 60_000))
    expect(limited.ok).toBe(false)
    if (!limited.ok) {
      expect(limited.limited).toBe(true)
      expect(limited.message).toMatch(/try again in 40 minutes/)
    }
    // A different session starts afresh, and the first one does too after an hour.
    const later = await trackOrder('SF-0396', '98200 41873', new Date(now.getTime() + 61 * 60_000))
    expect(later.ok).toBe(true)
    jar.clear()
    expect((await trackOrder('SF-0396', '98200 41873', now)).ok).toBe(true)
  })
})

describe('private pages, before they render (src/proxy.ts)', () => {
  /** The request's cookies, as the proxy passes them. */
  const cookies = { get: (name: string) => (jar.has(name) ? { value: jar.get(name)! } : undefined) }
  const verdict = (path: string) => privatePathVerdict(path.split('/').filter(Boolean), cookies)

  it('sends a signed-out visitor to sign in, and answers another customer’s order with not found', async () => {
    jar.clear()
    expect(await verdict('/account')).toBe('sign-in')
    expect(await verdict('/account/addresses')).toBe('sign-in')
    expect(await verdict('/account/orders/SF-0396')).toBe('sign-in')
    expect(await verdict('/invoice/SF-0396')).toBe('sign-in')
    expect(await verdict('/invoice/not-an-order')).toBe('not-found')
    expect(await verdict('/men/oxford-shirts')).toBe('allow')
    // A browser session without an account is still signed out.
    await requireViewer()
    expect(await verdict('/account')).toBe('sign-in')
    expect(await verdict('/invoice/SF-0396')).toBe('sign-in')

    await signIn(ANANYA)
    for (const path of ['/account', '/account/details', '/account/orders/SF-0396', '/account/orders/SF-0371/return', '/invoice/SF-0396']) {
      expect(await verdict(path)).toBe('allow')
    }
    expect(await verdict('/account/orders/SF-9999')).toBe('not-found')
    expect(await verdict('/account/orders/sf-0396')).toBe('not-found')
    expect(await verdict('/invoice/SF-9999')).toBe('not-found')

    await signIn(KABIR)
    expect(await verdict('/account')).toBe('allow')
    expect(await verdict('/account/orders/SF-0396')).toBe('not-found')
    expect(await verdict('/account/orders/SF-0371/return')).toBe('not-found')
    expect(await verdict('/invoice/SF-0396')).toBe('not-found')

    // An expired session counts as signed out.
    await db.execute(sql`update sessions set expires_at = now() - interval '1 minute'`)
    expect(await verdict('/account')).toBe('sign-in')
  })

  it('opens the invoice for an order placed as a guest in this browser session', async () => {
    jar.clear()
    const guest = await requireViewer()
    const [order] = await db.select({ id: orders.id, sessionId: orders.sessionId }).from(orders).where(eq(orders.number, 'SF-0287'))
    await db.update(orders).set({ sessionId: guest.sessionId }).where(eq(orders.id, order!.id))
    try {
      expect(await verdict('/invoice/SF-0287')).toBe('allow')
      expect(await verdict('/invoice/SF-0396')).toBe('sign-in')
    } finally {
      await db.update(orders).set({ sessionId: order!.sessionId }).where(eq(orders.id, order!.id))
    }
  })
})

describe('return requests', () => {
  // SF-0371 was delivered on 6 October: ten days later its 15-day window is open (STITCHFORD.md §5).
  const sf0371Open = new Date('2026-10-16T06:00:00Z')

  it('refuses another customer’s order, the same item twice in one request and comments that are too long', async () => {
    await signIn(ANANYA)
    const info = await getReturnable('SF-0371', sf0371Open)
    const kept = info!.lines.find((l) => l.name === 'The Seersucker Shirt')!
    const line = { orderLineId: kept.orderLineId, quantity: 1, reason: 'Too big', resolution: 'refund' }
    const request = { orderNumber: 'SF-0371', lines: [line], pickupDate: info!.pickupDates[0], refundTo: 'original' }

    const twice = await requestReturn({ ...request, lines: [line, line] }, sf0371Open)
    expect(twice).toEqual({ ok: false, message: 'One of the items can no longer be returned. Please reload the page and try again.' })
    // Refunds go back to the original payment (STITCHFORD.md §5): store credit, which nothing could be
    // spent on, is refused, and nothing is booked.
    expect(await requestReturn({ ...request, refundTo: 'credit' }, sf0371Open)).toEqual({ ok: false, message: 'Refunds are made to your original payment method.' })
    // Comments longer than the form takes are refused rather than cut.
    expect(await requestReturn({ ...request, lines: [{ ...line, comment: 'c'.repeat(301) }] }, sf0371Open)).toEqual({ ok: false, message: 'Please keep your comments to 300 characters.' })
    expect((await getReturnable('SF-0371', sf0371Open))!.lines.find((l) => l.name === 'The Seersucker Shirt')).toMatchObject({ quantity: 1, inReturn: null })

    await signIn(KABIR)
    expect(await requestReturn(request, sf0371Open)).toEqual({ ok: false, message: 'We could not find this order. Please reload the page and try again.' })
    expect(await getReturnable('SF-0371', sf0371Open)).toBeNull()
  })

  it('accepts a return to the end of the last day told, whatever the hour of the delivery, and none after it', async () => {
    await signIn(ANANYA)
    // Delivered at 1.22 pm on 6 October, for 15 days: "until Wednesday 21 October".
    const lastNight = new Date('2026-10-21T23:30:00+05:30')
    const midnight = new Date('2026-10-22T00:00:00+05:30')
    const info = (await getReturnable('SF-0371', lastNight))!
    expect(info.open).toBe(true)
    expect(formatWeekdayDate(info.closesOn!)).toBe('Wednesday 21 October')
    expect((await getBookable('SF-0371', lastNight))!.open).toBe(true)

    expect(await getReturnable('SF-0371', midnight)).toMatchObject({ open: false, closesOn: info.closesOn })
    expect((await getBookable('SF-0371', midnight))!.open).toBe(false)
    const kept = info.lines.find((l) => l.name === 'The Seersucker Shirt')!
    const request = { orderNumber: 'SF-0371', lines: [{ orderLineId: kept.orderLineId, quantity: 1, reason: 'Too big', resolution: 'refund' }], pickupDate: info.pickupDates[0], refundTo: 'original' }
    expect(await requestReturn(request, midnight)).toMatchObject({ ok: false, message: expect.stringContaining('return window for this order has closed') })
  })

  it('books a request sent again after its answer was lost once, and gives the answer again', async () => {
    await signIn(ANANYA)
    const info = (await getReturnable('SF-0371', sf0371Open))!
    const line = info.lines.find((l) => l.name === 'The Seersucker Shirt')!
    const request = { [FORM_KEY]: randomUUID(), orderNumber: 'SF-0371', lines: [{ orderLineId: line.orderLineId, quantity: 1, reason: 'Too big', resolution: 'refund' }], pickupDate: info.pickupDates[0], refundTo: 'original' }
    const told = () => db.$count(outbox, eq(outbox.template, 'return-scheduled'))
    const booked = () => db.$count(returns, eq(returns.orderId, info.order.id))
    const before = [await booked(), await told()]
    // Pressed twice at the same moment, and once more later.
    const [first, second] = await Promise.all([requestReturn(request, sf0371Open), requestReturn(request, sf0371Open)])
    if (!first.ok) throw new Error(first.message)
    expect(second).toMatchObject({ ok: true, returnNumber: first.returnNumber, pickup: first.pickup })
    expect(await requestReturn(request, sf0371Open)).toMatchObject({ ok: true, returnNumber: first.returnNumber, pickup: first.pickup })
    // Changed in between: what was booked stays, and the customer reads so.
    expect(await requestReturn({ ...request, pickupDate: info.pickupDates[1] }, sf0371Open)).toEqual({
      ok: false,
      message: `Your return ${first.returnNumber} has already been booked as you first requested it. To change it, please contact customer care.`,
    })
    // One return, and one email and one SMS about it.
    expect([await booked(), await told()]).toEqual([before[0]! + 1, before[1]! + 2])

    // The key is no way to read somebody else's return.
    await signIn(KABIR)
    expect(await requestReturn(request, sf0371Open)).toEqual({ ok: false, message: 'We could not find this order. Please reload the page and try again.' })
    await db.delete(returns).where(eq(returns.number, first.returnNumber))
  })

  it('gives a cancelled return’s items back, to be returned again', async () => {
    await signIn(ANANYA)
    const info = await getReturnable('SF-0371', sf0371Open)
    const kept = info!.lines.find((l) => l.name === 'The Seersucker Shirt')!
    const done = await requestReturn(
      { orderNumber: 'SF-0371', lines: [{ orderLineId: kept.orderLineId, quantity: 1, reason: 'Changed my mind', resolution: 'refund' }], pickupDate: info!.pickupDates[1], refundTo: 'original' },
      sf0371Open,
    )
    expect(done.ok).toBe(true)
    if (!done.ok) return
    expect((await getReturnable('SF-0371', sf0371Open))!.lines.find((l) => l.name === 'The Seersucker Shirt')).toMatchObject({ quantity: 0, inReturn: { number: done.returnNumber } })

    await db.update(returns).set({ status: 'cancelled' }).where(eq(returns.number, done.returnNumber))
    expect((await getReturnable('SF-0371', sf0371Open))!.lines.find((l) => l.name === 'The Seersucker Shirt')).toMatchObject({ quantity: 1, inReturn: null })
    await db.delete(returns).where(eq(returns.number, done.returnNumber))
  })

  it('exchanges only for another size of the same piece and colour that is in stock', async () => {
    // SF-0322 (the Oxford Shirt in white and the Poplin Shirt in light blue, both size L) was delivered on 18 August.
    const inWindow = new Date('2026-09-01T06:00:00Z')
    await signIn(ANANYA)
    const info = await getReturnable('SF-0322', inWindow)
    expect(info!.open).toBe(true)
    const shirt = info!.lines.find((l) => l.name === 'The Oxford Shirt')!
    const ask = (exchangeSize: string) =>
      requestReturn(
        {
          orderNumber: 'SF-0322',
          lines: [{ orderLineId: shirt.orderLineId, quantity: 1, reason: 'Too big', resolution: 'exchange', exchangeSize }],
          pickupDate: info!.pickupDates[0],
          refundTo: 'original',
        },
        inWindow,
      )
    // 3XL is sold out in white; L is the size bought; 4XL is not made.
    for (const size of ['3XL', 'L', '4XL']) {
      expect(await ask(size)).toEqual({ ok: false, message: `Size ${size} is no longer in stock. Please choose another size or a refund.` })
    }
    const exchanged = await ask('M')
    expect(exchanged.ok).toBe(true)
    if (exchanged.ok) {
      const [row] = await db.select().from(returns).where(eq(returns.number, exchanged.returnNumber))
      expect(row).toMatchObject({ resolution: 'exchange', refundAmount: 0 })
      // The customer is told it is an exchange, and which size comes at the same visit.
      const [sms] = await db
        .select({ body: outbox.body })
        .from(outbox)
        .where(and(eq(outbox.template, 'return-scheduled'), eq(outbox.channel, 'sms')))
        .orderBy(desc(outbox.createdAt))
        .limit(1)
      expect(sms!.body).toContain(`Your Stitchford exchange ${exchanged.returnNumber} is booked.`)
      expect(sms!.body).toContain('and deliver size M at the same time.')
      await db.delete(returns).where(eq(returns.number, exchanged.returnNumber))
    }
  })
})
