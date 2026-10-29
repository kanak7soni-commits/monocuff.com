import 'server-only'

import { createHmac, randomInt, scrypt as scryptCb, timingSafeEqual, randomBytes } from 'node:crypto'
import { promisify } from 'node:util'
import { and, desc, eq, gt, isNull, lt, sql } from 'drizzle-orm'
import { db, type Tx } from './db/client'
import { otpChallenges, users } from './db/schema'
import { env } from './env'
import { sendSignInCode } from './messages'
import { clearRate, clientAddress, releaseRate, takeRate, waitPhrase, type RateRule } from './rate-limit'
import { getViewer, signInAs } from './session'

const scrypt = promisify(scryptCb) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>

const CODE_MINUTES = 10
const MAX_ATTEMPTS = 5
const RESEND_SECONDS = 30
const MAX_SENDS_PER_HOUR = 5

/*
 * Beyond the limits for each number above, one browser may ask for codes to at most ten numbers an
 * hour and one network address to thirty (generous, because many phones in India share an address
 * through their carrier), so the form cannot be used to send SMS to a list of numbers.
 */
function sendRules(session: string | null, address: string | null): RateRule[] {
  return [
    { bucket: 'sign-in-code:session', key: session, max: 10, windowSeconds: 3600 },
    { bucket: 'sign-in-code:address', key: address, max: 30, windowSeconds: 3600 },
  ]
}

/*
 * Wrong passwords: ten for one email address and thirty from one network address in fifteen
 * minutes, then a wait. Signing in with a code sent to the mobile stays open throughout. Each
 * attempt is counted before the password is checked, so guesses sent all at once are limited
 * too; an attempt that signs in is given back.
 */
const PASSWORD_WINDOW_SECONDS = 15 * 60
function passwordRules(email: string, address: string | null): RateRule[] {
  return [
    { bucket: 'password:email', key: email, max: 10, windowSeconds: PASSWORD_WINDOW_SECONDS },
    { bucket: 'password:address', key: address, max: 30, windowSeconds: PASSWORD_WINDOW_SECONDS },
  ]
}
const MAX_PASSWORD_LENGTH = 256

/** Normalises an Indian mobile number to E.164 (+91 and ten digits starting 6–9). */
export function normaliseMobile(raw: string): string | null {
  const digits = raw.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '')
  return /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : null
}

/** "+919820041873" → "+91 98200 41873" */
export function formatMobile(e164: string): string {
  const d = e164.replace(/^\+91/, '')
  return `+91 ${d.slice(0, 5)} ${d.slice(5)}`
}

function hashCode(mobile: string, code: string): string {
  return createHmac('sha256', env.SESSION_SECRET).update(`${mobile}:${code}`).digest('hex')
}

export type SendCodeResult = { ok: true; resendInSeconds: number } | { ok: false; message: string; retryInSeconds?: number }

/** The limits for one number (a code every 30 seconds, five an hour), from the codes already sent to it. */
async function numberLimit(tx: Tx | typeof db, mobile: string): Promise<SendCodeResult | null> {
  const recent = await tx
    .select({ createdAt: otpChallenges.createdAt })
    .from(otpChallenges)
    .where(and(eq(otpChallenges.mobile, mobile), gt(otpChallenges.createdAt, sql`now() - interval '1 hour'`)))
    .orderBy(desc(otpChallenges.createdAt))
  const last = recent[0]
  if (last) {
    const wait = RESEND_SECONDS - Math.floor((Date.now() - last.createdAt.getTime()) / 1000)
    if (wait > 0) return { ok: false, message: `Please wait ${wait} ${wait === 1 ? 'second' : 'seconds'} before asking for another code.`, retryInSeconds: wait }
  }
  if (recent.length >= MAX_SENDS_PER_HOUR) {
    return { ok: false, message: 'Too many codes have been requested for this number. Please try again in an hour.' }
  }
  return null
}

export async function sendCode(rawMobile: unknown): Promise<SendCodeResult> {
  const mobile = typeof rawMobile === 'string' ? normaliseMobile(rawMobile) : null
  if (!mobile) return { ok: false, message: 'Enter a 10-digit mobile number, for example 98200 41873.' }

  const refused = await numberLimit(db, mobile)
  if (refused) return refused
  const [viewer, address] = await Promise.all([getViewer(), clientAddress()])
  const allowed = await takeRate(sendRules(viewer?.sessionId ?? null, address))
  if (!allowed.ok) {
    return { ok: false, message: `Too many sign-in codes have been requested. Please try again in ${waitPhrase(allowed.retryInSeconds)}.` }
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  // Requests for the same number queue here and check its limits again, so a burst sent all at
  // once (a double tap, a script) sends one code, not one each.
  const queued = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('sign-in-code'), hashtext(${mobile}))`)
    const late = await numberLimit(tx, mobile)
    if (late) return late
    await tx.insert(otpChallenges).values({
      mobile,
      codeHash: hashCode(mobile, code),
      expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000),
    })
    return null
  })
  if (queued) return queued
  await sendSignInCode(mobile, code)
  return { ok: true, resendInSeconds: RESEND_SECONDS }
}

export type VerifyResult = { ok: true; isNewCustomer: boolean } | { ok: false; message: string }

export async function verifyCode(rawMobile: unknown, rawCode: unknown): Promise<VerifyResult> {
  const mobile = typeof rawMobile === 'string' ? normaliseMobile(rawMobile) : null
  const code = typeof rawCode === 'string' ? rawCode.replace(/\D/g, '') : ''
  if (!mobile || code.length !== 6) return { ok: false, message: 'Enter the 6-digit code we sent to your mobile.' }

  const [challenge] = await db
    .select()
    .from(otpChallenges)
    .where(and(eq(otpChallenges.mobile, mobile), isNull(otpChallenges.consumedAt), gt(otpChallenges.expiresAt, sql`now()`)))
    .orderBy(desc(otpChallenges.createdAt))
    .limit(1)
  if (!challenge) return { ok: false, message: 'This code has expired. Please ask for a new one.' }
  if (challenge.attempts >= MAX_ATTEMPTS) return { ok: false, message: 'Too many attempts. Please ask for a new code.' }

  // Each attempt is counted in the database before the code is compared, in one statement, so
  // guesses sent all at once cannot each find the count below the limit.
  const [claimed] = await db
    .update(otpChallenges)
    .set({ attempts: sql`${otpChallenges.attempts} + 1` })
    .where(and(eq(otpChallenges.id, challenge.id), lt(otpChallenges.attempts, MAX_ATTEMPTS), isNull(otpChallenges.consumedAt)))
    .returning({ attempts: otpChallenges.attempts })
  if (!claimed) return { ok: false, message: 'Too many attempts. Please ask for a new code.' }

  const expected = Buffer.from(challenge.codeHash, 'hex')
  const given = Buffer.from(hashCode(mobile, code), 'hex')
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    const left = MAX_ATTEMPTS - claimed.attempts
    return { ok: false, message: left > 0 ? `That code is not right. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many attempts. Please ask for a new code.' }
  }

  // A code signs in once.
  const [consumed] = await db
    .update(otpChallenges)
    .set({ consumedAt: new Date() })
    .where(and(eq(otpChallenges.id, challenge.id), isNull(otpChallenges.consumedAt)))
    .returning({ id: otpChallenges.id })
  if (!consumed) return { ok: false, message: 'This code has expired. Please ask for a new one.' }
  let [user] = await db.select().from(users).where(eq(users.mobile, mobile)).limit(1)
  const isNewCustomer = !user
  if (!user) [user] = await db.insert(users).values({ mobile }).returning()
  if (!user) return { ok: false, message: 'We could not sign you in. Please try again.' }
  await signInAs(user.id)
  return { ok: true, isNewCustomer }
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await scrypt(password, salt, 64)
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltB64, keyB64] = stored.split('$')
  if (scheme !== 'scrypt' || !saltB64 || !keyB64) return false
  const expected = Buffer.from(keyB64, 'base64')
  const key = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length)
  return timingSafeEqual(key, expected)
}

/** Hashed when the email address has no password, so an unknown address takes as long to refuse as a wrong password. */
const DECOY_SALT = randomBytes(16)

export async function signInWithPassword(rawEmail: unknown, rawPassword: unknown): Promise<VerifyResult> {
  // Same message whether the email is unknown or the password is wrong.
  const failure = { ok: false as const, message: 'The email address or password is not right.' }
  if (typeof rawEmail !== 'string' || typeof rawPassword !== 'string') return failure
  const email = rawEmail.trim().toLowerCase()
  if (!email || email.length > 254 || !rawPassword || rawPassword.length > MAX_PASSWORD_LENGTH) return failure

  const rules = passwordRules(email, await clientAddress())
  const attemptAt = new Date()
  const allowed = await takeRate(rules, attemptAt)
  if (!allowed.ok) {
    return {
      ok: false,
      message: `Too many attempts to sign in with a password. Please try again in ${waitPhrase(allowed.retryInSeconds)}, or use your mobile number instead.`,
    }
  }

  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1)
  const right = user?.passwordHash
    ? await verifyPassword(rawPassword, user.passwordHash)
    : (await scrypt(rawPassword, DECOY_SALT, 64), false)
  if (!user || !right) return failure
  // Signed in: the address's wrong passwords stand, but this attempt was not one of them.
  await clearRate(rules.slice(0, 1))
  await releaseRate(rules.slice(1), attemptAt)
  await signInAs(user.id)
  return { ok: true, isNewCustomer: false }
}
