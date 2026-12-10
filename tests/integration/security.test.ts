import { execSync } from 'node:child_process'
import { and, count, eq, sql } from 'drizzle-orm'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, cookieOptions, jar, newBrowser } from './setup'
import { db } from '@/server/db/client'
import { cartLines, notifyRequests, orders, otpChallenges, outbox, payments, products, rateLimitHits, sessions, users, variants, wishlistItems } from '@/server/db/schema'
import { hashPassword, sendCode, signInWithPassword } from '@/server/auth'
import { addToBag, getCart, moveLineToWishlist, removeLine, setLineQuantity } from '@/server/cart'
import { placeOrder } from '@/server/orders'
import { takeRate } from '@/server/rate-limit'
import { getViewer, requireViewer, SESSION_COOKIE, signInAs, signOut } from '@/server/session'

/*
 * Security: who can change what, the session cookie, and the limits on things that can be tried
 * over and over (sign-in codes, passwords), including requests sent all at the same moment.
 */

const env = { ...process.env }

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env, stdio: 'pipe' })
})
beforeEach(() => {
  jar.clear()
  cookieOptions.clear()
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.doUnmock('@/server/env')
  vi.resetModules()
})

const ANANYA = '+919820041873'
const KABIR = '+919811027364'

async function userId(mobile: string) {
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.mobile, mobile))
  if (!user) throw new Error(`no user ${mobile}`)
  return user.id
}

async function variantId(slug: string, size: string) {
  const [row] = await db
    .select({ id: variants.id })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(products.slug, slug), eq(variants.size, size), sql`${variants.stock} > 0`))
    .limit(1)
  if (!row) throw new Error(`no variant ${slug} ${size}`)
  return row.id
}


describe('the session cookie', () => {
  it('is HTTP-only, same-site and lasts 90 days, and is not readable by scripts', async () => {
    await requireViewer()
    expect(jar.get(SESSION_COOKIE)).toMatch(/^[\w-]{43}$/)
    expect(cookieOptions.get(SESSION_COOKIE)).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/', maxAge: 90 * 86_400, secure: false })
    // The database keeps only a hash of the token, so a copy of it cannot be used as a cookie.
    const [row] = await db.select({ id: sessions.id }).from(sessions).where(eq(sessions.id, jar.get(SESSION_COOKIE)!))
    expect(row).toBeUndefined()
  })

  it('is sent over HTTPS only in production', async () => {
    vi.resetModules()
    vi.stubEnv('NODE_ENV', 'production')
    const session = await import('@/server/session')
    await session.requireViewer()
    expect(cookieOptions.get(session.SESSION_COOKIE)).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax' })
  })

  it('is replaced on signing in and forgotten on signing out', async () => {
    const guest = await requireViewer()
    const guestToken = jar.get(SESSION_COOKIE)
    await signInAs(await userId(KABIR))
    const signedIn = await getViewer()
    expect(jar.get(SESSION_COOKIE)).not.toBe(guestToken)
    expect(signedIn?.sessionId).not.toBe(guest.sessionId)
    // The token from before signing in no longer opens anything.
    expect(await db.select().from(sessions).where(eq(sessions.id, guest.sessionId))).toHaveLength(0)

    await signOut()
    expect(jar.has(SESSION_COOKIE)).toBe(false)
    expect(await db.select().from(sessions).where(eq(sessions.id, signedIn!.sessionId))).toHaveLength(0)
  })

  it('is forgotten by the browser on signing out even while the database is out of reach', async () => {
    await signInAs(await userId(KABIR))
    const unreachable = vi.spyOn(db, 'delete').mockImplementation(() => {
      throw new Error('connect ECONNREFUSED 127.0.0.1:5432')
    })
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await expect(signOut()).resolves.toBeUndefined()
    } finally {
      unreachable.mockRestore()
      quiet.mockRestore()
    }
    expect(jar.has(SESSION_COOKIE)).toBe(false)
  })
})

describe('the bag belongs to its browser', () => {
  it('never lets another shopper change, move or remove a line in someone else’s bag', async () => {
    const ananya = newBrowser()
    const line = await asBrowser(ananya, async () => {
      await signInAs(await userId(ANANYA))
      const added = await addToBag(await variantId('the-band-collar-linen', 'M'))
      if (!added.ok) throw new Error(added.message)
      return added.cart.lines[0]!
    })

    const stranger = newBrowser()
    await asBrowser(stranger, async () => {
      await addToBag(await variantId('the-poplin-shirt', 'L'))
      const gone = { ok: false, message: 'That item is no longer in your bag.' }
      expect(await setLineQuantity(line.id, 3)).toEqual(gone)
      expect(await removeLine(line.id)).toEqual(gone)
      expect(await moveLineToWishlist(line.id)).toEqual(gone)
      // The stranger's own bag holds only what they added.
      expect((await getCart()).lines.map((l) => l.name)).toEqual(['The Poplin Shirt'])
    })

    const [kept] = await db.select().from(cartLines).where(eq(cartLines.id, line.id))
    expect(kept).toMatchObject({ quantity: 1 })
  })
})

describe('a piece not yet on the shop (a draft)', () => {
  async function asDraft<T>(slug: string, fn: (ids: { productId: number; variantId: number }) => Promise<T>) {
    const [row] = await db
      .select({ productId: products.id, variantId: variants.id, status: products.status })
      .from(variants)
      .innerJoin(products, eq(products.id, variants.productId))
      .where(eq(products.slug, slug))
      .limit(1)
    if (!row) throw new Error(`no product ${slug}`)
    await db.update(products).set({ status: 'draft' }).where(eq(products.id, row.productId))
    try {
      return await fn(row)
    } finally {
      await db.update(products).set({ status: row.status }).where(eq(products.id, row.productId))
    }
  }

  it('takes no Notify me request and sends no message naming it, answering as an id that does not exist', async () => {
    const { notifyMeAction } = await import('@/app/actions/subscriptions')
    await asDraft('the-striped-oxford', async ({ variantId }) => {
      const refused = { ok: false, message: 'This item is no longer available.' }
      await asBrowser(newBrowser(), async () => {
        expect(await notifyMeAction(variantId, 'curious@example.in')).toEqual(refused)
        expect(await notifyMeAction(2_000_000, 'curious@example.in')).toEqual(refused)
      })
      expect(await db.select().from(notifyRequests).where(eq(notifyRequests.contact, 'curious@example.in'))).toHaveLength(0)
      expect(await db.select().from(outbox).where(eq(outbox.recipient, 'curious@example.in'))).toHaveLength(0)
    })
    // Once it is on sale, the same request is taken and confirmed.
    await asBrowser(newBrowser(), async () => {
      const [row] = await db.select({ id: variants.id }).from(variants).innerJoin(products, eq(products.id, variants.productId)).where(eq(products.slug, 'the-striped-oxford')).limit(1)
      expect((await notifyMeAction(row!.id, 'curious@example.in')).ok).toBe(true)
    })
    expect(await db.select().from(outbox).where(eq(outbox.recipient, 'curious@example.in'))).toHaveLength(1)
  })

  it('cannot be saved to a wishlist, so a heart never confirms it exists', async () => {
    const { toggleWishlistAction } = await import('@/app/actions/wishlist')
    const { getWishlist } = await import('@/server/wishlist')
    await asDraft('the-striped-oxford', async ({ productId }) => {
      await asBrowser(newBrowser(), async () => {
        expect(await toggleWishlistAction(productId)).toBe(false)
        expect(await getWishlist()).toEqual([])
      })
      expect(await db.select().from(wishlistItems).where(eq(wishlistItems.productId, productId))).toHaveLength(0)
    })
  })

  it('stays in the bag when Move to wishlist cannot save it', async () => {
    await asBrowser(newBrowser(), async () => {
      const added = await addToBag(await variantId('the-striped-oxford', 'S'))
      if (!added.ok) throw new Error(added.message)
      const line = added.cart.lines[0]!
      await asDraft('the-striped-oxford', async () => {
        expect(await moveLineToWishlist(line.id)).toEqual({ ok: false, message: 'This item is no longer available.' })
      })
      expect((await getCart()).lines.map((l) => l.id)).toEqual([line.id])
    })
  })
})

describe('the test payment controls', () => {
  async function unpaidOrder() {
    await addToBag(await variantId('the-band-collar-linen', 'L'))
    const placed = await placeOrder({
      mobile: '99000 12345',
      email: 'meera.iyer@example.in',
      whatsappUpdates: false,
      newsletter: false,
      address: { fullName: 'Meera Iyer', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', city: 'Bengaluru', stateCode: '29' },
      billingSame: true,
      deliveryMethod: 'standard',
      payment: { method: 'upi', flow: 'qr' },
    })
    if (!placed.ok || !placed.paymentId) throw new Error('order not placed')
    return placed
  }

  it('approve only the shopper’s own payment', async () => {
    const placed = await unpaidOrder()
    const { testPaymentOutcomeAction, paymentStatusAction } = await import('@/app/actions/payments')
    await asBrowser(newBrowser(), async () => {
      expect(await testPaymentOutcomeAction(placed.paymentId!, 'approve')).toEqual({ ok: false })
      expect(await paymentStatusAction(placed.paymentId!)).toBeNull()
    })
    const [order] = await db.select({ status: orders.status }).from(orders).where(eq(orders.number, placed.orderNumber))
    expect(order!.status).toBe('pending_payment')
    // The shopper who placed it can.
    expect(await testPaymentOutcomeAction(placed.paymentId!, 'approve')).toEqual({ ok: true })
    expect((await paymentStatusAction(placed.paymentId!))?.status).toBe('captured')
  })

  it('do nothing unless payments go through the test gateway', async () => {
    const placed = await unpaidOrder()
    vi.resetModules()
    vi.doMock('@/server/env', async (original) => ({ ...(await original<typeof import('@/server/env')>()), isTestPayments: false }))
    const { testPaymentOutcomeAction } = await import('@/app/actions/payments')
    expect(await testPaymentOutcomeAction(placed.paymentId!, 'approve')).toEqual({ ok: false })
    const [payment] = await db.select({ status: payments.status }).from(payments).where(eq(payments.id, placed.paymentId!))
    expect(payment!.status).toBe('pending')
  })
})

describe('limits on what can be tried again and again', () => {
  it('lets a burst of attempts sent at once through no further than the limit', async () => {
    const rules = [{ bucket: 'test:burst', key: 'one-key', max: 5, windowSeconds: 60 }]
    const verdicts = await Promise.all(Array.from({ length: 12 }, () => takeRate(rules)))
    expect(verdicts.filter((v) => v.ok)).toHaveLength(5)
    const refused = verdicts.find((v) => !v.ok)
    expect(refused).toMatchObject({ ok: false, bucket: 'test:burst' })
    expect(refused && !refused.ok && refused.retryInSeconds).toBeGreaterThan(0)
  })

  it('sends one sign-in code when the same number asks many times at once', async () => {
    const mobile = '98450 11223'
    const results = await Promise.all(Array.from({ length: 6 }, () => asBrowser(newBrowser(), () => sendCode(mobile))))
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    for (const refused of results.filter((r) => !r.ok)) {
      expect(refused).toMatchObject({ ok: false, message: expect.stringMatching(/^Please wait \d+ seconds? before asking for another code\.$/) })
    }
    const [codes] = await db.select({ n: count() }).from(otpChallenges).where(eq(otpChallenges.mobile, '+919845011223'))
    const [texts] = await db.select({ n: count() }).from(outbox).where(and(eq(outbox.recipient, '+919845011223'), eq(outbox.template, 'sign-in-code')))
    expect(codes!.n).toBe(1)
    expect(texts!.n).toBe(1)
  })

  it('counts wrong passwords sent all at once, and gives back the attempt that signs in', async () => {
    const id = await userId(KABIR)
    await db.update(users).set({ passwordHash: await hashPassword('correct horse battery') }).where(eq(users.id, id))

    const attempts = await Promise.all(
      Array.from({ length: 14 }, () => asBrowser(newBrowser(), () => signInWithPassword('kabir.mehta@gmail.com', 'wrong password'))),
    )
    const wrong = attempts.filter((a) => !a.ok && a.message === 'The email address or password is not right.')
    const limited = attempts.filter((a) => !a.ok && a.message.startsWith('Too many attempts to sign in with a password.'))
    expect(wrong).toHaveLength(10)
    expect(limited).toHaveLength(4)
    // Even the right password waits until the window has passed; the mobile number still works.
    expect(await signInWithPassword('kabir.mehta@gmail.com', 'correct horse battery')).toMatchObject({ ok: false })

    await db.delete(rateLimitHits).where(eq(rateLimitHits.bucket, 'password:email'))
    const browser = newBrowser({ 'x-real-ip': '203.0.113.7' })
    expect(await asBrowser(browser, () => signInWithPassword('kabir.mehta@gmail.com', 'correct horse battery'))).toEqual({ ok: true, isNewCustomer: false })
    // A right password is not held against the network address it came from.
    const [fromAddress] = await db.select({ n: count() }).from(rateLimitHits).where(eq(rateLimitHits.bucket, 'password:address'))
    expect(fromAddress!.n).toBe(0)
    expect(await asBrowser(browser, getViewer)).toMatchObject({ userId: id })
  })
})
