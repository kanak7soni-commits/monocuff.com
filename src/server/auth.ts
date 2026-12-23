import 'server-only'

import { createHmac, randomInt, timingSafeEqual } from 'node:crypto'
import { and, eq, gt, isNotNull, isNull, lt, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { db } from './db/client'
import { otpChallenges, users } from './db/schema'
import { env } from './env'
import { sendSignInCode, sendSignInCodeByEmail } from './messages'
import { clientAddress, takeRate, waitPhrase, type RateRule, type RateVerdict } from './rate-limit'
import { reaches } from './senders'
import { getViewer, requireViewer, signInAs } from './session'

/*
 * Customers sign in with a one-time code sent to their mobile number, or to their email address. A
 * confirmed code proves that the number or address is theirs: it opens the account that number or
 * address signs in to, or creates one. What was only typed (an email address in the account's
 * details or at checkout) opens nothing, so a mistyped address never lets a stranger in.
 */

const CODE_MINUTES = 10
const MAX_ATTEMPTS = 5
const RESEND_SECONDS = 30
const HOUR = 3600
const DAY = 24 * HOUR

/*
 * A code belongs to the browser that asked for it and opens the account nowhere else, so what a
 * stranger asks for or guesses never costs a customer their own. Sent at most:
 *
 * - to one number or address, from one browser: one every 30 seconds and five an hour; from one network
 *   address: six an hour and twelve a day; from everywhere: twelve an hour and forty a day, which limits
 *   what a stranger can make the shop pay for and its owner receive.
 * - to any number or address, from one browser: ten an hour; from one network address: thirty (generous,
 *   because many phones in India share an address through their carrier), so the form cannot be used to
 *   write to a list of people.
 *
 * A code is one of 1,000,000 and is guessed at five times at most, so a stranger finds one in 200,000
 * of the codes they ask for. At forty a day, somebody guessing at one account from everywhere, all day,
 * has a chance of 1 in 5,000, while its owner is sent every one of those codes.
 *
 * Each limit counts in a bucket of its own, because a bucket keeps only the hits of its own window.
 */
function sendRules({ to }: CodeAddress, session: string, network: string | null): RateRule[] {
  const bySession = `${session} ${to}`
  const byAddress = network && `${network} ${to}`
  return [
    { bucket: 'sign-in-code:again', key: bySession, max: 1, windowSeconds: RESEND_SECONDS },
    { bucket: 'sign-in-code:to-by-session', key: bySession, max: 5, windowSeconds: HOUR },
    { bucket: 'sign-in-code:to-by-address', key: byAddress, max: 6, windowSeconds: HOUR },
    { bucket: 'sign-in-code:to-by-address-a-day', key: byAddress, max: 12, windowSeconds: DAY },
    { bucket: 'sign-in-code:to', key: to, max: 12, windowSeconds: HOUR },
    { bucket: 'sign-in-code:to-a-day', key: to, max: 40, windowSeconds: DAY },
    { bucket: 'sign-in-code:session', key: session, max: 10, windowSeconds: HOUR },
    { bucket: 'sign-in-code:address', key: network, max: 30, windowSeconds: HOUR },
  ]
}

/** Normalises an Indian mobile number to E.164 (+91 and ten digits starting 6–9). */
export function normaliseMobile(raw: string): string | null {
  const digits = raw.replace(/\D/g, '').replace(/^(0091|91|0)(?=\d{10}$)/, '')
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

/** What a request refused by one of the limits is told. */
function refusal({ by }: CodeAddress, { bucket, retryInSeconds }: Extract<RateVerdict, { ok: false }>): SendCodeResult {
  const wait = waitPhrase(retryInSeconds)
  if (bucket === 'sign-in-code:again') return { ok: false, message: `Please wait ${wait} before requesting another code.`, retryInSeconds }
  if (bucket === 'sign-in-code:session' || bucket === 'sign-in-code:address') return { ok: false, message: `Too many sign-in codes have been requested. Please try again in ${wait}.` }
  return { ok: false, message: `Too many codes have been requested for this ${by === 'mobile' ? 'number' : 'email address'}. Please try again in ${retryInSeconds > HOUR ? wait : 'an hour'}.` }
}

async function sendCodeTo(address: CodeAddress): Promise<SendCodeResult> {
  const [{ sessionId }, network] = await Promise.all([requireViewer(), clientAddress()])
  const allowed = await takeRate(sendRules(address, sessionId, network))
  if (!allowed.ok) return refusal(address, allowed)
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  await db.insert(otpChallenges).values({
    [address.by]: address.to,
    sessionId,
    codeHash: hashCode(address, code),
    expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000),
  })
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

const EXPIRED = { ok: false, message: 'This code has expired. Please request a new code.' } as const
const NO_ATTEMPTS_LEFT = { ok: false, message: 'Too many attempts. Please request a new code.' } as const

/**
 * Whether `code` is one that this browser asked for at this address: any of those still open, since a
 * second message may arrive before the first. A code is confirmed once, and guessed at most five times.
 */
async function confirmCode(address: CodeAddress, code: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const viewer = await getViewer()
  if (!viewer) return EXPIRED
  const open = and(sentTo(address), eq(otpChallenges.sessionId, viewer.sessionId), isNull(otpChallenges.consumedAt), gt(otpChallenges.expiresAt, sql`now()`))

  // A guess is counted against every one of them in the database before it is compared, in one
  // statement, so guesses sent all at once cannot each find the count below the limit.
  const claimed = await db
    .update(otpChallenges)
    .set({ attempts: sql`${otpChallenges.attempts} + 1` })
    .where(and(open, lt(otpChallenges.attempts, MAX_ATTEMPTS)))
    .returning({ id: otpChallenges.id, codeHash: otpChallenges.codeHash, attempts: otpChallenges.attempts })
  if (!claimed.length) {
    const [guessedAt] = await db.select({ id: otpChallenges.id }).from(otpChallenges).where(open).limit(1)
    return guessedAt ? NO_ATTEMPTS_LEFT : EXPIRED
  }

  const given = Buffer.from(hashCode(address, code), 'hex')
  const right = claimed.filter(({ codeHash }) => timingSafeEqual(Buffer.from(codeHash, 'hex'), given)).map(({ id }) => id)
  if (!right.length) {
    const left = MAX_ATTEMPTS - Math.min(...claimed.map(({ attempts }) => attempts))
    return left > 0 ? { ok: false, message: `Incorrect code. ${left} ${left === 1 ? 'attempt' : 'attempts'} remaining.` } : NO_ATTEMPTS_LEFT
  }

  // Every other code sent to the address goes with it, whichever browser asked, so none of them opens the account again.
  const consumed = await db
    .update(otpChallenges)
    .set({ consumedAt: new Date() })
    .where(and(sentTo(address), isNull(otpChallenges.consumedAt)))
    .returning({ id: otpChallenges.id })
  return consumed.some(({ id }) => right.includes(id)) ? { ok: true } : EXPIRED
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
