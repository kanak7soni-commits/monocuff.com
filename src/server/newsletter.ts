import 'server-only'

import { createHmac, timingSafeEqual } from 'node:crypto'
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { absoluteUrl } from '@/lib/metadata'
import { db, type Tx } from './db/client'
import { newsletterSubscribers, users } from './db/schema'
import { env } from './env'

/**
 * Joining and leaving the newsletter, wherever it happens: the footer, checkout, the account, the office,
 * and the unsubscribe page (/unsubscribe/<link>), which a signed link opens without signing in.
 */

/**
 * Adds an address to the list. One that has unsubscribed joins again, from now, only when it is known to
 * be the person's (`theirs`): the address their account signs in with, the one their order goes to, or one
 * whose owner has asked staff. Otherwise it stays unsubscribed, because anybody can type an address in the
 * footer or in an account. Answers since when the address has agreed to the newsletter, or null when it
 * does not receive it.
 */
export async function subscribe(
  tx: Tx | typeof db,
  email: string,
  source: string,
  { theirs = false, now = new Date() }: { theirs?: boolean; now?: Date } = {},
): Promise<Date | null> {
  const address = email.toLowerCase()
  const joining = tx.insert(newsletterSubscribers).values({ email: address, source, consentAt: now })
  await (theirs
    ? joining.onConflictDoUpdate({
        target: newsletterSubscribers.email,
        set: { unsubscribedAt: null, consentAt: now, source },
        setWhere: isNotNull(newsletterSubscribers.unsubscribedAt),
      })
    : joining.onConflictDoNothing())
  const [receives] = await tx
    .select({ since: newsletterSubscribers.consentAt })
    .from(newsletterSubscribers)
    .where(and(eq(newsletterSubscribers.email, address), isNull(newsletterSubscribers.unsubscribedAt)))
  return receives?.since ?? null
}

/** Marks an address as left, keeping the date, and withdraws the choice in the account that has it. False when it was not on the list. */
export async function leaveNewsletter(tx: Tx | typeof db, email: string, now: Date = new Date()): Promise<boolean> {
  const address = email.toLowerCase()
  const left = await tx
    .update(newsletterSubscribers)
    .set({ unsubscribedAt: now })
    .where(and(eq(newsletterSubscribers.email, address), isNull(newsletterSubscribers.unsubscribedAt)))
    .returning({ email: newsletterSubscribers.email })
  await tx.update(users).set({ marketingEmailConsentAt: null }).where(eq(sql`lower(${users.email})`, address))
  return left.length > 0
}

/* ───────────────────────── The unsubscribe link ───────────────────────── */

const signature = (email: string) => createHmac('sha256', env.SESSION_SECRET).update(`unsubscribe:${email}`).digest('base64url').slice(0, 32)

/** The address of an unsubscribe page for one subscriber, for the emails of a mailing service. */
export function unsubscribeUrl(email: string): string {
  const address = email.toLowerCase()
  return absoluteUrl(`/unsubscribe/${Buffer.from(address).toString('base64url')}.${signature(address)}`)
}

/** The address an unsubscribe link was made for, or null when the link was not made by the shop. */
export function unsubscribeEmail(link: string): string | null {
  const [name = '', signed = ''] = link.split('.')
  const email = Buffer.from(name, 'base64url').toString('utf8')
  const expected = Buffer.from(signature(email))
  const given = Buffer.from(signed)
  return email && given.length === expected.length && timingSafeEqual(given, expected) ? email : null
}
