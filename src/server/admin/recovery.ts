import 'server-only'

import { createHash } from 'node:crypto'
import { and, count, eq, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { hashPassword, verifyPassword } from '@/lib/password'
import { generateRecoveryCode, staffPasswordSchema } from '@/lib/staff-account'
import { db } from '../db/client'
import { staff, staffRecoveryCodes } from '../db/schema'
import { clearRate, clientAddress, releaseRate, takeRate, waitPhrase } from '../rate-limit'
import { recordAction } from './audit'
import { checkOwnPassword, signInRules } from './auth'
import { endStaffSessions, getStaff, startStaffSession, writeStaffCookie } from './session'

/*
 * Recovery codes: how an owner signs in after losing their password when no other owner can reset it.
 * Ten are made at a time (Change password), shown once and kept only as SHA-256, as a code is random
 * and long enough not to be guessed. Each sets a new password once, on /admin/recover. Making new
 * codes, a reset by another owner and deactivating the account end the old ones.
 */

export const RECOVERY_CODE_COUNT = 10

const codeHash = (code: string) => createHash('sha256').update(code.toLowerCase().replace(/[^a-z0-9]/g, '')).digest('hex')

/** How many unused codes a staff member has. */
export async function recoveryCodesLeft(staffId: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(staffRecoveryCodes).where(and(eq(staffRecoveryCodes.staffId, staffId), isNull(staffRecoveryCodes.usedAt)))
  return row?.n ?? 0
}

export type RecoveryCodesResult = { ok: true; codes: string[] } | { ok: false; message: string; fieldErrors?: { current?: string } }

/** New codes for the signed-in owner, in place of any they had. Asks for the password, so a browser left signed in cannot make them. */
export async function createRecoveryCodes(rawCurrent: unknown): Promise<RecoveryCodesResult> {
  const viewer = await getStaff()
  if (!viewer) return { ok: false, message: 'You have been signed out. Please sign in again.' }
  if (viewer.role !== 'owner' || viewer.mustChangePassword) return { ok: false, message: 'Only owners can create recovery codes.' }
  const problem = await checkOwnPassword(viewer.id, rawCurrent)
  if (problem) return problem
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, generateRecoveryCode)
  await db.transaction(async (tx) => {
    await tx.delete(staffRecoveryCodes).where(eq(staffRecoveryCodes.staffId, viewer.id))
    await tx.insert(staffRecoveryCodes).values(codes.map((code) => ({ codeHash: codeHash(code), staffId: viewer.id })))
    await recordAction(tx, viewer, 'staff.codes_created', 'staff', viewer.id)
  })
  return { ok: true, codes }
}

const RECOVERY_FAILED = 'Incorrect email address or recovery code.'
const recoverSchema = z.object({
  email: z.string().trim().toLowerCase().min(1, 'Enter your email address.').max(254, RECOVERY_FAILED),
  code: z.string().trim().min(1, 'Enter a recovery code.').max(60, RECOVERY_FAILED),
  password: staffPasswordSchema,
})
export type RecoverField = 'email' | 'code' | 'password'
export type RecoverResult = { ok: true } | { ok: false; message: string; fieldErrors?: Partial<Record<RecoverField, string>> }

/**
 * Forgotten password: an active owner's email address, one of their codes and a new password. Uses
 * up the code, signs them out everywhere else and signs this browser in. Limited as signing in is, by
 * a count of its own, and with one message for an unknown address, a wrong code and an account that is
 * no owner's. The form sent again, after its first answer was lost, finds its code used up and its password
 * in place: it signs this browser in as it would have.
 */
export async function recoverWithCode(raw: unknown, options: { userAgent?: string | null } = {}): Promise<RecoverResult> {
  const parsed = recoverSchema.safeParse(raw)
  if (!parsed.success) {
    const fieldErrors: Partial<Record<RecoverField, string>> = {}
    for (const issue of parsed.error.issues) fieldErrors[issue.path[0] as RecoverField] ??= issue.message
    return { ok: false, message: 'Please check the details.', fieldErrors }
  }
  const { email, code, password } = parsed.data
  const rules = signInRules('staff-recovery', email, await clientAddress())
  const attemptAt = new Date()
  const allowed = await takeRate(rules, attemptAt)
  if (!allowed.ok) return { ok: false, message: `Too many attempts. Please try again in ${waitPhrase(allowed.retryInSeconds)}.` }

  const passwordHash = await hashPassword(password)
  const token = await db.transaction(async (tx) => {
    const [owner] = await tx.select().from(staff).where(and(eq(staff.email, email), eq(staff.active, true), eq(staff.role, 'owner'))).for('update')
    if (!owner) return null
    const [used] = await tx
      .update(staffRecoveryCodes)
      .set({ usedAt: sql`now()` })
      .where(and(eq(staffRecoveryCodes.codeHash, codeHash(code)), eq(staffRecoveryCodes.staffId, owner.id), isNull(staffRecoveryCodes.usedAt)))
      .returning()
    if (!used) {
      const [spent] = await tx.select({ usedAt: staffRecoveryCodes.usedAt }).from(staffRecoveryCodes).where(and(eq(staffRecoveryCodes.codeHash, codeHash(code)), eq(staffRecoveryCodes.staffId, owner.id)))
      if (!spent || !(await verifyPassword(password, owner.passwordHash))) return null
    }
    await tx.update(staff).set({ ...(used ? { passwordHash, mustChangePassword: false } : {}), lastSignInAt: sql`now()` }).where(eq(staff.id, owner.id))
    if (used) {
      await endStaffSessions(tx, owner.id)
      await recordAction(tx, owner, 'staff.recovered', 'staff', owner.id)
    }
    return startStaffSession(tx, owner.id, { userAgent: options.userAgent })
  })
  if (!token) return { ok: false, message: 'Please check the details.', fieldErrors: { code: RECOVERY_FAILED } }
  await clearRate(rules.slice(0, 1))
  await releaseRate(rules.slice(1), attemptAt)
  await writeStaffCookie(token)
  return { ok: true }
}
