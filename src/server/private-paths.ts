import 'server-only'

import { createHash } from 'node:crypto'
import { and, eq, gt, or, sql } from 'drizzle-orm'
import { db } from './db/client'
import { orders, sessions } from './db/schema'
import { SESSION_COOKIE } from './session'

/**
 * Who may open the account and an order's private pages (/account/…, /invoice/TN-0396), decided
 * from the session cookie alone. src/proxy.ts asks before any page renders: once a page has begun
 * streaming its shell the status is already 200, so a signed-out visitor could only be sent on by
 * the browser, and another customer's order could only be answered with the not-found page under
 * a 200. Here they get a real 307 to sign in, or a real 404.
 *
 * The pages still check for themselves (requireAccount, getOrderForViewer); this decides only the
 * status, and mirrors their rules: the account needs a signed-in customer, and an order is the
 * viewer's when it was placed by their account or in this browser session.
 */

export type PrivatePathVerdict = 'allow' | 'sign-in' | 'not-found'

const ORDER_NUMBER = /^TN-\d{4,}$/

/** The session the cookie's token belongs to; the database keeps only its SHA-256 (see session.ts). */
async function sessionFor(token: string | undefined): Promise<{ id: string; userId: string | null } | null> {
  if (!token) return null
  const id = createHash('sha256').update(token).digest('hex')
  const [row] = await db
    .select({ id: sessions.id, userId: sessions.userId })
    .from(sessions)
    .where(and(eq(sessions.id, id), gt(sessions.expiresAt, sql`now()`)))
    .limit(1)
  return row ?? null
}

async function owns(viewer: { id: string; userId: string | null }, number: string): Promise<boolean> {
  const owner = viewer.userId ? or(eq(orders.userId, viewer.userId), eq(orders.sessionId, viewer.id)) : eq(orders.sessionId, viewer.id)
  const [row] = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.number, number), owner))
    .limit(1)
  return Boolean(row)
}

/**
 * `segments` is the path split on "/" (["account", "orders", "TN-0396"]); `cookies` the request's
 * cookies. Paths outside the account and the invoices are always allowed.
 */
export async function privatePathVerdict(
  segments: readonly string[],
  cookies: { get(name: string): { value: string } | undefined },
): Promise<PrivatePathVerdict> {
  const [first, second, third] = segments
  const token = cookies.get(SESSION_COOKIE)?.value
  if (first === 'account') {
    const viewer = await sessionFor(token)
    if (!viewer?.userId) return 'sign-in'
    if (second !== 'orders') return 'allow'
    if (!third || !ORDER_NUMBER.test(third)) return 'not-found'
    return (await owns(viewer, third)) ? 'allow' : 'not-found'
  }
  if (first === 'invoice') {
    if (!second || !ORDER_NUMBER.test(second)) return 'not-found'
    const viewer = await sessionFor(token)
    if (viewer && (await owns(viewer, second))) return 'allow'
    // Signed out (from an email or a bookmark): sign in, then come back. Whether the order exists
    // is not given away, since every signed-out visitor is asked the same.
    return viewer?.userId ? 'not-found' : 'sign-in'
  }
  return 'allow'
}
