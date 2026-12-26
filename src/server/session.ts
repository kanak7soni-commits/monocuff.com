import 'server-only'

import { createHash, randomBytes } from 'node:crypto'
import { and, eq, gt, isNull, or, sql } from 'drizzle-orm'
import { io } from 'next/cache'
import { cookies } from 'next/headers'
import { cache } from 'react'
import { customersAddress } from '@/lib/given-name'
import { db, type Tx } from './db/client'
import { addresses, cartLines, carts, orders, sessions, users, wishlistItems } from './db/schema'
import { env } from './env'
import { saveAddresses } from './saved-addresses'
import { getSettings } from './site'
import { store } from '@/theme/store'

/**
 * One cookie identifies the browser. It holds a random token; the database stores only its
 * SHA-256, so a leaked database cannot be used to hijack sessions. Anonymous sessions carry a
 * bag and wishlist; signing in rotates the token and moves those to the account.
 */

export const SESSION_COOKIE = store.storageKeys.session
const SESSION_DAYS = 90

export interface Viewer {
  sessionId: string
  userId: string | null
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

async function cookieToken(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value
}

/** The current session, or null. Safe in Server Components (read-only). Deduplicated per request. */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const token = await cookieToken()
  // What a page reads next may look at the clock (a sale that begins or ends: ./sale-dates.ts), which no page prepared ahead of its visit may hold.
  await io()
  if (!token) return null
  const id = hashToken(token)
  const [row] = await db
    .select({ id: sessions.id, userId: sessions.userId })
    .from(sessions)
    .where(and(eq(sessions.id, id), gt(sessions.expiresAt, sql`now()`)))
    .limit(1)
  return row ? { sessionId: row.id, userId: row.userId } : null
})

export const getSignedInUser = cache(async () => {
  const viewer = await getViewer()
  if (!viewer?.userId) return null
  const [user] = await db.select().from(users).where(eq(users.id, viewer.userId)).limit(1)
  return user ?? null
})

async function writeCookie(token: string) {
  ;(await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DAYS * 86_400,
  })
}

async function createSession(userId: string | null, tx: Tx | typeof db = db): Promise<Viewer> {
  const token = randomBytes(32).toString('base64url')
  const id = hashToken(token)
  await tx.insert(sessions).values({ id, userId, expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000) })
  await writeCookie(token)
  return { sessionId: id, userId }
}

/** For Server Actions and Route Handlers only: returns the session, creating one if needed. */
export async function requireViewer(): Promise<Viewer> {
  const existing = await getViewer()
  if (existing) return existing
  return createSession(null)
}

/**
 * Attach the browser to an account. The token is rotated (no session fixation) and the
 * anonymous bag and wishlist are merged into the account's, as are orders placed as a guest in
 * this browser with the mobile number or email address the account signs in with.
 */
export async function signInAs(userId: string): Promise<void> {
  const previous = await getViewer()
  const { maxPerItem } = (await getSettings()).policies
  await db.transaction(async (tx) => {
    if (previous) await mergeIntoUser(tx, previous.sessionId, userId, maxPerItem)
    const { sessionId } = await createSession(userId, tx)
    // One begun and not paid for stays with this browser, whoever it is going to: checkout goes on with it, and the next order takes its place.
    if (previous) await tx.update(orders).set({ sessionId }).where(and(eq(orders.sessionId, previous.sessionId), isNull(orders.userId), isNull(orders.placedAt)))
    // Signing in keeps an account from being closed as unused (./unused-accounts.ts).
    await tx.update(users).set({ lastSignedInAt: sql`now()`, closingNoticeAt: null }).where(eq(users.id, userId))
    if (previous) await tx.delete(sessions).where(eq(sessions.id, previous.sessionId))
  })
}

/**
 * Forgets the session in this browser first, then on the server. On a shared computer the cookie
 * is what matters: if the database cannot be reached for a moment, the browser is still signed
 * out, and the session's row (whose token no browser holds any more) simply expires.
 */
export async function signOut(): Promise<void> {
  const jar = await cookies()
  const token = jar.get(SESSION_COOKIE)?.value
  jar.delete(SESSION_COOKIE)
  if (!token) return
  try {
    await db.delete(sessions).where(eq(sessions.id, hashToken(token)))
  } catch (error) {
    console.error('[session] signed out in the browser; the session row could not be deleted now', error)
  }
}

async function mergeIntoUser(tx: Tx, sessionId: string, userId: string, maxPerItem: number) {
  const [anonCart] = await tx.select().from(carts).where(eq(carts.sessionId, sessionId)).limit(1)
  if (anonCart) {
    const [userCart] = await tx.select().from(carts).where(eq(carts.userId, userId)).limit(1)
    if (!userCart) {
      await tx.update(carts).set({ userId, sessionId: null }).where(eq(carts.id, anonCart.id))
    } else {
      const lines = await tx.select().from(cartLines).where(eq(cartLines.cartId, anonCart.id))
      for (const line of lines) {
        await tx
          .insert(cartLines)
          .values({ cartId: userCart.id, variantId: line.variantId, quantity: line.quantity })
          .onConflictDoUpdate({
            target: [cartLines.cartId, cartLines.variantId],
            set: { quantity: sql`least(${cartLines.quantity} + excluded.quantity, ${maxPerItem}::int)` },
          })
      }
      // The code entered last is the one to keep, as the bag in this browser is.
      if (anonCart.discountCode) await tx.update(carts).set({ discountCode: anonCart.discountCode }).where(eq(carts.id, userCart.id))
      await tx.delete(carts).where(eq(carts.id, anonCart.id))
    }
  }
  // By product and colour: one the account has already takes the size chosen in this browser.
  const anonWishlist = await tx.select().from(wishlistItems).where(eq(wishlistItems.sessionId, sessionId))
  for (const { productId, colourId, size, createdAt } of anonWishlist) {
    await tx
      .insert(wishlistItems)
      .values({ userId, productId, colourId, size, createdAt })
      .onConflictDoUpdate({ target: [wishlistItems.userId, wishlistItems.productId, wishlistItems.colourId], set: { size: sql`coalesce(excluded.size, ${wishlistItems.size})` } })
  }
  await tx.delete(wishlistItems).where(and(eq(wishlistItems.sessionId, sessionId), isNull(wishlistItems.userId)))

  // The session is deleted on sign-in, so a guest order would otherwise be out of reach (its
  // confirmation, payment and tracking). Only orders given the number or address that signs in move.
  const [user] = await tx.select({ mobile: users.mobile, email: users.email, confirmed: users.emailVerifiedAt }).from(users).where(eq(users.id, userId)).limit(1)
  const own = [
    user?.mobile ? eq(orders.mobile, user.mobile) : undefined,
    user?.email && user.confirmed ? eq(sql`lower(${orders.email})`, user.email) : undefined,
  ].filter((match) => match !== undefined)
  if (own.length) {
    const joined = await tx
      .update(orders)
      .set({ userId })
      .where(and(eq(orders.sessionId, sessionId), isNull(orders.userId), or(...own)))
      .returning({ createdAt: orders.createdAt, email: orders.email, mobile: orders.mobile, shippingAddress: orders.shippingAddress, billingAddress: orders.billingAddress, gstin: orders.gstin })
    const latest = joined.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0]
    if (latest) await takeDetails(tx, userId, latest)
  }
}

/**
 * What an account does not have yet, from the latest order that joined it as its customer signed in, as
 * checkout keeps it for one who is signed in: the name, the email address (to write to, never to sign in
 * with, and only when no other account has it) and the first saved address. What the account has already
 * stays.
 */
async function takeDetails(tx: Tx, userId: string, order: Pick<typeof orders.$inferSelect, 'email' | 'mobile' | 'shippingAddress' | 'billingAddress' | 'gstin' | 'createdAt'>) {
  const email = order.email.trim().toLowerCase()
  await tx.update(users).set({ name: customersAddress(order).fullName }).where(and(eq(users.id, userId), isNull(users.name)))
  const [another] = email ? await tx.select({ id: users.id }).from(users).where(eq(sql`lower(${users.email})`, email)).limit(1) : [true]
  if (!another) await tx.update(users).set({ email, emailVerifiedAt: null }).where(and(eq(users.id, userId), isNull(users.email)))
  const [saved] = await tx.select({ id: addresses.id }).from(addresses).where(eq(addresses.userId, userId)).limit(1)
  if (!saved) await saveAddresses(tx, userId, order)
}
