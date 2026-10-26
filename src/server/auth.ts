import 'server-only'

import { createHmac, randomInt, scrypt as scryptCb, timingSafeEqual, randomBytes } from 'node:crypto'
import { promisify } from 'node:util'
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm'
import { db } from './db/client'
import { otpChallenges, users } from './db/schema'
import { env } from './env'
import { sendSignInCode } from './messages'
import { signInAs } from './session'

const scrypt = promisify(scryptCb) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>

const CODE_MINUTES = 10
const MAX_ATTEMPTS = 5
const RESEND_SECONDS = 30
const MAX_SENDS_PER_HOUR = 5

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

export async function sendCode(rawMobile: string): Promise<SendCodeResult> {
  const mobile = normaliseMobile(rawMobile)
  if (!mobile) return { ok: false, message: 'Enter a 10-digit mobile number, for example 98200 41873.' }

  const recent = await db
    .select({ createdAt: otpChallenges.createdAt })
    .from(otpChallenges)
    .where(and(eq(otpChallenges.mobile, mobile), gt(otpChallenges.createdAt, sql`now() - interval '1 hour'`)))
    .orderBy(desc(otpChallenges.createdAt))
  const last = recent[0]
  if (last) {
    const wait = RESEND_SECONDS - Math.floor((Date.now() - last.createdAt.getTime()) / 1000)
    if (wait > 0) return { ok: false, message: `Please wait ${wait} seconds before asking for another code.`, retryInSeconds: wait }
  }
  if (recent.length >= MAX_SENDS_PER_HOUR) {
    return { ok: false, message: 'Too many codes have been requested for this number. Please try again in an hour.' }
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  await db.insert(otpChallenges).values({
    mobile,
    codeHash: hashCode(mobile, code),
    expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000),
  })
  await sendSignInCode(mobile, code)
  return { ok: true, resendInSeconds: RESEND_SECONDS }
}

export type VerifyResult = { ok: true; isNewCustomer: boolean } | { ok: false; message: string }

export async function verifyCode(rawMobile: string, rawCode: string): Promise<VerifyResult> {
  const mobile = normaliseMobile(rawMobile)
  const code = rawCode.replace(/\D/g, '')
  if (!mobile || code.length !== 6) return { ok: false, message: 'Enter the 6-digit code we sent to your mobile.' }

  const [challenge] = await db
    .select()
    .from(otpChallenges)
    .where(and(eq(otpChallenges.mobile, mobile), isNull(otpChallenges.consumedAt), gt(otpChallenges.expiresAt, sql`now()`)))
    .orderBy(desc(otpChallenges.createdAt))
    .limit(1)
  if (!challenge) return { ok: false, message: 'This code has expired. Please ask for a new one.' }
  if (challenge.attempts >= MAX_ATTEMPTS) return { ok: false, message: 'Too many attempts. Please ask for a new code.' }

  const expected = Buffer.from(challenge.codeHash, 'hex')
  const given = Buffer.from(hashCode(mobile, code), 'hex')
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    await db.update(otpChallenges).set({ attempts: challenge.attempts + 1 }).where(eq(otpChallenges.id, challenge.id))
    const left = MAX_ATTEMPTS - challenge.attempts - 1
    return { ok: false, message: left > 0 ? `That code is not right. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many attempts. Please ask for a new code.' }
  }

  await db.update(otpChallenges).set({ consumedAt: new Date() }).where(eq(otpChallenges.id, challenge.id))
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

export async function signInWithPassword(email: string, password: string): Promise<VerifyResult> {
  const [user] = await db.select().from(users).where(eq(users.email, email.trim().toLowerCase())).limit(1)
  // Same message whether the email is unknown or the password is wrong.
  const failure = { ok: false as const, message: 'The email address or password is not right.' }
  if (!user?.passwordHash) return failure
  if (!(await verifyPassword(password, user.passwordHash))) return failure
  await signInAs(user.id)
  return { ok: true, isNewCustomer: false }
}
