import { execSync } from 'node:child_process'
import { and, count, desc, eq, sql } from 'drizzle-orm'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, jar, newBrowser } from './setup'
import { addOrder, getAccountDetails, ORDER_NOT_ADDED, updateDetails } from '@/server/account'
import { listMessages } from '@/server/admin/messages'
import { sendCode, sendEmailCode, verifyCode, verifyEmailCode } from '@/server/auth'
import { addToBag } from '@/server/cart'
import { db } from '@/server/db/client'
import { orders, otpChallenges, outbox, products, rateLimitHits, users, variants } from '@/server/db/schema'
import { listOrdersForUser, placeOrder } from '@/server/orders'
import { getSignedInUser, signInAs } from '@/server/session'
import { TRACK_LIMIT } from '@/server/track'

/*
 * Signing in with a code sent by email (src/server/auth.ts): what a confirmed address opens, and
 * what one that was only typed never does. Codes by SMS are in flows.test.ts and security.test.ts.
 */

const env = { ...process.env }

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env, stdio: 'pipe' })
})
beforeEach(() => jar.clear())
afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

const ANANYA = { mobile: '+919820041873', email: 'ananya.rao@gmail.com' }

/** The code sent last to this number or address. */
async function codeFor(recipient: string): Promise<string> {
  const [message] = await db
    .select({ body: outbox.body })
    .from(outbox)
    .where(and(eq(outbox.recipient, recipient), eq(outbox.template, 'sign-in-code')))
    .orderBy(desc(outbox.createdAt))
    .limit(1)
  return message!.body.match(/\d{6}/)![0]
}

/** Signs in by email, as one browser does it. */
async function signInByEmail(email: string) {
  const address = email.trim().toLowerCase()
  await db.delete(otpChallenges).where(eq(otpChallenges.email, address))
  expect(await sendEmailCode(email)).toEqual({ ok: true, resendInSeconds: 30 })
  return verifyEmailCode(email, await codeFor(address))
}

async function order(contact: { email: string; mobile: string }) {
  const [shirt] = await db
    .select({ id: variants.id })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(products.slug, 'the-band-collar-linen'), sql`${variants.stock} > 1`))
    .limit(1)
  await addToBag(shirt!.id)
  const placed = await placeOrder({
    email: contact.email,
    mobile: contact.mobile,
    whatsappUpdates: false,
    newsletter: false,
    address: { fullName: 'Meera Iyer', pin: '400001', line1: '12 Ballard Estate', line2: 'Fort', landmark: '', city: 'Mumbai', stateCode: '27' },
    billingSame: true,
    deliveryMethod: 'standard',
    payment: { method: 'cod' },
  })
  if (!placed.ok) throw new Error(placed.message)
  return placed.orderNumber
}

describe('a code sent by email', () => {
  it('opens an account the first time and the same account after that, however the address is typed', async () => {
    expect(await signInByEmail('meera.iyer@example.in')).toEqual({ ok: true, isNewCustomer: true })
    const first = await getSignedInUser()
    expect(first).toMatchObject({ email: 'meera.iyer@example.in', mobile: null })
    expect(first!.emailVerifiedAt).toBeInstanceOf(Date)

    jar.clear()
    expect(await signInByEmail(' Meera.Iyer@Example.in ')).toEqual({ ok: true, isNewCustomer: false })
    expect((await getSignedInUser())!.id).toBe(first!.id)
  })

  it('says in the email what the code is for, and hides it from staff', async () => {
    await sendEmailCode('kavya.nair@example.in')
    const [email] = await db.select().from(outbox).where(eq(outbox.recipient, 'kavya.nair@example.in'))
    expect(email).toMatchObject({ channel: 'email', template: 'sign-in-code', subject: 'Your Stitchford sign-in code' })
    expect(email!.body).toMatch(/^Your sign-in code is \d{6}\.\n\nEnter it on the sign-in page within 10 minutes\./)
    const code = await codeFor('kavya.nair@example.in')
    const listed = await listMessages({ q: 'kavya.nair@example.in' })
    expect(listed.rows[0]!.body).toContain('Your sign-in code is ••••••.')
    expect(JSON.stringify(listed)).not.toContain(code)
  })

  it('refuses what is not an email address, a wrong code and a code for another address', async () => {
    expect(await sendEmailCode('kavya at example')).toEqual({ ok: false, message: 'Enter an email address, for example name@example.in.' })
    await db.delete(otpChallenges)
    await sendEmailCode('kavya.nair@example.in')
    const code = await codeFor('kavya.nair@example.in')
    expect(await verifyEmailCode('kavya.nair@example.in', '12345')).toEqual({ ok: false, message: 'Enter the 6-digit code sent to your email address.' })
    expect(await verifyEmailCode('kavya.nair@example.in', code === '000000' ? '111111' : '000000')).toEqual({ ok: false, message: 'Incorrect code. 4 attempts remaining.' })
    expect((await verifyEmailCode('someone.else@example.in', code)).ok).toBe(false)
    expect((await verifyEmailCode('kavya.nair@example.in', code)).ok).toBe(true)
    // A code signs in once.
    expect((await verifyEmailCode('kavya.nair@example.in', code)).ok).toBe(false)
  })

  it('goes with the codes sent before it: none of them opens the account once the customer has signed in', async () => {
    const address = 'rohan.das@example.in'
    await sendEmailCode(address)
    const earlier = await codeFor(address)
    await db.update(otpChallenges).set({ createdAt: sql`${otpChallenges.createdAt} - interval '40 seconds'` }).where(eq(otpChallenges.email, address))
    await sendEmailCode(address)
    const last = await codeFor(address)
    const someone = newBrowser()
    expect((await asBrowser(someone, () => verifyEmailCode(address, earlier === last ? '000000' : earlier))).ok).toBe(false)
    expect((await verifyEmailCode(address, last)).ok).toBe(true)
    expect(await asBrowser(someone, () => verifyEmailCode(address, earlier))).toEqual({ ok: false, message: 'This code has expired. Please request a new code.' })
  })

  it('is sent once when the same address asks many times at once', async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => asBrowser(newBrowser(), () => sendEmailCode('burst@example.in'))))
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    const [sent] = await db.select({ n: count() }).from(outbox).where(eq(outbox.recipient, 'burst@example.in'))
    expect(sent!.n).toBe(1)
  })
})

describe('what was only typed signs no one in', () => {
  it('an email address in another customer’s details opens an account of its own', async () => {
    const [ananya] = await db.select().from(users).where(eq(users.mobile, ANANYA.mobile))
    expect(ananya).toMatchObject({ email: ANANYA.email, emailVerifiedAt: null })
    expect(await signInByEmail(ANANYA.email)).toEqual({ ok: true, isNewCustomer: true })
    const signedIn = await getSignedInUser()
    expect(signedIn!.id).not.toBe(ananya!.id)
    expect(await listOrdersForUser(signedIn!.id)).toHaveLength(0)
    // Her account keeps the address her order confirmations go to, and may still change it.
    jar.clear()
    await signInAs(ananya!.id)
    expect(await getAccountDetails()).toMatchObject({ email: ANANYA.email, emailSignsIn: false })
    expect((await updateDetails({ email: 'meera.iyer@example.in' })).ok).toBe(true)
    expect((await updateDetails({ email: ANANYA.email })).ok).toBe(true)
  })

  it('a mobile number given at checkout stays with the order, so its owner does not open this account', async () => {
    await signInByEmail('rohan.shah@example.in')
    const rohan = await getSignedInUser()
    const number = await order({ email: 'rohan.shah@example.in', mobile: '98330 55667' })
    expect(await db.select({ mobile: orders.mobile, userId: orders.userId }).from(orders).where(eq(orders.number, number))).toEqual([{ mobile: '+919833055667', userId: rohan!.id }])
    expect(await getSignedInUser()).toMatchObject({ id: rohan!.id, mobile: null, name: 'Meera Iyer' })

    jar.clear()
    await sendCode('98330 55667')
    expect(await verifyCode('98330 55667', await codeFor('+919833055667'))).toEqual({ ok: true, isNewCustomer: true })
    const relative = await getSignedInUser()
    expect(relative!.id).not.toBe(rohan!.id)
    expect(await listOrdersForUser(relative!.id)).toHaveLength(0)
  })

  it('the address that signs in cannot be changed by whoever is signed in', async () => {
    await signInByEmail('rohan.shah@example.in')
    const refused = await updateDetails({ email: 'someone.else@example.in' })
    expect(refused).toMatchObject({ ok: false, fieldErrors: { email: expect.stringMatching(/^You sign in with this email address\. To change it, please call customer care on /) } })
    expect((await updateDetails({ email: '' })).ok).toBe(false)
    expect(await updateDetails({ name: 'Rohan Shah' })).toMatchObject({ ok: true, details: { name: 'Rohan Shah', email: 'rohan.shah@example.in', emailSignsIn: true, mobile: null } })
  })
})

describe('orders placed as a guest in this browser', () => {
  it('join the account when they were given the address that signs in, and only then', async () => {
    const own = await order({ email: 'Farah.Khan@example.in', mobile: '98110 44556' })
    const other = await order({ email: 'office@example.in', mobile: '98110 44556' })
    await signInByEmail('farah.khan@example.in')
    const farah = await getSignedInUser()
    expect((await listOrdersForUser(farah!.id)).map((o) => o.number)).toEqual([own])
    expect(await db.select({ userId: orders.userId }).from(orders).where(eq(orders.number, other))).toEqual([{ userId: null }])
  })
})

describe('an order placed as a guest in another browser', () => {
  it('is added by its number when it has a contact that signs in, and any other answer is the same', async () => {
    const own = await order({ email: 'leela.das@example.in', mobile: '98110 55001' })
    const typed = await order({ email: 'office@example.in', mobile: '98110 55002' })
    jar.clear()
    expect(await addOrder(own)).toMatchObject({ ok: false, message: expect.stringContaining('sign in') })
    await signInByEmail('leela.das@example.in')
    const leela = (await getSignedInUser())!
    expect(await listOrdersForUser(leela.id)).toEqual([])
    // The number was only typed: no code has confirmed it for this account.
    for (const number of [typed, 'SF-9999']) expect(await addOrder(number)).toEqual({ ok: false, message: ORDER_NOT_ADDED })
    expect(await addOrder('x')).toMatchObject({ ok: false, fieldErrors: { number: expect.any(String) } })
    expect(await addOrder(own.toLowerCase().replace('-', ' '))).toEqual({ ok: true, number: own })
    expect((await listOrdersForUser(leela.id)).map((o) => o.number)).toEqual([own])
    // Again, or from somebody else: the same answer.
    expect(await addOrder(own)).toEqual({ ok: false, message: ORDER_NOT_ADDED })
    expect((await getSignedInUser())?.name).toBeNull()
  })

  it('is looked for as often as Track an order allows', async () => {
    jar.clear()
    await signInByEmail('leela.das@example.in')
    await db.delete(rateLimitHits)
    for (let n = 0; n < TRACK_LIMIT; n++) expect(await addOrder('SF-9998')).toEqual({ ok: false, message: ORDER_NOT_ADDED })
    expect(await addOrder('SF-9998')).toMatchObject({ ok: false, message: expect.stringContaining('limit of 10 order searches') })
  })
})

describe('once the shop sends emails and no SMS', () => {
  it('a code by SMS is refused with the way to sign in, and one by email is sent', async () => {
    vi.resetModules()
    vi.stubEnv('MESSAGE_PROVIDER', 'resend')
    vi.stubEnv('RESEND_API_KEY', 're_test_key')
    vi.stubEnv('RESEND_API_URL', 'http://127.0.0.1:9')
    const auth = await import('@/server/auth')
    expect(await auth.sendCode('98330 11223')).toEqual({ ok: false, message: 'Sign-in codes by SMS are currently unavailable. Please use your email address instead.' })
    const [sms] = await db.select({ n: count() }).from(outbox).where(eq(outbox.recipient, '+919833011223'))
    expect(sms!.n).toBe(0)
    expect(await auth.sendEmailCode('lata.menon@example.in')).toMatchObject({ ok: true })
    const [email] = await db.select().from(outbox).where(eq(outbox.recipient, 'lata.menon@example.in'))
    expect(email!.nextAttemptAt).toBeInstanceOf(Date)
  })
})
