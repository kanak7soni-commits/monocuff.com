import { execFileSync } from 'node:child_process'
import { and, asc, desc, eq } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asBrowser, jar, newBrowser, type Browser } from './setup'
import { saveSettingsAction } from '@/app/actions/admin/site/settings'
import { stringsIn } from '@/lib/site/checks'
import { contactToForm, storeToForm, type FlatForm } from '@/lib/site/settings-forms'
import { updateDetails } from '@/server/account'
import { signInStaff } from '@/server/admin/auth'
import type { StaffRole } from '@/server/admin/permissions'
import { readDocument } from '@/server/admin/site/documents'
import { sendCode, verifyCode } from '@/server/auth'
import { addToBag } from '@/server/cart'
import { db } from '@/server/db/client'
import { orders, outbox, products, rateLimitHits, users, variants } from '@/server/db/schema'
import { sendOrderConfirmation } from '@/server/messages'
import { setOrderWhatsappUpdates } from '@/server/order-updates'
import { placeOrder } from '@/server/orders'
import { getDocument, getSettings, listPages } from '@/server/site'
import { loadStartingContent } from '@/server/site/load'

/*
 * The shop's identity and customer care as the owner sets them (Settings, Store details and Contact
 * and legal), followed to where customers meet them: WhatsApp with its own number or not offered at
 * all, the CIN on orders and messages.
 */

const PASSWORD = 'stitchford-office-2026'
const EMAIL = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com' } as const
const office: Partial<Record<StaffRole, Browser>> = {}
const TO_FORM = { store: storeToForm, contact: contactToForm } as const

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  await db.delete(rateLimitHits)
  for (const role of ['owner', 'manager'] as const) {
    const browser = newBrowser()
    const signed = await asBrowser(browser, () => signInStaff(EMAIL[role], PASSWORD))
    if (!signed.ok) throw new Error(`could not sign in ${role}`)
    office[role] = browser
  }
}, 180_000)

beforeEach(async () => {
  jar.clear()
  await loadStartingContent(db, { reset: true })
})

function formOf(fields: Record<string, string>): FormData {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) form.set(name, value)
  return form
}

/** Saves Store details or Contact and legal with some fields changed, as its screen sends it. */
async function save(group: keyof typeof TO_FORM, changes: FlatForm, role: 'owner' | 'manager' = 'owner') {
  const document = await readDocument(`settings.${group}`)
  const fields = { ...(TO_FORM[group] as (value: unknown) => FlatForm)(document.value), ...changes }
  return asBrowser(office[role]!, () => saveSettingsAction(null, formOf({ ...fields, group, version: String(document.info.version) })))
}

async function latest(recipient: string, template: string) {
  const [row] = await db
    .select()
    .from(outbox)
    .where(and(eq(outbox.recipient, recipient), eq(outbox.template, template)))
    .orderBy(desc(outbox.createdAt))
    .limit(1)
  return row!
}

const address = { fullName: 'Meera Iyer', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', landmark: '', city: 'Bengaluru', stateCode: '29' }

/** Places a cash-on-delivery order asking for updates on WhatsApp; its number. */
async function placeAsking(): Promise<string> {
  const [variant] = await db
    .select({ id: variants.id })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(products.slug, 'the-poplin-shirt'), eq(variants.size, 'L')))
    .orderBy(asc(variants.id))
  await addToBag(variant!.id)
  const placed = await placeOrder({ mobile: '99000 12345', email: 'meera.iyer@example.in', whatsappUpdates: true, newsletter: false, address, billingSame: true, deliveryMethod: 'standard', payment: { method: 'cod' } })
  if (!placed.ok) throw new Error(placed.message)
  return placed.orderNumber
}

const CONFIRMATION = { email: 'meera.iyer@example.in', mobile: '+919900012345', whatsapp: true, name: 'Meera Iyer', orderNumber: 'SF-0999', total: 1_499_00, deliveryFee: 0, codFee: 0, arrives: 'Thursday 29 October' }

describe('WhatsApp', () => {
  it('is not offered anywhere once the owner turns it off: no word of it on any page or in the menus, and back when it is on again', async () => {
    expect(await save('contact', { 'whatsapp.on': 'off' }, 'manager')).toMatchObject({ ok: false, message: 'Only owners can do this.' })
    const told = async () => {
      const documents = [await getSettings().then(({ menus, announcement }) => ({ menus, announcement })), await listPages(), await getDocument('home.men'), await getDocument('home.bands')]
      return documents.flatMap((document) => stringsIn(document).map((field) => field.text)).filter((text) => /whatsapp|wa\.me/i.test(text))
    }
    expect((await told()).length).toBeGreaterThan(5)
    expect(await save('contact', { 'whatsapp.on': 'off' })).toMatchObject({ ok: true })
    expect(await told()).toEqual([])
    expect(await save('contact', { 'whatsapp.on': 'on' })).toMatchObject({ ok: true })
    expect((await told()).length).toBeGreaterThan(5)
  })

  it('has its own number when one is entered, on the pages and in messages', async () => {
    expect(await save('contact', { 'whatsapp.phone': '98200 00000' })).toMatchObject({ ok: true })
    expect((await getSettings()).contact.whatsapp).toEqual({ on: true, phone: '+91 98200 00000' })
    expect(JSON.stringify(await listPages())).toContain('https://wa.me/919820000000')
    await sendOrderConfirmation(CONFIRMATION)
    expect((await latest(CONFIRMATION.email, 'order-confirmed')).body).toContain('please call us on +91 22 6900 0418 or WhatsApp +91 98200 00000 (Monday to Saturday')
    expect((await latest(CONFIRMATION.mobile, 'order-confirmed')).channel).toBe('whatsapp')
  })

  it('refuses order updates on WhatsApp while it is off, at checkout, on the order and in the account, and sends them by SMS', async () => {
    const before = await placeAsking()
    expect((await db.select().from(orders).where(eq(orders.number, before)))[0]!.whatsappUpdates).toBe(true)
    expect(await setOrderWhatsappUpdates(before, false)).toMatchObject({ ok: true, whatsappUpdates: false })
    await save('contact', { 'whatsapp.on': 'off' })
    expect(await setOrderWhatsappUpdates(before, true)).toMatchObject({ ok: false, message: 'Order updates on WhatsApp are not available. We will send your updates by SMS and email.' })

    jar.clear()
    const after = await placeAsking()
    expect((await db.select().from(orders).where(eq(orders.number, after)))[0]!.whatsappUpdates).toBe(false)
    const sms = await latest(CONFIRMATION.mobile, 'order-confirmed')
    expect(sms.channel).toBe('sms')
    expect((await latest(CONFIRMATION.email, 'order-confirmed')).body).toContain('please call us on +91 22 6900 0418 (Monday')
    // An order that had chosen WhatsApp earlier is told by SMS too.
    await sendOrderConfirmation(CONFIRMATION)
    expect((await latest(CONFIRMATION.mobile, 'order-confirmed')).channel).toBe('sms')

    jar.clear()
    await sendCode('98200 41873')
    const code = (await latest('+919820041873', 'sign-in-code')).body.match(/^\d{6}/)![0]
    expect((await verifyCode('98200 41873', code)).ok).toBe(true)
    expect(await updateDetails({ whatsappUpdates: true })).toMatchObject({ ok: false, message: expect.stringContaining('not available') })
    // Turning it off is always taken.
    expect(await updateDetails({ whatsappUpdates: false })).toMatchObject({ ok: true })
    expect((await db.select().from(users).where(eq(users.mobile, '+919820041873')))[0]!.marketingWhatsappConsentAt).toBeNull()
  })
})

describe('the CIN', () => {
  it('goes with new orders, and orders placed before it keep none', async () => {
    const before = await placeAsking()
    expect(await save('contact', { cin: 'U14101MH2024' })).toMatchObject({ ok: false, fieldErrors: { cin: expect.stringContaining('21-character CIN') } })
    expect(await save('contact', { cin: 'u14101mh2024ptc123456' })).toMatchObject({ ok: true })
    jar.clear()
    const after = await placeAsking()
    const seller = async (number: string) => (await db.select().from(orders).where(eq(orders.number, number)))[0]!.seller!
    expect(await seller(before)).not.toHaveProperty('cin')
    expect(await seller(after)).toMatchObject({ cin: 'U14101MH2024PTC123456' })
  })
})
