import 'server-only'

import { createHmac, timingSafeEqual } from 'node:crypto'
import { and, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm'
import { absoluteUrl } from '@/lib/metadata'
import { db, type Tx } from './db/client'
import { newsletterSubscribers, users } from './db/schema'
import { env } from './env'

/**
 * Joining and leaving the newsletter, wherever it happens: the footer, checkout, the account, the office,
 * and the unsubscribe page (/unsubscribe/<link>), which a signed link opens without signing in.
 */

/** Since when an address (lower case) receives the newsletter and where that was agreed, or null when it does not. */
async function entryOf(tx: Pick<Tx, 'select'>, address: string): Promise<{ since: Date; source: string } | null> {
  const [entry] = await tx
    .select({ since: newsletterSubscribers.consentAt, source: newsletterSubscribers.source })
    .from(newsletterSubscribers)
    .where(and(eq(newsletterSubscribers.email, address), isNull(newsletterSubscribers.unsubscribedAt)))
  return entry ?? null
}

/**
 * Puts an address (lower case) on the list. One that has unsubscribed joins again, from now, only when it is
 * known to be the person's (`theirs`): the address their account signs in with, the one their order goes to, or
 * one whose owner has asked staff. Otherwise it stays unsubscribed, because anybody can type an address in the
 * footer or in an account. False when nothing changes: it stays so, or receives the newsletter already.
 */
async function enter(tx: Tx | typeof db, address: string, source: string, { theirs, now }: { theirs: boolean; now: Date }): Promise<boolean> {
  const entered = await tx
    .insert(newsletterSubscribers)
    .values({ email: address, source, consentAt: now })
    .onConflictDoUpdate({
      target: newsletterSubscribers.email,
      set: { unsubscribedAt: null, consentAt: now, source },
      setWhere: theirs ? isNotNull(newsletterSubscribers.unsubscribedAt) : sql`false`,
    })
    .returning({ email: newsletterSubscribers.email })
  return entered.length > 0
}

/**
 * An address joins by itself: in the footer, beside an order that goes to it, or through staff (`enter`). One that
 * is on the list only because an account typed it there is its owner's from now on, and stays when that account
 * ends the newsletter. False when nothing changes.
 */
export async function subscribe(
  tx: Tx | typeof db,
  email: string,
  source: string,
  { theirs = false, now = new Date() }: { theirs?: boolean; now?: Date } = {},
): Promise<boolean> {
  const address = email.toLowerCase()
  if (await enter(tx, address, source, { theirs, now })) return true
  const accounts = await tx.select().from(users).where(and(eq(sql`lower(${users.email})`, address), isNull(users.emailVerifiedAt)))
  for (const account of accounts) {
    if (!(await accountNewsletter(tx, account))?.theirs) continue
    await tx.update(newsletterSubscribers).set({ source, consentAt: now }).where(and(eq(newsletterSubscribers.email, address), isNull(newsletterSubscribers.unsubscribedAt)))
    return true
  }
  return false
}

/** Marks an address as unsubscribed, as its owner asked, keeping the date, and withdraws the choice in every account that has it. False when it was not on the list. */
export async function leaveNewsletter(tx: Tx | typeof db, email: string, now: Date = new Date()): Promise<boolean> {
  const address = email.toLowerCase()
  const left = await tx
    .update(newsletterSubscribers)
    .set({ unsubscribedAt: now })
    .where(and(eq(newsletterSubscribers.email, address), isNull(newsletterSubscribers.unsubscribedAt)))
    .returning({ email: newsletterSubscribers.email })
  await withdrawFromAccounts(tx, address)
  return left.length > 0
}

/** Withdraws the choice of the newsletter in every account that has the address (lower case). */
export async function withdrawFromAccounts(tx: Tx | typeof db, address: string): Promise<void> {
  await tx.update(users).set({ marketingEmailConsentAt: null }).where(eq(sql`lower(${users.email})`, address))
}

/* ───────────────────────── The newsletter of an account ───────────────────────── */

type Account = Pick<typeof users.$inferSelect, 'id' | 'email' | 'emailVerifiedAt' | 'marketingEmailConsentAt'>

/**
 * Since when an account receives the newsletter and where that was agreed, or null when it does not. An address
 * its customer signs in with is theirs, however it joined the list. One that was only typed may be somebody
 * else's: the account has the newsletter once it was joined from there, and the entry on the list is `theirs`
 * only when that made it.
 */
export async function accountNewsletter(
  tx: Pick<Tx, 'select'>,
  { email, emailVerifiedAt, marketingEmailConsentAt: agreed }: Account,
): Promise<{ since: Date; source: string; theirs: boolean } | null> {
  if (!email || !(emailVerifiedAt || agreed)) return null
  const entry = await entryOf(tx, email.toLowerCase())
  if (!entry || emailVerifiedAt || !agreed) return entry && { ...entry, theirs: true }
  // Joined at checkout: beside an order of theirs only when the account agreed at that moment.
  const theirs = entry.source === 'account' || (entry.source === 'checkout' && entry.since.getTime() === agreed.getTime())
  return { since: agreed, source: theirs ? entry.source : 'account', theirs }
}

/**
 * Sets an account's newsletter: whether its customer wants it (`on`; left out, as it was), at the address the
 * account has from now on (`email`), which they or staff may have changed. A new address joins with the consent as
 * it was given. The old one leaves the list without a trace and can join again, because a change of address is no
 * wish to unsubscribe: only turning the newsletter off for the address that signs in marks it so. An address that
 * was only typed stays when it joined by itself, before or after, or when another account joined with it too.
 *
 * Answers whether the account had the newsletter and whether it has it now: not when the address has unsubscribed
 * (`enter` says when one joins again). When it was asked for (`on`) and is not given, nothing is changed.
 */
export async function setAccountNewsletter(
  tx: Tx,
  account: Account,
  { email, on, source = 'account', now }: { email: string | null; on?: boolean; source?: 'account' | 'checkout'; now: Date },
): Promise<{ had: boolean; has: boolean }> {
  const signsIn = account.emailVerifiedAt !== null
  const [was, is] = [account.email?.toLowerCase(), email?.toLowerCase()]
  const consent = await accountNewsletter(tx, account)
  const had = consent !== null
  let listed: Date | null = null
  if (is && (on ?? had)) {
    await enter(tx, is, consent?.source ?? source, { theirs: on === true && (signsIn || source === 'checkout'), now: consent?.since ?? now })
    listed = (await entryOf(tx, is))?.since ?? null
  }
  if (on && !listed) return { had, has: false }

  if (was && consent?.theirs && (!listed || is !== was)) {
    if (signsIn && on === false) await leaveNewsletter(tx, was, now)
    else {
      const [another] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(sql`lower(${users.email})`, was), ne(users.id, account.id), isNotNull(users.marketingEmailConsentAt)))
        .limit(1)
      if (!another) await tx.delete(newsletterSubscribers).where(and(eq(newsletterSubscribers.email, was), isNull(newsletterSubscribers.unsubscribedAt)))
    }
  }
  await tx
    .update(users)
    .set({ marketingEmailConsentAt: listed && !signsIn ? (consent?.since ?? now) : listed })
    .where(eq(users.id, account.id))
  return { had, has: listed !== null }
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
