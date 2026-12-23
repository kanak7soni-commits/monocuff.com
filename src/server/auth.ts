import 'server-only'

import { createHmac, randomInt, timingSafeEqual } from 'node:crypto'
import { and, desc, eq, gt, isNotNull, isNull, lt, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { db, type Tx } from './db/client'
import { otpChallenges, users } from './db/schema'
import { env } from './env'
import { sendSignInCode, sendSignInCodeByEmail } from './messages'
import { clientAddress, takeRate, waitPhrase, type RateRule } from './rate-limit'
import { reaches } from './senders'
import { getViewer, signInAs } from './session'

/*
 * Customers sign in with a one-time code sent to their mobile number, or to their email address. A
 * confirmed code proves that the number or address is theirs: it opens the account that number or
 * address signs in to, or creates one. What was only typed (an email address in the account's
 * details or at checkout) opens nothing, so a mistyped address never lets a stranger in.
 */

const CODE_MINUTES = 10
const MAX_ATTEMPTS = 5
const RESEND_SECONDS = 30
const MAX_SENDS_PER_HOUR = 5

/*
 * Beyond the limits for each number and address above, one browser may ask for codes to at most ten
 * of them an hour and one network address to thirty (generous, because many phones in India share an
 * address through their carrier), so the form cannot be used to write to a list of people.
 */
function sendRules(session: string | null, address: string | null): RateRule[] {
  return [
    { bucket: 'sign-in-code:session', key: session, max: 10, windowSeconds: 3600 },
    { bucket: 'sign-in-code:address', key: address, max: 30, windowSeconds: 3600 },
  ]
}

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

const emailAddress = z.string().trim().toLowerCase().max(254).email()

/** Where a code goes: a mobile number (E.164) or an email address (lower case). */
type CodeAddress = { by: 'mobile'; to: string } | { by: 'email'; to: string }

function mobileAddress(raw: unknown): CodeAddress | null {
  const to = typeof raw === 'string' ? normaliseMobile(raw) : null
  return to ? { by: 'mobile', to } : null
}

function mailAddress(raw: unknown): CodeAddress | null {
  const parsed = emailAddress.safeParse(raw)
  return parsed.success ? { by: 'email', to: parsed.data } : null
}

/** The codes sent to this number or address. */
const sentTo = ({ by, to }: CodeAddress): SQL => eq(otpChallenges[by], to)

function hashCode({ to }: CodeAddress, code: string): string {
  return createHmac('sha256', env.SESSION_SECRET).update(`${to}:${code}`).digest('hex')
}

export type SendCodeResult = { ok: true; resendInSeconds: number } | { ok: false; message: string; retryInSeconds?: number }

/** The limits for one number or address (a code every 30 seconds, five an hour), from the codes already sent to it. */
async function addressLimit(tx: Tx | typeof db, address: CodeAddress): Promise<SendCodeResult | null> {
  const recent = await tx
    .select({ createdAt: otpChallenges.createdAt })
    .from(otpChallenges)
    .where(and(sentTo(address), gt(otpChallenges.createdAt, sql`now() - interval '1 hour'`)))
    .orderBy(desc(otpChallenges.createdAt))
  const last = recent[0]
  if (last) {
    const wait = RESEND_SECONDS - Math.floor((Date.now() - last.createdAt.getTime()) / 1000)
    if (wait > 0) return { ok: false, message: `Please wait ${wait} ${wait === 1 ? 'second' : 'seconds'} before requesting another code.`, retryInSeconds: wait }
  }
  if (recent.length >= MAX_SENDS_PER_HOUR) {
    return { ok: false, message: `Too many codes have been requested for this ${address.by === 'mobile' ? 'number' : 'email address'}. Please try again in an hour.` }
  }
  return null
}

async function sendCodeTo(address: CodeAddress): Promise<SendCodeResult> {
  const refused = await addressLimit(db, address)
  if (refused) return refused
  const [viewer, from] = await Promise.all([getViewer(), clientAddress()])
  const allowed = await takeRate(sendRules(viewer?.sessionId ?? null, from))
  if (!allowed.ok) {
    return { ok: false, message: `Too many sign-in codes have been requested. Please try again in ${waitPhrase(allowed.retryInSeconds)}.` }
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  // Requests for the same number or address queue here and check its limits again, so a burst sent
  // all at once (a double tap, a script) sends one code, not one each.
  const queued = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('sign-in-code'), hashtext(${address.to}))`)
    const late = await addressLimit(tx, address)
    if (late) return late
    await tx.insert(otpChallenges).values({
      [address.by]: address.to,
      codeHash: hashCode(address, code),
      expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000),
    })
    return null
  })
  if (queued) return queued
  await (address.by === 'mobile' ? sendSignInCode : sendSignInCodeByEmail)(address.to, code)
  return { ok: true, resendInSeconds: RESEND_SECONDS }
}

/** Sends a sign-in code to a mobile number by SMS. */
export async function sendCode(rawMobile: unknown): Promise<SendCodeResult> {
  if (!reaches('sms')) return { ok: false, message: 'Sign-in codes by SMS are currently unavailable. Please use your email address instead.' }
  const address = mobileAddress(rawMobile)
  if (!address) return { ok: false, message: 'Enter a 10-digit mobile number, for example 98200 41873.' }
  return sendCodeTo(address)
}

/** Sends a sign-in code to an email address. */
export async function sendEmailCode(rawEmail: unknown): Promise<SendCodeResult> {
  if (!reaches('email')) return { ok: false, message: 'Sign-in codes by email are currently unavailable. Please use your mobile number instead.' }
  const address = mailAddress(rawEmail)
  if (!address) return { ok: false, message: 'Enter an email address, for example name@example.in.' }
  return sendCodeTo(address)
}

export type VerifyResult = { ok: true; isNewCustomer: boolean } | { ok: false; message: string }

/** Whether `code` is the one sent last to this address. A code is confirmed once, and guessed at most five times. */
async function confirmCode(address: CodeAddress, code: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const [challenge] = await db
    .select()
    .from(otpChallenges)
    .where(and(sentTo(address), isNull(otpChallenges.consumedAt), gt(otpChallenges.expiresAt, sql`now()`)))
    .orderBy(desc(otpChallenges.createdAt))
    .limit(1)
  if (!challenge) return { ok: false, message: 'This code has expired. Please request a new code.' }
  if (challenge.attempts >= MAX_ATTEMPTS) return { ok: false, message: 'Too many attempts. Please request a new code.' }

  // Each attempt is counted in the database before the code is compared, in one statement, so
  // guesses sent all at once cannot each find the count below the limit.
  const [claimed] = await db
    .update(otpChallenges)
    .set({ attempts: sql`${otpChallenges.attempts} + 1` })
    .where(and(eq(otpChallenges.id, challenge.id), lt(otpChallenges.attempts, MAX_ATTEMPTS), isNull(otpChallenges.consumedAt)))
    .returning({ attempts: otpChallenges.attempts })
  if (!claimed) return { ok: false, message: 'Too many attempts. Please request a new code.' }

  const expected = Buffer.from(challenge.codeHash, 'hex')
  const given = Buffer.from(hashCode(address, code), 'hex')
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    const left = MAX_ATTEMPTS - claimed.attempts
    return { ok: false, message: left > 0 ? `Incorrect code. ${left} ${left === 1 ? 'attempt' : 'attempts'} remaining.` : 'Too many attempts. Please request a new code.' }
  }

  // The codes sent before it go with it, so none of them becomes the last one and opens the account again.
  const consumed = await db
    .update(otpChallenges)
    .set({ consumedAt: new Date() })
    .where(and(sentTo(address), isNull(otpChallenges.consumedAt)))
    .returning({ id: otpChallenges.id })
  return consumed.some(({ id }) => id === challenge.id) ? { ok: true } : { ok: false, message: 'This code has expired. Please request a new code.' }
}

const sixDigits = (raw: unknown): string | null => {
  const digits = typeof raw === 'string' ? raw.replace(/\D/g, '') : ''
  return digits.length === 6 ? digits : null
}

/** Signs in to the account a confirmed number or address belongs to, and creates it the first time. */
async function verify(address: CodeAddress, code: string): Promise<VerifyResult> {
  const confirmed = await confirmCode(address, code)
  if (!confirmed.ok) return confirmed
  const theirs = address.by === 'mobile' ? eq(users.mobile, address.to) : and(eq(users.email, address.to), isNotNull(users.emailVerifiedAt))
  const [known] = await db.select({ id: users.id }).from(users).where(theirs).limit(1)
  const [user] = known
    ? [known]
    : await db
        .insert(users)
        .values(address.by === 'mobile' ? { mobile: address.to } : { email: address.to, emailVerifiedAt: new Date() })
        .returning({ id: users.id })
  if (!user) return { ok: false, message: 'We could not sign you in. Please try again.' }
  await signInAs(user.id)
  return { ok: true, isNewCustomer: !known }
}

export async function verifyCode(rawMobile: unknown, rawCode: unknown): Promise<VerifyResult> {
  const address = mobileAddress(rawMobile)
  const code = sixDigits(rawCode)
  if (!address || !code) return { ok: false, message: 'Enter the 6-digit code sent to your mobile number.' }
  return verify(address, code)
}

export async function verifyEmailCode(rawEmail: unknown, rawCode: unknown): Promise<VerifyResult> {
  const address = mailAddress(rawEmail)
  const code = sixDigits(rawCode)
  if (!address || !code) return { ok: false, message: 'Enter the 6-digit code sent to your email address.' }
  return verify(address, code)
}
