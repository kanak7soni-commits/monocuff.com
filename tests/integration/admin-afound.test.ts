import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { and, asc, count, desc, eq, sql } from 'drizzle-orm'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, cookieOptions, jar, newBrowser, type Browser } from './setup'
import { staffSignInAction } from '@/app/actions/admin/auth'
import { ANSWERED_HERE } from '@/lib/form-values'
import { hashPassword } from '@/lib/password'
import { recordAction, listActions } from '@/server/admin/audit'
import { STAFF_SIGN_IN_FAILED, changeOwnPassword, signInRules, signInStaff } from '@/server/admin/auth'
import { ALL_PERMISSIONS, PERMISSIONS, STAFF_ROLES, can, type StaffRole } from '@/server/admin/permissions'
import {
  STAFF_COOKIE,
  authorizeStaff,
  endStaffSessions,
  getStaff,
  pruneStaffSessions,
  requireStaff,
  signOutStaff,
  staffForToken,
} from '@/server/admin/session'
import { addToBag } from '@/server/cart'
import { db } from '@/server/db/client'
import { orderLines, orders, products, rateLimitHits, returnLines, returns, staff, staffActions, staffSessions, stockMovements, users, variants } from '@/server/db/schema'
import { expireStaleOrders, placeOrder } from '@/server/orders'
import { getReturnable, requestReturn } from '@/server/returns'
import { SESSION_COOKIE, getViewer, signInAs } from '@/server/session'
import { takeRate } from '@/server/rate-limit'
import { moveStock, restockReturned } from '@/server/stock-movements'

/*
 * The office's foundation against a real database: staff sign-in with its limits and lockout,
 * sessions (cookie, expiry, sliding, rotation, sign-out, deactivation), what each role may do,
 * staff and customers kept apart, the audit log, the stock ledger written by orders and returns,
 * and the admin:create script.
 */

const env = { ...process.env }
const PASSWORD = 'stitchford-office-2026'
const PRIYA = 'priya@stitchford.com'
const ARJUN = 'arjun@stitchford.com'
const NEHA = 'neha@stitchford.com'
const EMAIL_FOR: Record<StaffRole, string> = { owner: PRIYA, manager: ARJUN, assistant: NEHA }

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts')
})
beforeEach(async () => {
  jar.clear()
  cookieOptions.clear()
  await db.delete(rateLimitHits)
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

function execSync(command: string) {
  execFileSync('sh', ['-c', command], { env, stdio: 'pipe' })
}

const sha256 = (token: string) => createHash('sha256').update(token).digest('hex')

/** Signs in in a browser of its own and returns it with its token. */
async function signedIn(email: string, password = PASSWORD, headers: Record<string, string> = {}): Promise<{ browser: Browser; token: string }> {
  const browser = newBrowser(headers)
  const result = await asBrowser(browser, () => signInStaff(email, password))
  if (!result.ok) throw new Error(`could not sign in ${email}: ${result.message}`)
  return { browser, token: browser.jar.get(STAFF_COOKIE)! }
}

/** A staff member made for one test, so changes to them leave the seeded staff alone. */
async function makeStaff(role: StaffRole, options: { mustChangePassword?: boolean; password?: string } = {}) {
  const email = `staff.${Math.random().toString(36).slice(2, 10)}@example.in`
  const [row] = await db
    .insert(staff)
    .values({ email, name: 'Test Person', role, passwordHash: await hashPassword(options.password ?? PASSWORD), mustChangePassword: options.mustChangePassword ?? false })
    .returning()
  return row!
}

/** The redirect a call made, from the error Next.js throws for redirect(). */
async function redirectOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
  } catch (error) {
    const digest = (error as { digest?: string }).digest ?? ''
    if (digest.startsWith('NEXT_REDIRECT')) return digest.split(';')[2]!
    throw error
  }
  throw new Error('expected a redirect')
}

async function staffId(email: string) {
  const [row] = await db.select({ id: staff.id }).from(staff).where(eq(staff.email, email))
  return row!.id
}

describe('the seed', () => {
  it('adds an owner, a manager and an assistant outside production, with the sample password', async () => {
    const rows = await db.select({ email: staff.email, name: staff.name, role: staff.role, active: staff.active }).from(staff).orderBy(asc(staff.name))
    expect(rows).toEqual([
      { email: ARJUN, name: 'Arjun Shah', role: 'manager', active: true },
      { email: NEHA, name: 'Neha Kulkarni', role: 'assistant', active: true },
      { email: PRIYA, name: 'Priya Nair', role: 'owner', active: true },
    ])
    for (const email of [PRIYA, ARJUN, NEHA]) expect((await asBrowser(newBrowser(), () => signInStaff(email, PASSWORD))).ok).toBe(true)
  })
})

describe('signing in', () => {
  it('starts a session with an HTTP-only, same-site strict cookie that holds only a random token', async () => {
    const before = Date.now()
    const result = await signInStaff(PRIYA, PASSWORD, { userAgent: 'Test browser' })
    expect(result).toMatchObject({ ok: true, staff: { name: 'Priya Nair', role: 'owner', mustChangePassword: false } })
    const token = jar.get(STAFF_COOKIE)!
    expect(token).toMatch(/^[\w-]{43}$/)
    expect(cookieOptions.get(STAFF_COOKIE)).toEqual({ httpOnly: true, secure: false, sameSite: 'strict', path: '/', maxAge: 12 * 3600 })
    // The database keeps only the token's SHA-256: a copy of the table opens nothing.
    expect(await db.select().from(staffSessions).where(eq(staffSessions.id, token))).toHaveLength(0)
    const [session] = await db.select().from(staffSessions).where(eq(staffSessions.id, sha256(token)))
    expect(session!.userAgent).toBe('Test browser')
    expect(Math.abs(session!.expiresAt.getTime() - (before + 12 * 3_600_000))).toBeLessThan(60_000)
    const [member] = await db.select().from(staff).where(eq(staff.email, PRIYA))
    expect(member!.lastSignInAt!.getTime()).toBeGreaterThanOrEqual(before - 5_000)
    const [entry] = await db.select().from(staffActions).where(eq(staffActions.staffId, member!.id)).orderBy(desc(staffActions.id)).limit(1)
    expect(entry).toMatchObject({ action: 'staff.signed_in', entity: 'staff', entityId: member!.id })
    // Signing in to the office does not sign anyone in to the shop.
    expect(jar.has(SESSION_COOKIE)).toBe(false)
  })

  it('sends the cookie over HTTPS only in production', async () => {
    vi.resetModules()
    vi.stubEnv('NODE_ENV', 'production')
    const session = await import('@/server/admin/session')
    expect(session.staffCookieOptions()).toMatchObject({ httpOnly: true, secure: true, sameSite: 'strict', path: '/' })
  })

  it('accepts the email address in any case and with spaces around it', async () => {
    expect((await signInStaff('  Priya@Stitchford.COM ', PASSWORD)).ok).toBe(true)
  })

  it('gives one message for an unknown address, a wrong password and a deactivated account, and no cookie', async () => {
    const gone = await makeStaff('manager')
    await db.update(staff).set({ active: false }).where(eq(staff.id, gone.id))
    for (const [email, password] of [
      ['nobody@example.in', PASSWORD],
      [PRIYA, 'stitchford-office-2025'],
      [gone.email, PASSWORD],
    ]) {
      expect(await signInStaff(email, password)).toEqual({ ok: false, message: STAFF_SIGN_IN_FAILED })
    }
    expect(STAFF_SIGN_IN_FAILED).toBe('Incorrect email address or password.')
    expect(jar.has(STAFF_COOKIE)).toBe(false)
  })

  it('explains a missing email address or password beside the field', async () => {
    expect(await signInStaff('', '')).toEqual({
      ok: false,
      message: 'Enter your email address and password.',
      fieldErrors: { email: 'Enter your email address.', password: 'Enter your password.' },
    })
    expect(await signInStaff(PRIYA, '')).toMatchObject({ fieldErrors: { password: 'Enter your password.' } })
  })

  it('from the form, puts the message beside the password and goes on to the page asked for, inside the office only', async () => {
    const form = (fields: Record<string, string>) => {
      const data = new FormData()
      for (const [name, value] of Object.entries(fields)) data.set(name, value)
      return data
    }
    expect(await staffSignInAction(null, form({ email: PRIYA, password: 'wrong-password-1', next: '/admin/orders' }))).toEqual({
      ok: false,
      message: STAFF_SIGN_IN_FAILED,
      fieldErrors: { password: STAFF_SIGN_IN_FAILED },
      email: PRIYA,
    })
    expect(await redirectOf(asBrowser(newBrowser(), () => staffSignInAction(null, form({ email: PRIYA, password: PASSWORD, next: '/admin/orders?status=packed' }))))).toBe(
      '/admin/orders?status=packed',
    )
    for (const unsafe of ['//evil.example/admin', 'https://evil.example', '/account', '/admin/sign-in']) {
      expect(await redirectOf(asBrowser(newBrowser(), () => staffSignInAction(null, form({ email: PRIYA, password: PASSWORD, next: unsafe }))))).toBe('/admin')
    }
    const temporary = await makeStaff('assistant', { mustChangePassword: true })
    expect(await redirectOf(asBrowser(newBrowser(), () => staffSignInAction(null, form({ email: temporary.email, password: PASSWORD, next: '/admin/stock' }))))).toBe(
      '/admin/password?next=%2Fadmin%2Fstock',
    )
    // Sent by the page itself, it is told where to go, and loads that afresh: nothing of whoever used the tab before stays in it.
    const signIn = (email: string, next: string) => asBrowser(newBrowser(), () => staffSignInAction(null, form({ email, password: PASSWORD, next, [ANSWERED_HERE]: '1' })))
    expect(await signIn(PRIYA, '/admin/orders?status=packed')).toEqual({ ok: true, opens: '/admin/orders?status=packed' })
    expect(await signIn(PRIYA, 'https://evil.example')).toEqual({ ok: true, opens: '/admin' })
    expect(await signIn(temporary.email, '/admin/stock')).toEqual({ ok: true, opens: '/admin/password?next=%2Fadmin%2Fstock' })
  })
})

describe('limits on signing in', () => {
  it('lock an email address after five wrong passwords in fifteen minutes, even for the right one, then let it in again', async () => {
    for (let i = 0; i < 5; i++) expect((await signInStaff(ARJUN, `wrong-password-${i}`)).ok).toBe(false)
    const locked = await signInStaff(ARJUN, PASSWORD)
    expect(locked).toMatchObject({ ok: false })
    expect(!locked.ok && locked.message).toMatch(/^Too many sign-in attempts\. Please try again in (1[0-5]|[1-9]) minutes?\.$/)
    // Another address is not affected.
    expect((await signInStaff(NEHA, PASSWORD)).ok).toBe(true)
    // Fifteen minutes later the address can sign in again.
    await db.execute(sql`update rate_limit_hits set at = at - interval '16 minutes' where bucket = 'staff-sign-in:email'`)
    expect((await signInStaff(ARJUN, PASSWORD)).ok).toBe(true)
  })

  it('leave everybody else signing in while a stranger who knows the address tries passwords', async () => {
    const [stranger, home] = [{ 'x-real-ip': '203.0.113.50' }, { 'x-real-ip': '198.51.100.20' }]
    for (let i = 0; i < 5; i++) await asBrowser(newBrowser(stranger), () => signInStaff(PRIYA, `wrong-password-${i}`))
    expect(await asBrowser(newBrowser(stranger), () => signInStaff(PRIYA, PASSWORD))).toMatchObject({ ok: false, message: expect.stringMatching(/^Too many sign-in attempts/) })
    expect((await asBrowser(newBrowser(home), () => signInStaff(PRIYA, PASSWORD))).ok).toBe(true)
    // Signing in at home does not let the stranger go on.
    expect(await asBrowser(newBrowser(stranger), () => signInStaff(PRIYA, PASSWORD))).toMatchObject({ ok: false, message: expect.stringMatching(/^Too many sign-in attempts/) })
  })

  it('stop many networks together at a hundred wrong passwords for one email address', async () => {
    const [{ passwordHash } = { passwordHash: '' }] = await db.select({ passwordHash: staff.passwordHash }).from(staff).where(eq(staff.email, PRIYA))
    for (let network = 1; network <= 20; network++) {
      for (let i = 0; i < 5; i++) expect((await takeRate(signInRules('staff-sign-in', PRIYA, `203.0.113.${network}`, passwordHash))).ok).toBe(true)
    }
    const elsewhere = newBrowser({ 'x-real-ip': '198.51.100.21' })
    expect(await asBrowser(elsewhere, () => signInStaff(PRIYA, PASSWORD))).toMatchObject({ ok: false, message: expect.stringMatching(/^Too many sign-in attempts/) })
    // Nobody else in the office notices.
    expect((await asBrowser(newBrowser({ 'x-real-ip': '198.51.100.21' }), () => signInStaff(NEHA, PASSWORD))).ok).toBe(true)
  })

  it('count attempts sent at the same moment, so a burst cannot get past the limit', async () => {
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => asBrowser(newBrowser(), () => signInStaff(ARJUN, `wrong-password-${i}`))))
    const messages = results.map((r) => (r.ok ? 'ok' : r.message))
    expect(messages.filter((m) => m === STAFF_SIGN_IN_FAILED)).toHaveLength(5)
    expect(messages.filter((m) => m.startsWith('Too many sign-in attempts'))).toHaveLength(7)
  })

  it('count an attempt that waited behind a later one, so the order they reach the limit in does not matter', async () => {
    // Each attempt takes its time before it queues: the five ahead were stamped a moment after this one.
    const rules = [{ bucket: 'staff-sign-in:email', key: 'queued@example.in', max: 5, windowSeconds: 15 * 60 }]
    const now = Date.now()
    for (let i = 1; i <= 5; i++) expect((await takeRate(rules, new Date(now + i))).ok).toBe(true)
    expect(await takeRate(rules, new Date(now))).toMatchObject({ ok: false, bucket: 'staff-sign-in:email' })
  })

  it('stop one network address trying many email addresses', async () => {
    const office = { 'x-real-ip': '203.0.113.9' }
    for (let i = 0; i < 20; i++) {
      const result = await asBrowser(newBrowser(office), () => signInStaff(`someone.${i}@example.in`, PASSWORD))
      expect(result).toEqual({ ok: false, message: STAFF_SIGN_IN_FAILED })
    }
    const refused = await asBrowser(newBrowser(office), () => signInStaff(PRIYA, PASSWORD))
    expect(!refused.ok && refused.message).toMatch(/^Too many sign-in attempts/)
    // Another network address is not affected.
    expect((await asBrowser(newBrowser({ 'x-real-ip': '198.51.100.4' }), () => signInStaff(PRIYA, PASSWORD))).ok).toBe(true)
  })

  it('forget an address’s wrong passwords once the right one is given', async () => {
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < 4; i++) expect((await signInStaff(NEHA, `wrong-password-${i}`)).ok).toBe(false)
      expect((await signInStaff(NEHA, PASSWORD)).ok).toBe(true)
    }
  })
})

describe('staff sessions', () => {
  it('know who is signed in, and nothing for a missing, malformed or unknown token', async () => {
    const { browser, token } = await signedIn(NEHA)
    expect(await asBrowser(browser, () => getStaff())).toMatchObject({ email: NEHA, name: 'Neha Kulkarni', role: 'assistant', sessionId: sha256(token) })
    expect(await getStaff()).toBeNull()
    for (const bad of ['', 'short', 'x'.repeat(43), `${token}x`, sha256(token)]) {
      jar.set(STAFF_COOKIE, bad)
      expect(await getStaff()).toBeNull()
    }
  })

  it('end twelve hours after the last request', async () => {
    const { browser, token } = await signedIn(NEHA)
    await db.update(staffSessions).set({ expiresAt: sql`now() - interval '1 second'` }).where(eq(staffSessions.id, sha256(token)))
    expect(await asBrowser(browser, () => getStaff())).toBeNull()
    expect(await staffForToken(token)).toBeNull()
  })

  it('slide: a request moves the expiry twelve hours on, at most once a minute', async () => {
    const { token } = await signedIn(NEHA)
    const id = sha256(token)
    await db
      .update(staffSessions)
      .set({ lastSeenAt: sql`now() - interval '5 minutes'`, expiresAt: sql`now() + interval '1 hour'` })
      .where(eq(staffSessions.id, id))
    const first = await staffForToken(token)
    expect(first?.touched).toBe(true)
    const [moved] = await db.select().from(staffSessions).where(eq(staffSessions.id, id))
    expect(Math.abs(moved!.expiresAt.getTime() - (Date.now() + 12 * 3_600_000))).toBeLessThan(60_000)
    expect((await staffForToken(token))?.touched).toBe(false)
  })

  it('never last more than seven days, however busy', async () => {
    const { token } = await signedIn(NEHA)
    const id = sha256(token)
    await db
      .update(staffSessions)
      .set({ createdAt: sql`now() - interval '7 days' + interval '1 hour'`, lastSeenAt: sql`now() - interval '5 minutes'` })
      .where(eq(staffSessions.id, id))
    await staffForToken(token)
    const [session] = await db.select().from(staffSessions).where(eq(staffSessions.id, id))
    expect(Math.abs(session!.expiresAt.getTime() - (Date.now() + 3_600_000))).toBeLessThan(60_000)
  })

  it('get a new token on every sign-in, and the token from before opens nothing', async () => {
    const browser = newBrowser()
    await asBrowser(browser, () => signInStaff(NEHA, PASSWORD))
    const first = browser.jar.get(STAFF_COOKIE)!
    await asBrowser(browser, () => signInStaff(ARJUN, PASSWORD))
    const second = browser.jar.get(STAFF_COOKIE)!
    expect(second).not.toBe(first)
    expect(await staffForToken(first)).toBeNull()
    expect(await db.select().from(staffSessions).where(eq(staffSessions.id, sha256(first)))).toHaveLength(0)
    expect((await asBrowser(browser, () => getStaff()))?.email).toBe(ARJUN)
  })

  it('end on signing out, in the browser and on the server', async () => {
    const { browser, token } = await signedIn(NEHA)
    await asBrowser(browser, () => signOutStaff())
    expect(browser.jar.has(STAFF_COOKIE)).toBe(false)
    expect(await db.select().from(staffSessions).where(eq(staffSessions.id, sha256(token)))).toHaveLength(0)
    expect(await staffForToken(token)).toBeNull()
  })

  it('stop at once when a staff member is deactivated, and see a role change at the next request', async () => {
    const member = await makeStaff('manager')
    const { browser } = await signedIn(member.email)
    expect((await asBrowser(browser, () => authorizeStaff('refunds.issue'))).ok).toBe(true)
    await db.update(staff).set({ role: 'assistant' }).where(eq(staff.id, member.id))
    expect(await asBrowser(browser, () => authorizeStaff('refunds.issue'))).toEqual({ ok: false, message: 'Only managers and owners can do this.' })
    await db.update(staff).set({ active: false }).where(eq(staff.id, member.id))
    expect(await asBrowser(browser, () => getStaff())).toBeNull()
  })

  it('can all be ended but one, and ended and deactivated ones are cleared by the scheduled job', async () => {
    const member = await makeStaff('assistant')
    const here = await signedIn(member.email)
    const phone = await signedIn(member.email)
    const tablet = await signedIn(member.email)
    expect(await endStaffSessions(db, member.id, sha256(here.token))).toBe(2)
    expect(await staffForToken(phone.token)).toBeNull()
    expect(await staffForToken(tablet.token)).toBeNull()
    expect(await staffForToken(here.token)).not.toBeNull()

    const expired = await signedIn(NEHA)
    await db.update(staffSessions).set({ expiresAt: sql`now() - interval '1 minute'` }).where(eq(staffSessions.id, sha256(expired.token)))
    await db.update(staff).set({ active: false }).where(eq(staff.id, member.id))
    expect(await pruneStaffSessions()).toBeGreaterThanOrEqual(2)
    const left = await db.select({ id: staffSessions.id }).from(staffSessions)
    expect(left.map((s) => s.id)).not.toContain(sha256(expired.token))
    expect(left.map((s) => s.id)).not.toContain(sha256(here.token))
  })
})

describe('what each role may do', () => {
  it.each(STAFF_ROLES)('checks every permission on the server for the %s', async (role) => {
    const { browser } = await signedIn(EMAIL_FOR[role])
    for (const permission of ALL_PERMISSIONS) {
      const access = await asBrowser(browser, () => authorizeStaff(permission))
      if (can(role, permission)) {
        expect(access, permission).toMatchObject({ ok: true, staff: { role } })
        expect((await asBrowser(browser, () => requireStaff(permission))).role).toBe(role)
      } else {
        expect(access, permission).toEqual({
          ok: false,
          // Owners alone: staff accounts and the store's settings (settings.edit).
          message: (PERMISSIONS[permission] as readonly StaffRole[]).includes('manager') ? 'Only managers and owners can do this.' : 'Only owners can do this.',
        })
        expect(await redirectOf(asBrowser(browser, () => requireStaff(permission))), permission).toBe('/admin/no-access')
      }
    }
  })

  it('sends a signed-out visitor to sign in and back, and refuses their actions', async () => {
    expect(await redirectOf(requireStaff('orders.view', '/admin/orders/SF-0421'))).toBe('/admin/sign-in?next=%2Fadmin%2Forders%2FSF-0421')
    expect(await redirectOf(requireStaff('orders.view', '//evil.example'))).toBe('/admin/sign-in')
    expect(await authorizeStaff('orders.view')).toEqual({ ok: false, message: 'You have been signed out. Please sign in again.' })
  })

  it('asks for a new password before anything else after a temporary one', async () => {
    const member = await makeStaff('owner', { mustChangePassword: true })
    const { browser } = await signedIn(member.email)
    expect(await redirectOf(asBrowser(browser, () => requireStaff('orders.view')))).toBe('/admin/password')
    expect(await asBrowser(browser, () => authorizeStaff('orders.view'))).toEqual({ ok: false, message: 'Please choose a new password before making changes.' })
  })
})

describe('customers and staff', () => {
  async function ananya() {
    const [row] = await db.select().from(users).where(eq(users.mobile, '+919820041873'))
    return row!
  }

  it('a signed-in customer is not signed in to the office', async () => {
    await signInAs((await ananya()).id)
    expect(jar.get(SESSION_COOKIE)).toBeTruthy()
    expect(await getStaff()).toBeNull()
    expect(await authorizeStaff('orders.view')).toMatchObject({ ok: false })
    expect(await redirectOf(requireStaff('overview.view', '/admin'))).toBe('/admin/sign-in')
  })

  it('a customer’s session token opens nothing in the office, and a staff token nothing in the shop', async () => {
    await signInAs((await ananya()).id)
    const customerToken = jar.get(SESSION_COOKIE)!
    jar.set(STAFF_COOKIE, customerToken)
    expect(await getStaff()).toBeNull()

    const { token } = await signedIn(PRIYA)
    jar.clear()
    jar.set(SESSION_COOKIE, token)
    expect(await getViewer()).toBeNull()
  })

  it('a customer’s email address never signs in to the office', async () => {
    const customer = await ananya()
    await db.update(users).set({ passwordHash: await hashPassword('ananya-password-1') }).where(eq(users.id, customer.id))
    expect(await signInStaff(customer.email, 'ananya-password-1')).toEqual({ ok: false, message: STAFF_SIGN_IN_FAILED })
    expect(jar.has(STAFF_COOKIE)).toBe(false)
  })
})

describe('changing a password', () => {
  it('explains each problem beside its field', async () => {
    const member = await makeStaff('assistant')
    const { browser } = await signedIn(member.email)
    const change = (current: string, next: string) => asBrowser(browser, () => changeOwnPassword(current, next))
    expect(await change('not-my-password', 'a-brand-new-password')).toMatchObject({ fieldErrors: { current: 'Incorrect current password.' } })
    expect(await change(PASSWORD, 'short')).toMatchObject({ fieldErrors: { next: 'Use at least 12 characters.' } })
    expect(await change(PASSWORD, PASSWORD)).toMatchObject({ fieldErrors: { next: 'Choose a password different from your current one.' } })
    expect(await changeOwnPassword(PASSWORD, 'a-brand-new-password')).toEqual({ ok: false, message: 'You have been signed out. Please sign in again.' })
  })

  it('keeps this browser signed in, ends the others, and clears a temporary password', async () => {
    const member = await makeStaff('manager', { mustChangePassword: true })
    const here = await signedIn(member.email)
    const elsewhere = await signedIn(member.email)
    expect(await asBrowser(here.browser, () => changeOwnPassword(PASSWORD, 'a-brand-new-password'))).toEqual({ ok: true })
    expect(await staffForToken(here.token)).toMatchObject({ staff: { mustChangePassword: false } })
    expect(await staffForToken(elsewhere.token)).toBeNull()
    expect((await asBrowser(newBrowser(), () => signInStaff(member.email, PASSWORD))).ok).toBe(false)
    expect((await asBrowser(newBrowser(), () => signInStaff(member.email, 'a-brand-new-password'))).ok).toBe(true)
    const trail = await listActions({ staffId: member.id })
    expect(trail.map((a) => a.action)).toContain('staff.password_changed')
  })
})

describe('the audit log', () => {
  it('is written with the change, or not at all, and reads back in words with who did it', async () => {
    const priya = { id: await staffId(PRIYA) }
    const [order] = await db.select().from(orders).where(eq(orders.number, 'SF-0396'))
    await db.transaction(async (tx) => {
      await recordAction(tx, priya, 'order.note_added', 'order', order!.number, { length: 12 })
    })
    await expect(
      db.transaction(async (tx) => {
        await recordAction(tx, priya, 'order.shipped', 'order', order!.number)
        throw new Error('the change failed')
      }),
    ).rejects.toThrow('the change failed')
    const trail = await listActions({ entity: 'order', entityId: 'SF-0396' })
    expect(trail).toEqual([
      expect.objectContaining({ action: 'order.note_added', label: 'Note added', detail: { length: 12 }, staff: { id: priya.id, name: 'Priya Nair' } }),
    ])
  })

  it('names actions as entity.past_tense', async () => {
    const priya = { id: await staffId(PRIYA) }
    await expect(recordAction(db, priya, 'Shipped', 'order', 'SF-0396')).rejects.toThrow(/entity\.past_tense/)
    await expect(recordAction(db, priya, 'order.Shipped', 'order', 'SF-0396')).rejects.toThrow()
  })
})

/* ───────────────────────── The stock ledger ───────────────────────── */

function checkout(payment: unknown = { method: 'card' }) {
  return {
    mobile: '9876543210',
    email: 'shopper@example.in',
    whatsappUpdates: false,
    newsletter: false,
    address: { fullName: 'Asha Pillai', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', city: 'Bengaluru', stateCode: '29' },
    billingSame: true,
    deliveryMethod: 'standard',
    payment,
  }
}

/** Below this a piece can be paid in cash on delivery: the limit is ₹3,000 of goods and delivery to start with. */
const COD_PIECE_UNDER = 2_900_00

/** A size with at least this much stock; `under` keeps to pieces below a price. */
async function sizeWithStock(atLeast: number, under?: number) {
  const [row] = await db
    .select({ id: variants.id, stock: variants.stock })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(sql`${variants.stock} >= ${atLeast}`, under ? sql`${products.price} < ${under}` : undefined))
    .orderBy(asc(variants.id))
    .limit(1)
  return row!
}

async function stockOf(id: number) {
  const [row] = await db.select({ stock: variants.stock }).from(variants).where(eq(variants.id, id))
  return row!.stock
}

async function movementsOf(where: ReturnType<typeof and>) {
  return db.select().from(stockMovements).where(where).orderBy(asc(stockMovements.id))
}

/** Every size whose ledger does not add up to its stock. */
async function sizesOutOfStep() {
  return db.execute(sql`
    select v.id from variants v
    left join (select variant_id, sum(delta)::int as total from stock_movements group by variant_id) m on m.variant_id = v.id
    where coalesce(m.total, 0) <> v.stock`)
}

describe('the stock ledger', () => {
  it('starts with each size’s opening stock from the seed', async () => {
    const [opening] = await db.select({ n: count() }).from(stockMovements).where(and(eq(stockMovements.reason, 'received'), eq(stockMovements.note, 'Opening stock')))
    const [stocked] = await db.select({ n: count() }).from(variants).where(sql`${variants.stock} > 0`)
    expect(opening!.n).toBeGreaterThan(0)
    expect(opening!.n).toBeLessThanOrEqual(stocked!.n)
  })

  it('records what an order takes, and what an unpaid order gives back when its time runs out', async () => {
    const size = await sizeWithStock(3)
    const browser = newBrowser()
    const placed = await asBrowser(browser, async () => {
      const added = await addToBag(size.id, 2)
      if (!added.ok) throw new Error(added.message)
      return placeOrder(checkout())
    })
    if (!placed.ok) throw new Error(placed.message)
    const [order] = await db.select().from(orders).where(eq(orders.number, placed.orderNumber))
    expect(await stockOf(size.id)).toBe(size.stock - 2)
    expect(await movementsOf(eq(stockMovements.orderId, order!.id))).toEqual([
      expect.objectContaining({ variantId: size.id, delta: -2, reason: 'order', stockAfter: size.stock - 2, staffId: null, returnId: null }),
    ])

    await db.update(orders).set({ paymentDueBy: sql`now() - interval '1 minute'` }).where(eq(orders.id, order!.id))
    expect(await expireStaleOrders()).toBeGreaterThanOrEqual(1)
    expect(await stockOf(size.id)).toBe(size.stock)
    expect((await movementsOf(eq(stockMovements.orderId, order!.id))).map((m) => [m.reason, m.delta, m.stockAfter])).toEqual([
      ['order', -2, size.stock - 2],
      ['order_expired', 2, size.stock],
    ])
  })

  it('records the pieces of an unpaid order released when the shopper checks out again', async () => {
    const size = await sizeWithStock(2)
    const browser = newBrowser()
    const [first, second] = await asBrowser(browser, async () => {
      const added = await addToBag(size.id, 1)
      if (!added.ok) throw new Error(added.message)
      const one = await placeOrder(checkout())
      const two = await placeOrder(checkout({ method: 'netbanking', bank: 'HDFC Bank' }))
      return [one, two]
    })
    if (!first?.ok || !second?.ok) throw new Error('orders not placed')
    const [replaced] = await db.select().from(orders).where(eq(orders.number, first.orderNumber))
    expect((await movementsOf(eq(stockMovements.orderId, replaced!.id))).map((m) => m.reason)).toEqual(['order', 'order_cancelled'])
    expect(await stockOf(size.id)).toBe(size.stock - 1)
  })

  it('records cash-on-delivery orders too', async () => {
    const size = await sizeWithStock(1, COD_PIECE_UNDER)
    const placed = await asBrowser(newBrowser(), async () => {
      await addToBag(size.id, 1)
      return placeOrder(checkout({ method: 'cod' }))
    })
    if (!placed.ok) throw new Error(placed.message)
    const [order] = await db.select().from(orders).where(eq(orders.number, placed.orderNumber))
    expect(await movementsOf(eq(stockMovements.orderId, order!.id))).toEqual([expect.objectContaining({ reason: 'order', delta: -1 })])
  })

  it('moves no stock when a customer asks to return something', async () => {
    const [customer] = await db.select({ id: users.id }).from(users).where(eq(users.mobile, '+919820041873'))
    // Within SF-0371's 15 days from its delivery on 6 October.
    const now = new Date('2026-10-16T06:00:00Z')
    const before = (await db.select({ n: count() }).from(stockMovements))[0]!.n
    const requested = await asBrowser(newBrowser(), async () => {
      await signInAs(customer!.id)
      const info = await getReturnable('SF-0371', now)
      const piece = info!.lines.find((l) => l.quantity > 0)!
      return requestReturn(
        { orderNumber: 'SF-0371', lines: [{ orderLineId: piece.orderLineId, quantity: 1, reason: 'Too big', resolution: 'refund' }], pickupDate: info!.pickupDates[0], refundTo: 'original' },
        now,
      )
    })
    if (!requested.ok) throw new Error(requested.message)
    const after = (await db.select({ n: count() }).from(stockMovements))[0]!.n
    expect(after).toBe(before)

    // SF-0371's pieces are no longer in the catalogue: receiving them puts nothing back, and says so.
    const [ret] = await db.select().from(returns).where(eq(returns.number, requested.returnNumber))
    const [line] = await db.select().from(returnLines).where(eq(returnLines.returnId, ret!.id))
    const restocked = await db.transaction((tx) => restockReturned(tx, ret!.id, [{ returnLineId: line!.id, quantity: 1 }], null))
    expect(restocked).toEqual([{ returnLineId: line!.id, variantId: null, quantity: 1, backInStock: false, soldOut: false, gone: 0 }])
    expect(await movementsOf(eq(stockMovements.returnId, ret!.id))).toHaveLength(0)
  })

  it('puts received pieces back into their size, with the return, who received them and the condition', async () => {
    const size = await sizeWithStock(1, COD_PIECE_UNDER)
    const placed = await asBrowser(newBrowser(), async () => {
      await addToBag(size.id, 1)
      return placeOrder(checkout({ method: 'cod' }))
    })
    if (!placed.ok) throw new Error(placed.message)
    const [order] = await db.select().from(orders).where(eq(orders.number, placed.orderNumber))
    const [bought] = await db.select().from(orderLines).where(eq(orderLines.orderId, order!.id))
    const [ret] = await db
      .insert(returns)
      .values({ number: 'RT-9001', orderId: order!.id, status: 'picked_up', resolution: 'refund', refundAmount: bought!.unitPrice, pickupAddress: order!.shippingAddress })
      .returning()
    const [line] = await db.insert(returnLines).values({ returnId: ret!.id, orderLineId: bought!.id, quantity: 1, paid: bought!.unitPrice, reason: 'Too big' }).returning()
    const neha = await staffId(NEHA)
    const stockBefore = await stockOf(size.id)
    const restocked = await db.transaction((tx) => restockReturned(tx, ret!.id, [{ returnLineId: line!.id, quantity: 1, note: 'As new, tags on' }], neha))
    expect(restocked).toEqual([{ returnLineId: line!.id, variantId: size.id, quantity: 1, backInStock: stockBefore === 0, soldOut: false, gone: 0 }])
    expect(await stockOf(size.id)).toBe(stockBefore + 1)
    expect(await movementsOf(eq(stockMovements.returnId, ret!.id))).toEqual([
      expect.objectContaining({ variantId: size.id, delta: 1, reason: 'returned', staffId: neha, orderId: null, note: 'As new, tags on', stockAfter: stockBefore + 1 }),
    ])

    // A line of another return is refused, and nothing changes.
    const [other] = await db.select({ id: returns.id }).from(returns).where(eq(returns.number, 'RT-0119'))
    await expect(db.transaction((tx) => restockReturned(tx, other!.id, [{ returnLineId: line!.id, quantity: 1 }], neha))).rejects.toThrow(/not part of this return/)
    expect(await movementsOf(eq(stockMovements.returnId, other!.id))).toHaveLength(0)
    expect(await stockOf(size.id)).toBe(stockBefore + 1)
  })

  it('refuses to take a size below zero, and says when a size comes back into stock', async () => {
    const size = await sizeWithStock(1)
    const neha = await staffId(NEHA)
    const before = (await db.select({ n: count() }).from(stockMovements))[0]!.n
    const refused = await db.transaction((tx) => moveStock(tx, { variantId: size.id, delta: -(size.stock + 1), reason: 'damaged', staffId: neha }))
    expect(refused).toEqual({ ok: false, reason: 'below-zero', stock: size.stock })
    expect((await db.select({ n: count() }).from(stockMovements))[0]!.n).toBe(before)

    const emptied = await db.transaction((tx) => moveStock(tx, { variantId: size.id, delta: -size.stock, reason: 'correction', staffId: neha, note: 'Counted' }))
    expect(emptied).toEqual({ ok: true, before: size.stock, after: 0, backInStock: false })
    const back = await db.transaction((tx) => moveStock(tx, { variantId: size.id, delta: 3, reason: 'received', staffId: neha }))
    expect(back).toEqual({ ok: true, before: 0, after: 3, backInStock: true })
    expect(await db.transaction((tx) => moveStock(tx, { variantId: 999_999, delta: 1, reason: 'received', staffId: neha }))).toEqual({ ok: false, reason: 'not-found', stock: 0 })
    await expect(db.transaction((tx) => moveStock(tx, { variantId: size.id, delta: 0, reason: 'correction', staffId: neha }))).rejects.toThrow(RangeError)
  })

  it('gives a database that had stock before the office its opening stock, once, when the office’s migration runs', async () => {
    // The statement in drizzle/0003_admin_office.sql (a new database has no sizes then; the seed writes its own).
    const migration = readFileSync(join(__dirname, '..', '..', 'drizzle', '0003_admin_office.sql'), 'utf8')
    const backfill = migration.split('--> statement-breakpoint').find((chunk) => chunk.includes('Opening stock'))
    expect(backfill).toBeTruthy()
    // A size whose stock was there before the ledger: no movements at all.
    const size = await sizeWithStock(1)
    await db.delete(stockMovements).where(eq(stockMovements.variantId, size.id))
    const before = await db.select({ n: count() }).from(stockMovements)

    await db.execute(sql.raw(backfill!))
    await db.execute(sql.raw(backfill!))

    const after = await db.select({ n: count() }).from(stockMovements)
    expect(after[0]!.n).toBe(before[0]!.n + 1)
    const rows = await db.select().from(stockMovements).where(eq(stockMovements.variantId, size.id))
    expect(rows).toMatchObject([{ delta: size.stock, stockAfter: size.stock, reason: 'received', note: 'Opening stock', staffId: null, orderId: null }])
  })

  it('always adds up to every size’s stock', async () => {
    expect([...(await sizesOutOfStep())]).toEqual([])
  })
})

/* ───────────────────────── npm run admin:create ───────────────────────── */

function adminCreate(...args: string[]) {
  return spawnSync('npx', ['tsx', 'scripts/admin-create.ts', ...args], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

const temporaryPassword = (output: string) => /^ {2}([a-z0-9]{4}(?:-[a-z0-9]{4}){3})$/m.exec(output)?.[1]

describe('npm run admin:create', () => {
  it('creates an account with a temporary password, printed once, that must be changed', async () => {
    const run = adminCreate('--email', 'Kiran.Rao@Example.in', '--name', 'Kiran Rao', '--role', 'manager')
    expect(run.status, run.stderr).toBe(0)
    const password = temporaryPassword(run.stdout)!
    expect(password).toBeTruthy()
    const [member] = await db.select().from(staff).where(eq(staff.email, 'kiran.rao@example.in'))
    expect(member).toMatchObject({ name: 'Kiran Rao', role: 'manager', active: true, mustChangePassword: true })
    expect(member!.passwordHash).not.toContain(password)
    const signed = await signInStaff('kiran.rao@example.in', password)
    expect(signed).toMatchObject({ ok: true, staff: { mustChangePassword: true } })
    expect((await listActions({ staffId: member!.id })).map((a) => a.action)).toContain('staff.created')
  })

  it('refuses a second account for the same address, and bad details', () => {
    const again = adminCreate('--email', 'kiran.rao@example.in', '--name', 'Kiran Rao', '--role', 'manager')
    expect(again.status).toBe(1)
    expect(again.stderr).toContain('already has a staff account')
    expect(adminCreate('--email', 'nobody', '--name', 'No One', '--role', 'owner').status).toBe(1)
    expect(adminCreate('--email', 'new@example.in', '--name', 'New Person', '--role', 'admin').status).toBe(1)
  })

  it('resets the password of an existing account and signs it out everywhere', async () => {
    const member = await makeStaff('owner')
    const { token } = await signedIn(member.email)
    const run = adminCreate('--email', member.email, '--reset-password')
    expect(run.status, run.stderr).toBe(0)
    const password = temporaryPassword(run.stdout)!
    expect(await staffForToken(token)).toBeNull()
    expect((await asBrowser(newBrowser(), () => signInStaff(member.email, PASSWORD))).ok).toBe(false)
    expect((await asBrowser(newBrowser(), () => signInStaff(member.email, password))).ok).toBe(true)
    expect(adminCreate('--email', 'nobody@example.in', '--reset-password').status).toBe(1)
  })
})
