import 'server-only'

import { and, asc, count, desc, eq, gt, ne, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { invalid, refused, type AdminResult } from '@/lib/admin-result'
import { browserName, roleWithArticle, staffChangeProblem, type StaffChange } from '@/lib/admin-staff'
import { hashPassword } from '@/lib/password'
import { generateStaffPassword, staffEmailSchema, staffNameSchema, staffRoleSchema } from '@/lib/staff-account'
import { db, type Tx } from '../db/client'
import { staff, staffActions, staffRecoveryCodes, staffSessions } from '../db/schema'
import { auditLabel, listActions, recordAction, type AuditEntry } from './audit'
import { subjectsOf } from './audit-subjects'
import { clearStaffSignInLimit } from './auth'
import { can, type StaffRole } from './permissions'
import type { Actor } from './refunds'
import { endStaffSessions, refusalFor } from './session'
import { Refusal, transact } from './tx'

/*
 * Staff accounts in the office (ADMIN.md, screen 9), for owners only (`staff.manage`): add a staff
 * member with a temporary password shown once, change a name, email address or role, sign a device
 * out, deactivate and reactivate, reset a password. Every change is checked inside one transaction with the active owners' rows (and the
 * staff member's) locked, so two owners pressing at once can never leave the shop without an
 * owner, and recorded in the audit log in that transaction. Nobody changes their own role or
 * deactivates themselves here (src/lib/admin-staff.ts), so an owner never locks themselves out.
 *
 * Temporary passwords are made here (generateStaffPassword), kept only as a scrypt hash, returned
 * once to the owner who asked, and never written to the audit log. The staff member must choose
 * their own when they next sign in (`must_change_password`). Deactivating, resetting a password and
 * reactivating end the staff member's sessions at once; staff are never deleted (the audit log
 * names them).
 */

/* ───────────────────────── Reading ───────────────────────── */

export interface StaffListRow {
  id: string
  name: string
  email: string
  role: StaffRole
  active: boolean
  /** Signed in with a temporary password, or not yet signed in since one was given. */
  mustChangePassword: boolean
  lastSignInAt: Date | null
  createdAt: Date
  /** Browsers signed in now. */
  sessions: number
}

/** Thrown to a page asked for by someone who may not manage staff (the page redirects first). */
function assertOwner(actor: Actor) {
  if (!can(actor.role, 'staff.manage')) throw new Error(refusalFor('staff.manage'))
}

/** Browsers signed in now ("staff"."id" written out: inside the subquery a bare "id" would be the session's). */
const liveSessions = sql<number>`(select count(*) from ${staffSessions} s where s.staff_id = "staff"."id" and s.expires_at > now())::int`

/** Every staff account, active ones first, then by name. Owners only. */
export async function listStaff(actor: Actor): Promise<StaffListRow[]> {
  assertOwner(actor)
  const rows = await db
    .select({
      id: staff.id,
      name: staff.name,
      email: staff.email,
      role: staff.role,
      active: staff.active,
      mustChangePassword: staff.mustChangePassword,
      lastSignInAt: staff.lastSignInAt,
      createdAt: staff.createdAt,
      sessions: liveSessions,
    })
    .from(staff)
    .orderBy(desc(staff.active), asc(sql`lower(${staff.name})`), asc(staff.email))
  return rows.map((r) => ({ ...r, sessions: Number(r.sessions) }))
}

/** How many active owners there are (the last one cannot be demoted or deactivated). */
export async function activeOwnerCount(): Promise<number> {
  const [row] = await db.select({ n: count() }).from(staff).where(and(eq(staff.role, 'owner'), eq(staff.active, true)))
  return row?.n ?? 0
}

export interface ActivityEntry extends AuditEntry {
  /** What the entry is about, in words ("Order SF-0421", "The Oxford Shirt in Sky, size M"), when it is not the staff member themselves. */
  subject: string | null
  /** Its page in the office, when it has one. */
  href: string | null
}

/** A browser a staff member is signed in on. */
export interface SignedInOn {
  id: string
  /** "Chrome on Windows". */
  browser: string
  lastSeenAt: Date
  signedInAt: Date
  /** The one this page is read on. */
  current: boolean
}

export interface StaffMemberDetail extends StaffListRow {
  /** The browsers signed in now, the latest used first. */
  signedInOn: SignedInOn[]
  /** Is this the owner looking at it? (They cannot change their own role or deactivate themselves here.) */
  isSelf: boolean
  /** Active owners in all. */
  activeOwners: number
  /** What they changed in the office, newest first (their last 50 changes; signing in is left out). */
  activity: ActivityEntry[]
  /** Changes made to this account (added, role, deactivated, password), newest first, with who made them. */
  changes: AuditEntry[]
}

/** What a staff member changed in the office, newest first: their audit entries other than signing in. */
async function changesBy(staffId: string, limit: number): Promise<AuditEntry[]> {
  const rows = await db
    .select({
      id: staffActions.id,
      action: staffActions.action,
      entity: staffActions.entity,
      entityId: staffActions.entityId,
      detail: staffActions.detail,
      createdAt: staffActions.createdAt,
      staffName: staff.name,
    })
    .from(staffActions)
    .innerJoin(staff, eq(staff.id, staffActions.staffId))
    .where(and(eq(staffActions.staffId, staffId), ne(staffActions.action, 'staff.signed_in')))
    .orderBy(desc(staffActions.createdAt), desc(staffActions.id))
    .limit(limit)
  return rows.map((r) => ({ ...r, label: auditLabel(r.action), staff: { id: staffId, name: r.staffName } }))
}

/** One staff account with what they did and what was done to it; null for an unknown id. Owners only. */
export async function getStaffMember(actor: Actor & { sessionId?: string }, id: string): Promise<StaffMemberDetail | null> {
  assertOwner(actor)
  if (!z.string().uuid().safeParse(id).success) return null
  const [row] = await db
    .select({
      id: staff.id,
      name: staff.name,
      email: staff.email,
      role: staff.role,
      active: staff.active,
      mustChangePassword: staff.mustChangePassword,
      lastSignInAt: staff.lastSignInAt,
      createdAt: staff.createdAt,
      sessions: liveSessions,
    })
    .from(staff)
    .where(eq(staff.id, id))
    .limit(1)
  if (!row) return null
  const [activity, changes, owners, browsers] = await Promise.all([
    changesBy(id, 50),
    listActions({ entity: 'staff', entityId: id }, { limit: 50 }),
    activeOwnerCount(),
    db.select().from(staffSessions).where(and(eq(staffSessions.staffId, id), gt(staffSessions.expiresAt, sql`now()`))).orderBy(desc(staffSessions.lastSeenAt)),
  ])
  const subjects = await subjectsOf(activity)
  return {
    ...row,
    sessions: Number(row.sessions),
    isSelf: row.id === actor.id,
    activeOwners: owners,
    signedInOn: browsers.map((b) => ({ id: b.id, browser: browserName(b.userAgent), lastSeenAt: b.lastSeenAt, signedInAt: b.createdAt, current: b.id === actor.sessionId })),
    activity: activity.map((entry, index) => {
      // A change to their own account names nobody: the page is theirs.
      const about = entry.entity === 'staff' && entry.entityId === id ? null : subjects[index]
      return { ...entry, subject: about?.name ?? null, href: about?.href ?? null }
    }),
    changes: changes.filter((entry) => !(entry.action === 'staff.signed_in')),
  }
}

/* ───────────────────────── Changing ───────────────────────── */

const idSchema = z.string({ error: 'Choose a staff member.' }).uuid('Choose a staff member.')

const addSchema = z.object({ name: staffNameSchema, email: staffEmailSchema, role: staffRoleSchema })
const roleSchema = z.object({ id: idSchema, role: staffRoleSchema })
const memberSchema = z.object({ id: idSchema })
const detailsSchema = z.object({ id: idSchema, name: staffNameSchema, email: staffEmailSchema })
const deviceSchema = z.object({ id: idSchema, session: z.string().regex(/^[0-9a-f]{64}$/, 'Choose a device.') })

/** A temporary password, returned once to the owner who asked for it. */
export type WithPassword = { password?: string; name?: string; id?: string }

function isUniqueViolation(error: unknown): boolean {
  const code = (error as { code?: string; cause?: { code?: string } } | null)?.code ?? (error as { cause?: { code?: string } } | null)?.cause?.code
  return code === '23505'
}

interface Locked {
  target: typeof staff.$inferSelect
  activeOwners: string[]
}

/**
 * Locks the active owners' rows and the staff member's, in one statement in id order (so two
 * owners' changes queue rather than deadlock), and checks the actor is still an active owner:
 * a role taken away a moment ago takes the right to manage staff with it.
 */
async function lockFor(tx: Tx, actor: Actor, targetId: string): Promise<Locked> {
  const rows = await tx
    .select()
    .from(staff)
    .where(or(and(eq(staff.role, 'owner'), eq(staff.active, true)), eq(staff.id, targetId), eq(staff.id, actor.id)))
    .orderBy(asc(staff.id))
    .for('update')
  const me = rows.find((r) => r.id === actor.id)
  if (!me || !me.active || me.role !== 'owner') throw new Refusal(refused(refusalFor('staff.manage')))
  const target = rows.find((r) => r.id === targetId)
  if (!target) throw new Refusal(refused('This staff member could not be found. Please reload the page.'))
  return { target, activeOwners: rows.filter((r) => r.role === 'owner' && r.active).map((r) => r.id) }
}

function checkChange(actor: Actor, locked: Locked, change: StaffChange) {
  const problem = staffChangeProblem(actor.id, locked.target, change, locked.activeOwners)
  if (problem) throw new Refusal(refused(problem))
}

function denied(actor: Actor): AdminResult | null {
  return can(actor.role, 'staff.manage') ? null : refused(refusalFor('staff.manage'))
}

/**
 * Adds a staff member with a temporary password, returned once in the result for the owner to
 * pass on; they choose their own when they first sign in. An email address already in use is
 * refused beside the field (a deactivated account is reactivated instead).
 */
export async function addStaff(actor: Actor, raw: unknown): Promise<AdminResult<WithPassword>> {
  const no = denied(actor)
  if (no) return no
  const parsed = addSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const { name, email, role } = parsed.data

  const [existing] = await db.select({ name: staff.name, active: staff.active }).from(staff).where(eq(staff.email, email)).limit(1)
  if (existing) return emailTaken(existing)

  const password = generateStaffPassword()
  const passwordHash = await hashPassword(password)
  try {
    const result = await transact(async (tx) => {
      const [me] = await tx.select({ role: staff.role, active: staff.active }).from(staff).where(eq(staff.id, actor.id)).for('share')
      if (!me?.active || me.role !== 'owner') throw new Refusal(refused(refusalFor('staff.manage')))
      const [created] = await tx.insert(staff).values({ name, email, role, passwordHash, mustChangePassword: true }).returning({ id: staff.id })
      await recordAction(tx, actor, 'staff.created', 'staff', created!.id, { role, email })
      return created!.id
    })
    if (typeof result !== 'string') return result
    return {
      ok: true,
      message: `${name} added as ${roleWithArticle(role)}.`,
      password,
      name,
      id: result,
    }
  } catch (error) {
    if (!isUniqueViolation(error)) throw error
    const [taken] = await db.select({ name: staff.name, active: staff.active }).from(staff).where(eq(staff.email, email)).limit(1)
    return emailTaken(taken ?? { name: 'someone else', active: true })
  }
}

function emailTaken(existing: { name: string; active: boolean }): AdminResult {
  const message = existing.active
    ? `This email address already belongs to ${existing.name}.`
    : `This email address belongs to ${existing.name}, who is deactivated. Reactivate the account instead.`
  return { ok: false, message: 'Please check the details.', fieldErrors: { email: message } }
}

/** Changes a staff member's role (not one's own; never the last active owner's away from owner). It applies at once. */
export async function changeStaffRole(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor)
  if (no) return no
  const parsed = roleSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const { id, role } = parsed.data
  return transact(async (tx) => {
    const locked = await lockFor(tx, actor, id)
    checkChange(actor, locked, { kind: 'role', to: role })
    await tx.update(staff).set({ role }).where(eq(staff.id, id))
    await recordAction(tx, actor, 'staff.role_changed', 'staff', id, { from: locked.target.role, to: role })
    return { ok: true as const, message: `${locked.target.name} is now ${roleWithArticle(role)}.` }
  })
}

/** Changes a staff member's name or email address, one's own included. They sign in with the new address from then on. */
export async function updateStaff(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor)
  if (no) return no
  const parsed = detailsSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const { id, name, email } = parsed.data
  try {
    return await transact(async (tx) => {
      const { target } = await lockFor(tx, actor, id)
      if (target.name === name && target.email === email) return refused('No details have been changed.')
      const [other] = target.email === email ? [] : await tx.select({ name: staff.name, active: staff.active }).from(staff).where(eq(staff.email, email))
      if (other) return emailTaken(other)
      await tx.update(staff).set({ name, email }).where(eq(staff.id, id))
      await recordAction(tx, actor, 'staff.updated', 'staff', id, {
        ...(target.name === name ? {} : { nameFrom: target.name, nameTo: name }),
        ...(target.email === email ? {} : { emailFrom: target.email, emailTo: email }),
      })
      return { ok: true as const, message: `${name} updated.` }
    })
  } catch (error) {
    if (!isUniqueViolation(error)) throw error
    return emailTaken({ name: 'someone else', active: true })
  }
}

/** Signs a staff member out on one device: a computer left signed in, a lost phone. */
export async function signOutStaffDevice(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor)
  if (no) return no
  const parsed = deviceSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const { id, session } = parsed.data
  return transact(async (tx) => {
    const { target } = await lockFor(tx, actor, id)
    const [ended] = await tx.delete(staffSessions).where(and(eq(staffSessions.id, session), eq(staffSessions.staffId, id))).returning({ userAgent: staffSessions.userAgent })
    if (!ended) return refused(`${target.name} is no longer signed in on this device.`)
    const browser = browserName(ended.userAgent)
    await recordAction(tx, actor, 'staff.signed_out', 'staff', id, { browser })
    return { ok: true as const, message: `${target.name} is signed out of ${browser}.` }
  })
}

/** Deactivates a staff member: they cannot sign in, and every browser they are signed in on is signed out at once. */
export async function deactivateStaff(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor)
  if (no) return no
  const parsed = memberSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const { id } = parsed.data
  return transact(async (tx) => {
    const locked = await lockFor(tx, actor, id)
    checkChange(actor, locked, { kind: 'deactivate' })
    await tx.update(staff).set({ active: false }).where(eq(staff.id, id))
    await tx.delete(staffRecoveryCodes).where(eq(staffRecoveryCodes.staffId, id))
    const sessionsEnded = await endStaffSessions(tx, id)
    await recordAction(tx, actor, 'staff.deactivated', 'staff', id, { sessionsEnded })
    return { ok: true as const, message: `${locked.target.name} is deactivated and signed out.` }
  })
}

/** Gives a password change to an account: a new temporary password, its sessions ended. Shared by reset and reactivate. */
async function withTemporaryPassword(
  actor: Actor,
  raw: unknown,
  change: Extract<StaffChange, { kind: 'reset' | 'reactivate' }>,
): Promise<AdminResult<WithPassword>> {
  const no = denied(actor)
  if (no) return no
  const parsed = memberSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const { id } = parsed.data
  const password = generateStaffPassword()
  const passwordHash = await hashPassword(password)
  const changed: { email?: string } = {}
  const result = await transact(async (tx) => {
    const locked = await lockFor(tx, actor, id)
    checkChange(actor, locked, change)
    await tx.update(staff).set({ passwordHash, mustChangePassword: true, active: true }).where(eq(staff.id, id))
    await tx.delete(staffRecoveryCodes).where(eq(staffRecoveryCodes.staffId, id))
    const sessionsEnded = await endStaffSessions(tx, id)
    const name = locked.target.name
    changed.email = locked.target.email
    if (change.kind === 'reactivate') {
      await recordAction(tx, actor, 'staff.reactivated', 'staff', id, { role: locked.target.role })
      return { ok: true as const, message: `${name} is active again.`, password, name, id }
    }
    await recordAction(tx, actor, 'staff.password_reset', 'staff', id, { sessionsEnded })
    return { ok: true as const, message: `${name} has a new temporary password.`, password, name, id }
  })
  // Someone locked out by wrong passwords (the usual reason for a reset) can sign in with the new one at once.
  if (result.ok && changed.email) {
    await clearStaffSignInLimit(changed.email).catch((error: unknown) => {
      console.error('[admin/staff] the sign-in lock could not be lifted', error instanceof Error ? error.message : 'unknown error')
    })
  }
  return result
}

/**
 * Gives a staff member a new temporary password (returned once), signs them out everywhere, and
 * asks them to choose their own when they next sign in. Not for one's own password (Change password).
 */
export async function resetStaffPassword(actor: Actor, raw: unknown): Promise<AdminResult<WithPassword>> {
  return withTemporaryPassword(actor, raw, { kind: 'reset' })
}

/**
 * Lets a deactivated staff member sign in again, in the role they had, with a new temporary
 * password (returned once): whatever password they had before is not trusted again.
 */
export async function reactivateStaff(actor: Actor, raw: unknown): Promise<AdminResult<WithPassword>> {
  return withTemporaryPassword(actor, raw, { kind: 'reactivate' })
}
