import 'server-only'

import { eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { decoyPasswordCheck, hashPassword, verifyPassword } from '@/lib/password'
import { staffEmailSchema, staffPasswordSchema } from '@/lib/staff-account'
import { db } from '../db/client'
import { staff } from '../db/schema'
import { clearRate, clientAddress, releaseRate, takeRate, waitPhrase, type RateRule } from '../rate-limit'
import { recordAction } from './audit'
import { endStaffSessions, getStaff, staffCookieToken, startStaffSession, writeStaffCookie, type StaffViewer } from './session'

/**
 * Signing in to the office with an email address and password, and choosing a new password.
 * Staff accounts are not customer accounts: a customer's email and password never sign anyone in
 * here, and a staff sign-in never touches the shop's session.
 */

/** The one message for an unknown address, a wrong password and a deactivated account, so none can be told apart. */
export const STAFF_SIGN_IN_FAILED = 'Incorrect email address or password.'

/**
 * Wrong passwords: five for one email address in fifteen minutes lock that address out until the
 * oldest attempt is fifteen minutes old (the right password is refused too meanwhile); twenty from
 * one network address, so one office's staff do not lock each other out, while one machine
 * cannot try many addresses. Each attempt is counted before the password is checked, so attempts
 * sent all at once are limited too; a successful sign-in is given back.
 */
export const STAFF_SIGN_IN_LIMITS = { perEmail: 5, perAddress: 20, windowSeconds: 15 * 60 } as const

export function signInRules(email: string, address: string | null): RateRule[] {
  const { perEmail, perAddress, windowSeconds } = STAFF_SIGN_IN_LIMITS
  return [
    { bucket: 'staff-sign-in:email', key: email, max: perEmail, windowSeconds },
    { bucket: 'staff-sign-in:address', key: address, max: perAddress, windowSeconds },
  ]
}

/**
 * Lifts the lock on an email address after too many wrong passwords. For an owner giving the
 * staff member a temporary password (reset or reactivate, src/server/admin/staff.ts): the person
 * locked out for forgetting their password can sign in with the new one at once. The limit per
 * network address stays.
 */
export async function clearStaffSignInLimit(email: string): Promise<void> {
  await clearRate(signInRules(email.trim().toLowerCase(), null).slice(0, 1))
}

const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().min(1, 'Enter your email address.').max(254, STAFF_SIGN_IN_FAILED),
  password: z.string().min(1, 'Enter your password.').max(256, STAFF_SIGN_IN_FAILED),
})

export type StaffSignInResult =
  | { ok: true; staff: Pick<StaffViewer, 'id' | 'name' | 'role' | 'mustChangePassword'> }
  | { ok: false; message: string; fieldErrors?: { email?: string; password?: string } }

/**
 * Checks the email address and password and, if they are right, starts a session in this browser
 * (a fresh token: any staff session this browser held is ended) and sets the staff cookie.
 * Server Actions only (it sets a cookie). `userAgent` is kept with the session.
 */
export async function signInStaff(rawEmail: unknown, rawPassword: unknown, options: { userAgent?: string | null } = {}): Promise<StaffSignInResult> {
  const parsed = credentialsSchema.safeParse({ email: rawEmail, password: rawPassword })
  if (!parsed.success) {
    const fieldErrors: { email?: string; password?: string } = {}
    for (const issue of parsed.error.issues) {
      const key = issue.path[0]
      if ((key === 'email' || key === 'password') && !fieldErrors[key]) fieldErrors[key] = issue.message
    }
    const missing = fieldErrors.email === 'Enter your email address.' || fieldErrors.password === 'Enter your password.'
    return missing ? { ok: false, message: 'Enter your email address and password.', fieldErrors } : { ok: false, message: STAFF_SIGN_IN_FAILED }
  }
  const { email, password } = parsed.data

  const rules = signInRules(email, await clientAddress())
  const attemptAt = new Date()
  const allowed = await takeRate(rules, attemptAt)
  if (!allowed.ok) {
    return { ok: false, message: `Too many sign-in attempts. Please try again in ${waitPhrase(allowed.retryInSeconds)}.` }
  }

  const [member] = await db.select().from(staff).where(eq(staff.email, email)).limit(1)
  const right = member ? await verifyPassword(password, member.passwordHash) : await decoyPasswordCheck(password)
  if (!member || !right || !member.active) return { ok: false, message: STAFF_SIGN_IN_FAILED }

  // Signed in: the address's other attempts stand, but this one was not a wrong password.
  await clearRate(rules.slice(0, 1))
  await releaseRate(rules.slice(1), attemptAt)

  const previousToken = await staffCookieToken()
  const token = await db.transaction(async (tx) => {
    const fresh = await startStaffSession(tx, member.id, { userAgent: options.userAgent, previousToken })
    await tx.update(staff).set({ lastSignInAt: sql`now()` }).where(eq(staff.id, member.id))
    await recordAction(tx, member, 'staff.signed_in', 'staff', member.id)
    return fresh
  })
  await writeStaffCookie(token)
  return { ok: true, staff: { id: member.id, name: member.name, role: member.role, mustChangePassword: member.mustChangePassword } }
}

/* ───────────────────────── Choosing a new password ───────────────────────── */

/**
 * Whether what was typed is the signed-in staff member's password: null when it is, and otherwise the
 * refusal. Five wrong ones in fifteen minutes stop further tries, for changing the password and for
 * making recovery codes together.
 */
export async function checkOwnPassword(staffId: string, rawCurrent: unknown): Promise<{ ok: false; message: string; fieldErrors?: { current: string } } | null> {
  const wrong = (current: string) => ({ ok: false as const, message: 'Please check the passwords.', fieldErrors: { current } })
  if (typeof rawCurrent !== 'string' || !rawCurrent) return wrong('Enter your current password.')
  const rules: RateRule[] = [{ bucket: 'staff-password-change', key: staffId, max: 5, windowSeconds: 15 * 60 }]
  const attemptAt = new Date()
  const allowed = await takeRate(rules, attemptAt)
  if (!allowed.ok) return { ok: false, message: `Too many attempts. Please try again in ${waitPhrase(allowed.retryInSeconds)}.` }
  const [member] = await db.select({ passwordHash: staff.passwordHash }).from(staff).where(eq(staff.id, staffId)).limit(1)
  if (!member || rawCurrent.length > 256 || !(await verifyPassword(rawCurrent, member.passwordHash))) return wrong('Incorrect current password.')
  await releaseRate(rules, attemptAt)
  return null
}

const changeSchema = z.object({
  current: z.string().min(1, 'Enter your current password.').max(256, 'Incorrect current password.'),
  next: staffPasswordSchema,
})

export type ChangePasswordResult = { ok: true } | { ok: false; message: string; fieldErrors?: { current?: string; next?: string } }

/**
 * The signed-in staff member chooses a new password (required after a temporary one). Their other
 * sessions end; this browser stays signed in. Five wrong current passwords in fifteen minutes
 * stop further tries for a while, so a browser left signed in cannot be used to guess it.
 */
export async function changeOwnPassword(rawCurrent: unknown, rawNext: unknown): Promise<ChangePasswordResult> {
  const viewer = await getStaff()
  if (!viewer) return { ok: false, message: 'You have been signed out. Please sign in again.' }
  const parsed = changeSchema.safeParse({ current: rawCurrent, next: rawNext })
  if (!parsed.success) {
    const fieldErrors: { current?: string; next?: string } = {}
    for (const issue of parsed.error.issues) {
      const key = issue.path[0]
      if ((key === 'current' || key === 'next') && !fieldErrors[key]) fieldErrors[key] = issue.message
    }
    return { ok: false, message: 'Please check the passwords.', fieldErrors }
  }
  const { current, next } = parsed.data
  if (current === next) {
    return { ok: false, message: 'Please check the passwords.', fieldErrors: { next: 'Choose a password different from your current one.' } }
  }

  const problem = await checkOwnPassword(viewer.id, current)
  if (problem) return problem
  const hash = await hashPassword(next)
  await db.transaction(async (tx) => {
    await tx.update(staff).set({ passwordHash: hash, mustChangePassword: false }).where(eq(staff.id, viewer.id))
    await endStaffSessions(tx, viewer.id, viewer.sessionId)
    await recordAction(tx, viewer, 'staff.password_changed', 'staff', viewer.id)
  })
  return { ok: true }
}

export { staffEmailSchema, staffPasswordSchema }
