import { execSync } from 'node:child_process'
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/*
 * What customers and staff are told while the shop sends emails and no SMS or WhatsApp messages
 * (src/server/senders/updates.ts): nothing promises a message that does not come. With no provider at
 * all the shop is being tried out, and speaks of every channel: checkout.test.ts, messages.test.ts.
 */

const env = { ...process.env }

/** The shop's modules as they start with an email provider: it is read once, when they load. */
async function shopWithEmails() {
  vi.resetModules()
  vi.stubEnv('MESSAGE_PROVIDER', 'resend')
  vi.stubEnv('RESEND_API_KEY', 're_test_key')
  vi.stubEnv('RESEND_API_URL', 'http://127.0.0.1:9')
  // First: a module that asks for cookies before it is there would keep every browser's in one jar.
  const { asBrowser, jar, newBrowser } = await import('./setup')
  const [office, { db }, schema, { getSettings }, updates, { setOrderWhatsappUpdates }, { updateDetails, ordersInAnotherAccount }, { notifyMeAction }, { trackOrder }, orders, { overviewWork }, { signInAs }, waiting, stock] = await Promise.all([
    import('./office-orders'),
    import('@/server/db/client'),
    import('@/server/db/schema'),
    import('@/server/site'),
    import('@/server/senders/updates'),
    import('@/server/order-updates'),
    import('@/server/account'),
    import('@/app/actions/subscriptions'),
    import('@/server/track'),
    import('@/server/orders'),
    import('@/server/admin/overview'),
    import('@/server/session'),
    import('@/server/back-in-stock'),
    import('@/server/admin/stock'),
  ])
  return { asBrowser, jar, newBrowser, office, db, schema, getSettings, updates, setOrderWhatsappUpdates, updateDetails, ordersInAnotherAccount, notifyMeAction, trackOrder, orders, overviewWork, signInAs, waiting, stock }
}

let shop: Awaited<ReturnType<typeof shopWithEmails>>

beforeAll(async () => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env, stdio: 'pipe' })
  shop = await shopWithEmails()
})
afterAll(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})
beforeEach(() => shop.jar.clear())

const UNAVAILABLE = 'Order updates on WhatsApp are currently unavailable. We will send your updates by email.'

describe('while only emails are sent', () => {
  it('an order keeps no choice of WhatsApp, and none can be made afterwards', async () => {
    const { asBrowser, office, updates, setOrderWhatsappUpdates, getSettings, orders } = shop
    const settings = await getSettings()
    expect(settings.contact.whatsapp.on).toBe(true)
    expect(updates.sendsOnWhatsapp(settings)).toBe(false)
    expect(updates.byMobile(settings, true)).toBeNull()
    expect(updates.mobileNumberHint(settings)).toBe('For the courier to call you about your delivery')

    const shirt = await office.variant('the-oxford-shirt', 'White', 'M')
    const order = await office.place([{ id: shirt.id }], { method: 'cod' }, { whatsappUpdates: true })
    expect((await office.orderOf(order.number)).whatsappUpdates).toBe(false)
    expect(await asBrowser(order.browser, () => setOrderWhatsappUpdates(order.number, true))).toEqual({ ok: false, message: UNAVAILABLE })
    expect(await asBrowser(order.browser, () => orders.getOrderForViewer(order.number))).toMatchObject({ whatsappUpdates: false })
  })

  it('an account cannot choose WhatsApp either, and may still withdraw an earlier choice', async () => {
    const { db, schema, signInAs, updateDetails } = shop
    const [ananya] = await db.select().from(schema.users).where(eq(schema.users.mobile, '+919820041873'))
    await signInAs(ananya!.id)
    expect(await updateDetails({ whatsappUpdates: true })).toMatchObject({ ok: false, message: UNAVAILABLE })
    await db.update(schema.users).set({ marketingWhatsappConsentAt: new Date() }).where(eq(schema.users.id, ananya!.id))
    expect(await updateDetails({ whatsappUpdates: false })).toMatchObject({ ok: true })
  })

  it('a customer whose orders are in an account with a mobile number alone is not told to sign in with it', async () => {
    const { db, schema, jar, signInAs, ordersInAnotherAccount } = shop
    const [ananya] = await db.select().from(schema.users).where(eq(schema.users.mobile, '+919820041873'))
    // The same email address, confirmed by a code, opened an account of its own.
    const [byEmail] = await db.insert(schema.users).values({ email: 'ananya.orders@example.in', emailVerifiedAt: new Date() }).returning({ id: schema.users.id })
    await db.update(schema.orders).set({ email: 'ananya.orders@example.in' }).where(eq(schema.orders.number, 'SF-0322'))
    jar.clear()
    await signInAs(byEmail!.id)
    expect(await ordersInAnotherAccount()).toEqual({ placedWith: 'email', signsInWith: null })
    // Once that account has a confirmed address of its own, a code can be sent there.
    await db.update(schema.users).set({ email: 'ananya.rao@example.in', emailVerifiedAt: new Date() }).where(eq(schema.users.id, ananya!.id))
    expect(await ordersInAnotherAccount()).toEqual({ placedWith: 'email', signsInWith: 'email' })
    await db.update(schema.users).set({ email: ananya!.email, emailVerifiedAt: ananya!.emailVerifiedAt }).where(eq(schema.users.id, ananya!.id))
    await db.delete(schema.users).where(eq(schema.users.id, byEmail!.id))
  })

  it('the delivery code goes by email, and the order’s pages say so', async () => {
    const { asBrowser, newBrowser, office, db, schema, getSettings, trackOrder } = shop
    expect((await getSettings()).delivery.deliveryCode).toBe('shop')
    const shirt = await office.variant('the-poplin-shirt', 'White', 'M')
    const order = await office.place([{ id: shirt.id }], { method: 'cod' })
    const shipment = await office.packAndShip(order.number, office.nextAwb())
    const [email] = await office.sent(order.email, 'order-dispatched')
    expect(email!.body).toContain(`Your delivery code is ${shipment.deliveryCode}.`)
    expect(email!.body).not.toMatch(/to your mobile number|SMS/)
    expect(await asBrowser(newBrowser(), () => trackOrder(order.number, order.mobile))).toMatchObject({ ok: true, order: { codeKind: 'shop', reach: { email: true, mobile: null } } })
    // The words for the mobile number are kept in the office, and never tried.
    const [sms] = await db.select().from(schema.outbox).where(eq(schema.outbox.recipient, order.mobile))
    expect(sms).toMatchObject({ channel: 'sms', nextAttemptAt: null, sentAt: null })
  })

  it('Notify me takes an email address only', async () => {
    const { office, notifyMeAction, db, schema } = shop
    const shirt = await office.variant('the-linen-shirt', 'White', 'M')
    await office.setStock(shirt.id, 0)
    expect(await notifyMeAction(shirt.id, '98200 41873')).toEqual({ ok: false, message: 'Enter an email address.' })
    expect(await notifyMeAction(shirt.id, 'meera.iyer@example.in')).toMatchObject({ ok: true })
    expect((await db.select().from(schema.notifyRequests).where(eq(schema.notifyRequests.variantId, shirt.id))).map((r) => r.contact)).toEqual(['meera.iyer@example.in'])
  })

  it('a request left with a mobile number earlier waits for an SMS provider instead of being used up', async () => {
    const { office, db, schema, waiting, stock } = shop
    const shirt = await office.variant('the-linen-shirt', 'White', 'L')
    await office.setStock(shirt.id, 0)
    const asked = { variantId: shirt.id }
    await db.insert(schema.notifyRequests).values([
      { ...asked, contact: '+919820041873' },
      { ...asked, contact: 'kavya.nair@example.in' },
    ])
    const answered = async () => (await db.select().from(schema.notifyRequests).where(eq(schema.notifyRequests.variantId, shirt.id)).orderBy(schema.notifyRequests.contact)).map((r) => [r.contact, r.notifiedAt !== null])
    await office.setStock(shirt.id, 5)
    expect(await db.transaction((tx) => waiting.notifyBackInStock(tx, [shirt.id]))).toBe(1)
    expect(await answered()).toEqual([['+919820041873', false], ['kavya.nair@example.in', true]])
    expect(await db.select().from(schema.outbox).where(eq(schema.outbox.template, 'back-in-stock'))).toMatchObject([{ channel: 'email', recipient: 'kavya.nair@example.in' }])
    expect(await stock.getStockVariant(shirt.id)).toMatchObject({ waiting: 1, waitingForSms: 1 })

    // The scheduled job answers what a change of stock could not, and leaves this one waiting too.
    await db.insert(schema.notifyRequests).values({ ...asked, contact: 'rohan.das@example.in' })
    expect(await waiting.answerWaitingRequests()).toBe(1)
    expect(await waiting.answerWaitingRequests()).toBe(0)
    expect(await answered()).toEqual([['+919820041873', false], ['kavya.nair@example.in', true], ['rohan.das@example.in', true]])

    // Once an SMS provider is connected, the next run answers it.
    vi.resetModules()
    vi.doMock('@/server/senders', async (original) => ({ ...(await original<typeof import('@/server/senders')>()), reaches: () => true }))
    expect(await (await import('@/server/back-in-stock')).answerWaitingRequests()).toBe(1)
    vi.doUnmock('@/server/senders')
    expect((await answered())[0]).toEqual(['+919820041873', true])
    expect(await db.select().from(schema.outbox).where(eq(schema.outbox.recipient, '+919820041873'))).toMatchObject([{ channel: 'sms', template: 'back-in-stock' }])
  })
})

describe('the Overview', () => {
  it('lists the messages that could not be sent in the last days, and says when the provider takes none', async () => {
    const { db, schema, overviewWork } = shop
    await db.delete(schema.outbox)
    const message = { channel: 'email', recipient: 'meera.iyer@example.in', template: 'order-dispatched', subject: 'Your order SF-0420 has been dispatched', body: 'Order SF-0420 is on its way.' } as const
    expect(await overviewWork()).toMatchObject({ failed: { total: 0, rows: [] }, held: null })
    await db.insert(schema.outbox).values([
      { ...message, failedAt: sql`now() - interval '1 hour'`, problem: 'address' },
      { ...message, template: 'refund-issued', failedAt: sql`now() - interval '6 days'`, problem: 'refused', problemDetail: 'The subject is empty.' },
      // Long ago, a code that has expired, and one that has gone.
      { ...message, failedAt: sql`now() - interval '8 days'`, problem: 'address' },
      { ...message, template: 'sign-in-code', failedAt: sql`now()`, problem: 'address' },
      { ...message, sentAt: sql`now()` },
      // Waiting for the provider.
      { ...message, nextAttemptAt: sql`now() + interval '10 minutes'`, problem: 'quota' },
    ])
    const work = await overviewWork()
    expect(work.failed.total).toBe(2)
    expect(work.failed.rows.map((m) => [m.template, m.problem])).toEqual([
      ['order-dispatched', 'The address was not accepted. Please check it with the customer.'],
      ['refund-issued', 'The provider did not accept this message.'],
    ])
    expect(work.held).toEqual({ messages: 1, problem: 'The provider’s sending limit has been reached.' })
    expect((await overviewWork(1)).failed).toMatchObject({ total: 2, rows: [{ template: 'order-dispatched' }] })
  })
})
