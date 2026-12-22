import 'server-only'

import { createHash, randomBytes } from 'node:crypto'
import { and, eq, gt, lte, ne, or, sql } from 'drizzle-orm'
import { io } from 'next/cache'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { cache } from 'react'
import { ADMIN_NO_ACCESS, ADMIN_PASSWORD, adminSignInHref } from '@/lib/admin-paths'
import { store } from '@/theme/store'
import { db, type Tx } from '../db/client'
import { staff, staffSessions } from '../db/schema'
import { env } from '../env'
import { PERMISSIONS, can, type Permission, type StaffRole } from './permissions'

/**
 * Staff sessions: the office's own cookie (store.storageKeys.staff, "…_staff"), separate from the
 * shop's. It holds a random token; the database keeps only its SHA-256. A session lasts twelve
 * hours from the last request (sliding), and never more than seven days from signing in. A
 * deactivated staff member's sessions stop working at once.
 *
 * Pages call `requireStaff(permission, next)` inside a Suspense boundary; Server Actions call
 * `authorizeStaff(permission)` and return its refusal as it is. See ./README.md.
 */

export const STAFF_COOKIE = store.storageKeys.staff
/** Hours a session lasts after the last request. */
export const STAFF_IDLE_HOURS = 12
/** Days a session can last at most, however busy, before signing in again. */
export const STAFF_MAX_DAYS = 7
/** The session's expiry is moved on at most this often, so a busy page does not write on every request. */
const TOUCH_EVERY_SECONDS = 60

export interface StaffViewer {
  id: string
  email: string
  name: string
  role: StaffRole
  /** Signed in with a temporary password: must choose a new one before doing anything else. */
  mustChangePassword: boolean
  /** The session's id (the token's SHA-256). */
  sessionId: string
}

export function staffSessionId(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

/** 32 random bytes in base64url, as startStaffSession makes them. Anything else is not looked up. */
function isToken(value: unknown): value is string {
  return typeof value === 'string' && /^[\w-]{43}$/.test(value)
}

/** The cookie's settings: HTTP-only, same-site strict, secure in production, for the whole site. */
export function staffCookieOptions(maxAgeSeconds = STAFF_IDLE_HOURS * 3600) {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'strict' as const,
    path: '/',
    maxAge: maxAgeSeconds,
  }
}

/** Twelve hours from now, but never past seven days from when the session began. */
const slidingExpiry = sql`least(now() + make_interval(hours => ${STAFF_IDLE_HOURS}), ${staffSessions.createdAt} + make_interval(days => ${STAFF_MAX_DAYS}))`

export interface StaffSessionLookup {
  staff: StaffViewer
  /** The session's expiry was moved on by this lookup, so the cookie should be refreshed too. */
  touched: boolean
}

/**
 * The staff member a cookie token belongs to, moving the session's expiry on (at most once a
 * minute). Null for a missing or malformed token, an unknown or expired session, or a
 * deactivated staff member. Works outside a request (the proxy and tests call it directly).
 */
export async function staffForToken(token: string | null | undefined): Promise<StaffSessionLookup | null> {
  if (!isToken(token)) return null
  const id = staffSessionId(token)
  const [row] = await db
    .select({
      id: staff.id,
      email: staff.email,
      name: staff.name,
      role: staff.role,
      mustChangePassword: staff.mustChangePassword,
      // Compared by the database, whose clock set it; the time read here instead makes Next.js warn on every office page.
      due: sql<boolean>`${staffSessions.lastSeenAt} < now() - make_interval(secs => ${TOUCH_EVERY_SECONDS})`,
    })
    .from(staffSessions)
    .innerJoin(staff, eq(staff.id, staffSessions.staffId))
    .where(and(eq(staffSessions.id, id), gt(staffSessions.expiresAt, sql`now()`), eq(staff.active, true)))
    .limit(1)
  if (!row) return null
  let touched = false
  if (row.due) {
    const moved = await db
      .update(staffSessions)
      .set({ lastSeenAt: sql`now()`, expiresAt: slidingExpiry })
      .where(and(eq(staffSessions.id, id), gt(staffSessions.expiresAt, sql`now()`)))
      .returning({ id: staffSessions.id })
    touched = moved.length > 0
  }
  return {
    staff: { id: row.id, email: row.email, name: row.name, role: row.role, mustChangePassword: row.mustChangePassword, sessionId: id },
    touched,
  }
}

/** The signed-in staff member, or null. Request-time (reads the cookie): render inside Suspense. Deduplicated per request. */
export const getStaff = cache(async (): Promise<StaffViewer | null> => {
  const token = (await cookies()).get(STAFF_COOKIE)?.value
  // As in the shop's getViewer (../session.ts): office pages read the clock too.
  await io()
  return (await staffForToken(token))?.staff ?? null
})

/**
 * For pages (inside a Suspense boundary), and for Server Actions content to be redirected: the
 * signed-in staff member who may do `permission`. Signed out, they are sent to sign in and back to
 * `next` (a path in the office; the overview by default); signed in with a temporary password, to
 * choose a new one; without the permission, to the page that says their role does not include it.
 */
export async function requireStaff(permission?: Permission | null, next?: string): Promise<StaffViewer> {
  const viewer = await getStaff()
  if (!viewer) redirect(adminSignInHref(next))
  if (viewer.mustChangePassword) redirect(ADMIN_PASSWORD)
  if (permission && !can(viewer.role, permission)) redirect(ADMIN_NO_ACCESS)
  return viewer
}

export type StaffAccess = { ok: true; staff: StaffViewer } | { ok: false; message: string }

/** Who may do something, in words, for a refusal: "Only managers and owners can do this." */
export function refusalFor(permission: Permission): string {
  const roles: readonly StaffRole[] = PERMISSIONS[permission]
  return roles.includes('manager') ? 'Only managers and owners can do this.' : 'Only owners can do this.'
}

/**
 * For Server Actions: the signed-in staff member allowed to do `permission`, or a refusal to return
 * to the form as it is (`{ ok: false, message }`). Never throws or redirects.
 *
 *   const access = await authorizeStaff('orders.cancel')
 *   if (!access.ok) return access
 */
export async function authorizeStaff(permission?: Permission | null): Promise<StaffAccess> {
  const viewer = await getStaff()
  if (!viewer) return { ok: false, message: 'You have been signed out. Please sign in again.' }
  if (viewer.mustChangePassword) return { ok: false, message: 'Please choose a new password before making changes.' }
  if (permission && !can(viewer.role, permission)) return { ok: false, message: refusalFor(permission) }
  return { ok: true, staff: viewer }
}

/**
 * Starts a session for a staff member inside the caller's transaction and returns its token (for
 * the cookie). The session that `previousToken` belonged to, if any, is ended: signing in always
 * gives a fresh token (no session fixation).
 */
export async function startStaffSession(
  tx: Tx,
  staffId: string,
  options: { userAgent?: string | null; previousToken?: string | null } = {},
): Promise<string> {
  const token = randomBytes(32).toString('base64url')
  if (isToken(options.previousToken)) await tx.delete(staffSessions).where(eq(staffSessions.id, staffSessionId(options.previousToken)))
  await tx.insert(staffSessions).values({
    id: staffSessionId(token),
    staffId,
    userAgent: options.userAgent ? options.userAgent.slice(0, 300) : null,
    expiresAt: sql`now() + make_interval(hours => ${STAFF_IDLE_HOURS})`,
  })
  return token
}

/** Sets the staff cookie (Server Actions and Route Handlers only). */
export async function writeStaffCookie(token: string): Promise<void> {
  ;(await cookies()).set(STAFF_COOKIE, token, staffCookieOptions())
}

/** The token in this request's staff cookie, if any. */
export async function staffCookieToken(): Promise<string | undefined> {
  return (await cookies()).get(STAFF_COOKIE)?.value
}

/**
 * Signs this browser out of the office: the cookie goes first, then the session on the server
 * (if the database cannot be reached for a moment, the browser is still signed out and the
 * session, whose token no browser holds any more, simply expires).
 */
export async function signOutStaff(): Promise<void> {
  const jar = await cookies()
  const token = jar.get(STAFF_COOKIE)?.value
  jar.delete(STAFF_COOKIE)
  if (!isToken(token)) return
  try {
    await db.delete(staffSessions).where(eq(staffSessions.id, staffSessionId(token)))
  } catch (error) {
    console.error('[admin] signed out in the browser; the staff session row could not be deleted now', error)
  }
}

/**
 * Ends every session of a staff member (deactivated, password reset or changed), except
 * `exceptSessionId` (the browser that changed its own password). Returns how many ended.
 */
export async function endStaffSessions(tx: Tx | typeof db, staffId: string, exceptSessionId?: string | null): Promise<number> {
  const ended = await tx
    .delete(staffSessions)
    .where(and(eq(staffSessions.staffId, staffId), exceptSessionId ? ne(staffSessions.id, exceptSessionId) : undefined))
    .returning({ id: staffSessions.id })
  return ended.length
}

/** Deletes expired sessions and those of deactivated staff. Run by the scheduled job; returns how many went. */
export async function pruneStaffSessions(): Promise<number> {
  const inactive = db.select({ id: staff.id }).from(staff).where(eq(staff.active, false))
  const removed = await db
    .delete(staffSessions)
    .where(or(lte(staffSessions.expiresAt, sql`now()`), sql`${staffSessions.staffId} in ${inactive}`))
    .returning({ id: staffSessions.id })
  return removed.length
}
