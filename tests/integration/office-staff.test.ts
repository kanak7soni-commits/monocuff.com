import { execSync } from 'node:child_process'
import { eq } from 'drizzle-orm'
import { NextRequest } from 'next/server'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asBrowser, jar, newBrowser } from './setup'
import { actor, rowsOf } from './office-orders'
import { listActions, recordAction } from '@/server/admin/audit'
import { changeOwnPassword, signInStaff } from '@/server/admin/auth'
import { exportHistory, historyPeople, listHistory } from '@/server/admin/history'
import { createRecoveryCodes, recoverWithCode, recoveryCodesLeft } from '@/server/admin/recovery'
import { getStaff, STAFF_COOKIE } from '@/server/admin/session'
import { deactivateStaff, getStaffMember, reactivateStaff, signOutStaffDevice, updateStaff } from '@/server/admin/staff'
import { db } from '@/server/db/client'
import { rateLimitHits, staff, staffActions, staffRecoveryCodes, staffSessions } from '@/server/db/schema'

/* Owners' recovery codes, a staff member's details and devices, and the history of everyone's changes. */

const PASSWORD = 'stitchford-office-2026'
const PRIYA = 'priya@stitchford.com'
const ARJUN = 'arjun@stitchford.com'

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
})
beforeEach(async () => {
  jar.clear()
  await db.delete(rateLimitHits)
})

async function office(email: string, password = PASSWORD, userAgent = 'Mozilla/5.0 (Windows NT 10.0) Chrome/141.0 Safari/537.36') {
  const browser = newBrowser()
  const result = await asBrowser(browser, () => signInStaff(email, password, { userAgent }))
  if (!result.ok) throw new Error(result.message)
  return browser
}

describe('recovery codes', () => {
  it('are made by an owner with their password, ten at a time, and kept only as hashes', async () => {
    const priya = await office(PRIYA)
    expect(await asBrowser(await office(ARJUN), () => createRecoveryCodes(PASSWORD))).toMatchObject({ ok: false, message: 'Only owners can create recovery codes.' })
    expect(await asBrowser(priya, () => createRecoveryCodes('not-the-password'))).toMatchObject({ ok: false, fieldErrors: { current: 'Incorrect current password.' } })
    const made = await asBrowser(priya, () => createRecoveryCodes(PASSWORD))
    if (!made.ok) throw new Error(made.message)
    expect(made.codes).toHaveLength(10)
    const { id } = await actor('owner')
    expect(await recoveryCodesLeft(id)).toBe(10)
    const stored = await db.select().from(staffRecoveryCodes)
    for (const code of made.codes) expect(JSON.stringify(stored)).not.toContain(code)
    // New codes replace the old.
    const again = await asBrowser(priya, () => createRecoveryCodes(PASSWORD))
    if (!again.ok) throw new Error(again.message)
    expect(await recoverWithCode({ email: PRIYA, code: made.codes[0], password: 'a-new-long-password-1' })).toMatchObject({ ok: false, fieldErrors: { code: 'Incorrect email address or recovery code.' } })
    expect(await recoveryCodesLeft(id)).toBe(10)
  })

  it('set a new password once, sign every other device out, and sign this one in', async () => {
    const elsewhere = await office(PRIYA)
    const made = await asBrowser(elsewhere, () => createRecoveryCodes(PASSWORD))
    if (!made.ok) throw new Error(made.message)
    const { id } = await actor('owner')
    const here = newBrowser()
    const use = (fields: object) => asBrowser(here, () => recoverWithCode({ email: PRIYA, code: made.codes[0], password: 'a-new-long-password-1', ...fields }))
    expect(await use({ password: 'short' })).toMatchObject({ ok: false, fieldErrors: { password: expect.any(String) } })
    expect(await use({ email: ARJUN })).toMatchObject({ ok: false })
    expect(await use({ email: 'nobody@example.in' })).toMatchObject({ ok: false })
    // Typed in capitals, without the hyphens.
    expect(await use({ code: made.codes[0]!.toUpperCase().replace(/-/g, ' ') })).toEqual({ ok: true })
    expect((await asBrowser(here, () => getStaff()))?.id).toBe(id)
    expect(await asBrowser(elsewhere, () => getStaff())).toBeNull()
    expect(await recoveryCodesLeft(id)).toBe(9)
    expect((await signInStaff(PRIYA, PASSWORD)).ok).toBe(false)

    // The code sets no second password. The same form, sent again because its answer was lost, signs in with the first.
    expect(await use({ password: 'a-new-long-password-2' })).toMatchObject({ ok: false, fieldErrors: { code: 'Incorrect email address or recovery code.' } })
    expect(await use({})).toEqual({ ok: true })
    expect((await asBrowser(here, () => getStaff()))?.id).toBe(id)
    expect(await recoveryCodesLeft(id)).toBe(9)
    expect((await listActions({ entity: 'staff', entityId: id })).filter((a) => a.action === 'staff.recovered')).toHaveLength(1)
    expect(await asBrowser(here, () => changeOwnPassword('a-new-long-password-1', PASSWORD))).toEqual({ ok: true })
  })

  it('are counted apart from passwords, so an owner who has tried every password they remember can use one', async () => {
    const made = await asBrowser(await office(PRIYA), () => createRecoveryCodes(PASSWORD))
    if (!made.ok) throw new Error(made.message)
    const network = { 'x-real-ip': '198.51.100.30' }
    for (let i = 0; i < 5; i++) await asBrowser(newBrowser(network), () => signInStaff(PRIYA, `an-old-password-${i}`))
    expect(await asBrowser(newBrowser(network), () => signInStaff(PRIYA, PASSWORD))).toMatchObject({ ok: false, message: expect.stringMatching(/^Too many sign-in attempts/) })
    const here = newBrowser(network)
    expect(await asBrowser(here, () => recoverWithCode({ email: PRIYA, code: made.codes[0], password: 'a-new-long-password-1' }))).toEqual({ ok: true })
    // The new password signs in at once: the wrong ones were tries at the old one.
    expect((await asBrowser(newBrowser(network), () => signInStaff(PRIYA, 'a-new-long-password-1'))).ok).toBe(true)
    expect(await asBrowser(here, () => changeOwnPassword('a-new-long-password-1', PASSWORD))).toEqual({ ok: true })
  })

  it('and the change of a password are told done when the form is sent again, and wrong only when it is', async () => {
    const [here, elsewhere] = [await office(PRIYA), await office(PRIYA)]
    const { id } = await actor('owner')
    const changes = async () => (await listActions({ entity: 'staff', entityId: id })).filter((a) => a.action === 'staff.password_changed').length
    const before = await changes()
    const next = 'a-new-long-password-3'
    const change = (current: string, to: string) => asBrowser(here, () => changeOwnPassword(current, to))
    // The answer to the first was lost: the current password typed there is no longer right, and the new one is in place.
    for (let n = 0; n < 3; n++) expect(await change(PASSWORD, next)).toEqual({ ok: true })
    expect(await changes()).toBe(before + 1)
    expect(await asBrowser(elsewhere, () => getStaff())).toBeNull()
    expect((await asBrowser(here, () => getStaff()))?.id).toBe(id)
    // Another password with the old one as the current: that is wrong, and counted.
    expect(await change(PASSWORD, 'a-new-long-password-4')).toMatchObject({ ok: false, fieldErrors: { current: 'Incorrect current password.' } })
    expect(await change(next, PASSWORD)).toEqual({ ok: true })
  })

  it('stop after five wrong tries, and end with the account', async () => {
    for (let i = 0; i < 5; i++) await recoverWithCode({ email: PRIYA, code: `wrong-${i}`, password: 'a-new-long-password-1' })
    expect(await recoverWithCode({ email: PRIYA, code: 'wrong', password: 'a-new-long-password-1' })).toMatchObject({ ok: false, message: expect.stringMatching(/^Too many attempts/) })
    const priya = await actor('owner')
    const arjun = await actor('manager')
    await db.insert(staffRecoveryCodes).values({ codeHash: 'x', staffId: arjun.id })
    expect(await deactivateStaff(priya, { id: arjun.id })).toMatchObject({ ok: true })
    expect(await recoveryCodesLeft(arjun.id)).toBe(0)
    expect(await reactivateStaff(priya, { id: arjun.id })).toMatchObject({ ok: true })
  })
})

describe('a staff member’s details and devices', () => {
  it('changes a name and email address, never to one in use, and only for owners', async () => {
    const priya = await actor('owner')
    const neha = await actor('assistant')
    expect(await updateStaff(await actor('manager'), { id: neha.id, name: 'Neha', email: 'n@stitchford.com' })).toMatchObject({ ok: false })
    expect(await updateStaff(priya, { id: neha.id, name: 'Neha Kulkarni', email: PRIYA })).toMatchObject({ ok: false, fieldErrors: { email: expect.stringContaining('already belongs to Priya') } })
    expect(await updateStaff(priya, { id: neha.id, name: 'Neha Kulkarni-Rao', email: 'NEHA.RAO@stitchford.com' })).toMatchObject({ ok: true })
    expect((await signInStaff('neha.rao@stitchford.com', PASSWORD)).ok).toBe(true)
    expect(await updateStaff(priya, { id: neha.id, name: 'Neha Kulkarni', email: 'neha@stitchford.com' })).toMatchObject({ ok: true })
    expect(await updateStaff(priya, { id: neha.id, name: 'Neha Kulkarni', email: 'neha@stitchford.com' })).toMatchObject({ ok: false, message: 'No details have been changed.' })
    // A page opened before the last change does not put the old address back.
    const seen = `Neha Kulkarni-Rao\nneha.rao@stitchford.com`
    expect(await updateStaff(priya, { id: neha.id, seen, name: 'Neha Rao', email: 'neha.rao@stitchford.com' })).toEqual({
      ok: false,
      conflict: true,
      message: expect.stringMatching(/^You changed these details at .+\. Open the latest version to see your changes\.$/),
    })
    expect((await getStaffMember(priya, neha.id))!.email).toBe('neha@stitchford.com')
    // An owner edits their own too.
    expect(await updateStaff(priya, { id: priya.id, name: 'Priya N Nair', email: PRIYA })).toMatchObject({ ok: true })
    expect(await updateStaff(priya, { id: priya.id, name: 'Priya Nair', email: PRIYA })).toMatchObject({ ok: true })
  })

  it('lists the devices signed in and signs one out, leaving the others', async () => {
    const neha = await actor('assistant')
    await db.delete(staffSessions).where(eq(staffSessions.staffId, neha.id))
    const till = await office('neha@stitchford.com')
    const phone = await office('neha@stitchford.com', PASSWORD, 'Mozilla/5.0 (Linux; Android 16) Chrome/141.0 Mobile Safari/537.36')
    const priya = await actor('owner')
    const seen = (await getStaffMember(priya, neha.id))!.signedInOn
    expect(seen.map((d) => d.browser).sort()).toEqual(['Chrome on Android', 'Chrome on Windows'])
    const lost = seen.find((d) => d.browser === 'Chrome on Android')!
    // Only from the account it belongs to.
    expect(await signOutStaffDevice(priya, { id: priya.id, session: lost.id })).toMatchObject({ ok: false })
    expect(await signOutStaffDevice(priya, { id: neha.id, session: lost.id })).toMatchObject({ ok: true })
    expect(await signOutStaffDevice(priya, { id: neha.id, session: lost.id })).toMatchObject({ ok: false })
    expect(await asBrowser(phone, () => getStaff())).toBeNull()
    expect((await asBrowser(till, () => getStaff()))?.id).toBe(neha.id)
  })
})

describe('a form sent once its session has ended', () => {
  it('is answered by the form itself: the cookie is forgotten with the next page, which goes to the sign-in', async () => {
    const { proxy } = await import('@/proxy')
    const ask = (method: string) => proxy(new NextRequest('http://localhost:3000/admin/orders/new', { method, headers: { cookie: `${STAFF_COOKIE}=${'a'.repeat(43)}` } }))
    // A cookie changed while an action runs has the page read again in its answer, which leaves for the sign-in: what was typed was lost.
    const sent = await ask('POST')
    expect(sent.headers.get('set-cookie')).toBeNull()
    expect(sent.headers.get('location')).toBeNull()
    const opened = await ask('GET')
    expect(opened.headers.get('location')).toBe('http://localhost:3000/admin/sign-in?next=%2Fadmin%2Forders%2Fnew')
    expect(opened.headers.get('set-cookie')).toContain(`${STAFF_COOKIE}=;`)
    // Not kept by the browser: Back, once signed in, opens the page and not the way to the sign-in again.
    expect(opened.status).toBe(307)
    expect(opened.headers.get('cache-control')).toContain('no-store')
  })
})

describe('the history', () => {
  it('holds everyone’s changes, named and linked, and is narrowed by person, section and days', async () => {
    const priya = await actor('owner')
    const arjun = await actor('manager')
    await db.delete(staffActions)
    await recordAction(db, arjun, 'document.saved', 'document', 'settings.policies', { version: 2 })
    await recordAction(db, arjun, 'document.saved', 'document', 'settings.announcement', { version: 2 })
    await recordAction(db, arjun, 'product.price_changed', 'product', 'the-oxford-shirt', { from: { price: 104_900 }, to: { price: 114_900 } })
    await recordAction(db, priya, 'page.removed', 'page', '/help/old', { id: 999_999, title: 'An old page' })
    await recordAction(db, priya, 'staff.signed_in', 'staff', priya.id)
    await recordAction(db, priya, 'customer.erased', 'customer', '+91 99••• ••001', { who: '+91 99••• ••001' })

    const all = await listHistory()
    expect(all.total).toBe(6)
    const by = (action: string) => all.entries.find((e) => e.action === action)!
    expect(by('product.price_changed').subject).toEqual({ name: 'The Oxford Shirt', href: '/admin/products/the-oxford-shirt' })
    expect(by('page.removed').subject).toEqual({ name: 'An old page (page)', href: null })
    expect(by('staff.signed_in').subject).toBeNull()
    expect(by('customer.erased').subject).toEqual({ name: '+91 99••• ••001', href: null })
    expect(all.entries.filter((e) => e.action === 'document.saved').map((e) => e.subject)).toEqual([
      { name: 'Announcement', href: '/admin/site/announcement' },
      { name: 'Policies', href: '/admin/settings/policies' },
    ])

    expect((await listHistory({ person: arjun.id })).total).toBe(3)
    expect((await listHistory({ section: 'settings' })).entries.map((e) => e.entityId)).toEqual(['settings.policies'])
    expect((await listHistory({ section: 'site' })).entries.map((e) => e.entityId).sort()).toEqual(['/help/old', 'settings.announcement'])
    expect((await listHistory({ to: '2020-01-01' })).total).toBe(0)
    expect((await historyPeople()).map((p) => p.name)).toEqual(['Arjun Shah', 'Priya Nair'])
    expect((await rowsOf(exportHistory({ person: priya.id }))).map((r) => r.what)).toEqual(['Personal data erased', 'Signed in', 'Page removed'])
    expect(await db.select().from(staff)).toHaveLength(3)
  })
})
