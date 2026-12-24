import { execFileSync } from 'node:child_process'
import { and, asc, desc, eq, like } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, jar, newBrowser, type Browser } from './setup'
import { restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import { versionChangesAction } from '@/app/actions/admin/site/versions'
import { savePageAction } from '@/app/actions/admin/site/pages'
import { saveSettingsAction } from '@/app/actions/admin/site/settings'
import type { Block } from '@/content/types'
import { isInterState, orderReturnDays, orderSeller, sellerSnapshot } from '@/lib/invoice'
import { formatINR } from '@/lib/money'
import { contactToForm, deliveryToForm, policiesToForm, statusToForm, storeToForm, type FlatForm, type FormGroup } from '@/lib/site/settings-forms'
import { drawableMenus } from '@/lib/site/drafts'
import { istDateTimeValue, STANDARD_HEADING, STANDARD_MESSAGES } from '@/lib/site/shop-status'
import { startingSettings } from '@/lib/site/starting-settings'
import { NO_LINKS } from '@/lib/written-links'
import { signInStaff } from '@/server/admin/auth'
import type { StaffRole } from '@/server/admin/permissions'
import { documentHistory, readDocument } from '@/server/admin/site/documents'
import { changeMenus, linkPageInMenus } from '@/server/admin/site/menu-links'
import { whereSettingsStated } from '@/server/admin/site/settings'
import { factUsage } from '@/server/admin/site/usage'
import { addToBag, getCart, setLineQuantity } from '@/server/cart'
import { getDeliveryTotals } from '@/server/checkout-defaults'
import { db } from '@/server/db/client'
import { contentPages, contentRevisions, orders, outbox, products, rateLimitHits, siteDocuments, staff, staffActions, variants } from '@/server/db/schema'
import { checkPinAction } from '@/app/actions/checkout'
import { placeOrder, retryPayment } from '@/server/orders'
import { getPaymentPage } from '@/server/payment-page'
import { getPage, getSettings, getShopRules, menusOnShop } from '@/server/site'
import { loadStartingContent } from '@/server/site/load'

/*
 * The store settings, live everywhere, and their office screens (Settings: Store details, Contact
 * and legal, Policies, Delivery; Site: Menus and footer) against a real database: who may save each
 * screen, the checks before saving (problems under the field that shows them), the conflict refusal,
 * restoring a version, the audit entry and the cache tags, "Pages that use this value", and that the shop
 * follows a change at once: order placement checks the limits the customer was shown (cash on
 * delivery, UPI), the express fee, a new GSTIN for new orders only, the return
 * window promised with an order, and the store's name in messages.
 */

/** What the engine asked of next/cache. */
const cache = vi.hoisted(() => ({ tags: [] as unknown[][] }))
vi.mock('next/cache', () => ({
  cacheLife: () => {},
  cacheTag: () => {},
  updateTag: (tag: string) => void cache.tags.push([tag, 'update']),
  revalidateTag: (...args: unknown[]) => void cache.tags.push(args),
  revalidatePath: () => {},
  refresh: () => {},
  io: async () => {},
}))

const PASSWORD = 'stitchford-office-2026'
const EMAIL: Record<StaffRole, string> = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' }
const office: Partial<Record<StaffRole, Browser>> = {}
const TO_FORM = { store: storeToForm, contact: contactToForm, policies: policiesToForm, delivery: deliveryToForm, status: statusToForm } as const

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  await db.delete(rateLimitHits)
  for (const role of ['owner', 'manager', 'assistant'] as const) {
    const browser = newBrowser()
    const signed = await asBrowser(browser, () => signInStaff(EMAIL[role], PASSWORD))
    if (!signed.ok) throw new Error(`could not sign in ${role}`)
    office[role] = browser
  }
}, 180_000)

beforeEach(async () => {
  cache.tags = []
  jar.clear()
  // The orders placed here give one mobile number: more in an hour than a customer may.
  await db.delete(rateLimitHits)
  // Every test starts from the starting content.
  await loadStartingContent(db, { reset: true })
})

/** A FormData from named fields. */
function formOf(fields: Record<string, string>): FormData {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) form.set(name, value)
  return form
}

/** The screen's fields as stored now, with `changes`, and its version. */
async function fieldsOf(group: FormGroup, changes: FlatForm = {}): Promise<{ fields: FlatForm; version: number }> {
  const document = await readDocument(`settings.${group}`)
  return { fields: { ...(TO_FORM[group] as (value: unknown) => FlatForm)(document.value), ...changes }, version: document.info.version }
}

/** Saves a settings screen as a staff member, as the screen sends it. */
async function saveSettings(role: StaffRole, group: FormGroup, changes: FlatForm = {}, at?: number) {
  const { fields, version } = await fieldsOf(group, changes)
  return asBrowser(office[role]!, () => saveSettingsAction(null, formOf({ ...fields, group, version: String(at ?? version) })))
}

async function saveMenus(role: StaffRole, change: (menus: typeof startingSettings.menus) => typeof startingSettings.menus) {
  const document = await readDocument('settings.menus')
  const value = change(structuredClone(document.value))
  return asBrowser(office[role]!, () => saveDocumentAction(null, formOf({ key: 'settings.menus', version: String(document.info.version), value: JSON.stringify(value), intent: 'publish' })))
}

/** A size of a product, in its first colour. */
async function variantOf(slug: string, size: string) {
  const [row] = await db
    .select({ id: variants.id })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(products.slug, slug), eq(variants.size, size)))
    .orderBy(asc(variants.id))
  return row!.id
}

const bengaluru = { fullName: 'Meera Iyer', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', landmark: '', city: 'Bengaluru', stateCode: '29' }

function checkout(payment: unknown, overrides: Record<string, unknown> = {}) {
  return { mobile: '99000 12345', email: 'meera.iyer@example.in', whatsappUpdates: false, newsletter: false, address: bengaluru, billingSame: true, deliveryMethod: 'standard', payment, ...overrides }
}

/** A bag holding one piece, in a fresh browser. */
async function bagWith(slug: string, size: string) {
  jar.clear()
  await addToBag(await variantOf(slug, size))
}

describe('who may change the settings', () => {
  it('lets owners save every settings screen, managers Shop status, Policies and Delivery, and assistants none', async () => {
    const changes: Record<FormGroup, FlatForm> = {
      store: { season: 'Spring 2027' },
      contact: { 'clientServices.hours': 'Monday to Sunday, 10 am to 8 pm IST' },
      policies: { returnDays: '45' },
      delivery: { couriers: JSON.stringify([{ name: 'Blue Dart', trackingUrl: '', on: true }]) },
      status: { mode: 'paused' },
    }
    for (const group of Object.keys(changes) as FormGroup[]) {
      // The money rules, the shop's status and its delivery are owners' and managers' (STITCHFORD.md §5); the rest of the settings are owners'.
      const managers = group === 'policies' || group === 'status' || group === 'delivery'
      const refusedRoles = managers ? (['assistant'] as const) : (['manager', 'assistant'] as const)
      for (const role of refusedRoles) {
        const refused = await saveSettings(role, group, changes[group])
        expect(refused, `${role} ${group}`).toMatchObject({ ok: false, message: managers ? 'Only managers and owners can do this.' : 'Only owners can do this.' })
      }
      const before = await readDocument(`settings.${group}`)
      const saved = await saveSettings(managers ? 'manager' : 'owner', group, changes[group])
      expect(saved, group).toMatchObject({ ok: true, version: before.info.version + 1 })
    }
    const settings = await getSettings()
    expect(settings.store.season).toBe('Spring 2027')
    expect(settings.contact.clientServices.hours).toBe('Monday to Sunday, 10 am to 8 pm IST')
    expect(settings.policies.returnDays).toBe(45)
    expect(settings.delivery.couriers).toEqual([{ name: 'Blue Dart', trackingUrl: '', on: true }])
  })

  it('lets a manager change the fees and the express switch, audited, and an assistant only look', async () => {
    const before = await readDocument('settings.policies')
    const saved = await saveSettings('manager', 'policies', { standardFee: '89', codFee: '39', expressOn: 'on' })
    expect(saved).toMatchObject({ ok: true, version: before.info.version + 1 })
    expect((await getSettings()).policies).toMatchObject({ standardFee: 89_00, codFee: 39_00, expressOn: true })
    const [entry] = await db.select().from(staffActions).where(eq(staffActions.entityId, 'settings.policies')).orderBy(desc(staffActions.id)).limit(1)
    expect(entry).toMatchObject({ action: 'document.saved', entity: 'document' })
    expect((entry!.detail as { changed: string[] }).changed).toEqual(expect.arrayContaining(['standardFee', 'codFee', 'expressOn']))
    expect(await saveSettings('assistant', 'policies', { standardFee: '99' })).toMatchObject({ ok: false, message: 'Only managers and owners can do this.' })
    expect((await getSettings()).policies.standardFee).toBe(89_00)
    // A fee out of range is refused beside its field, in plain words.
    expect(await saveSettings('manager', 'policies', { codFee: '1,500' })).toMatchObject({ ok: false, fieldErrors: { codFee: 'Enter no more than ₹1,000 for the cash on delivery fee.' } })
    // So is a fee or threshold cleared: it once saved the starting amount nobody typed.
    expect(await saveSettings('manager', 'policies', { standardFee: '', codFee: '', freeDeliveryFrom: '' })).toMatchObject({
      ok: false,
      fieldErrors: {
        standardFee: 'Enter the standard delivery fee in rupees.',
        codFee: 'Enter the cash on delivery fee in rupees.',
        freeDeliveryFrom: 'Enter the order value for free delivery in rupees.',
      },
    })
    expect((await getSettings()).policies).toMatchObject({ standardFee: 89_00, codFee: 39_00, freeDeliveryFrom: 999_00 })
    expect((await readDocument('settings.policies')).info.version).toBe(before.info.version + 1)
  })

  it('lets managers and owners change the menus and footer, never assistants', async () => {
    const refused = await saveMenus('assistant', (m) => ({ ...m, footer: { ...m.footer, regionLine: 'Delivering everywhere.' } }))
    expect(refused).toMatchObject({ ok: false, message: 'Only managers and owners can do this.' })
    const saved = await saveMenus('manager', (m) => ({ ...m, nav: { ...m.nav, men: [...m.nav.men.slice(0, -1), { label: 'Size guide', href: '/help/size-guide' }, m.nav.men.at(-1)!] } }))
    expect(saved.ok).toBe(true)
    const { menus } = await getSettings()
    expect(menus.nav.men.map((l) => l.label)).toContain('Size guide')
    expect(menus.nav.men.at(-1)).toEqual({ label: 'Sale', href: '/men/sale', emphasis: 'sale' })
    expect(menus.footer.regionLine).toBe(startingSettings.menus.footer.regionLine)
  })
})

describe('a draft of the menus and footer', () => {
  const save = (intent: string, change: (menus: typeof startingSettings.menus) => typeof startingSettings.menus, more: Record<string, string> = {}) =>
    readDocument('settings.menus').then((document) =>
      asBrowser(office.manager!, () => saveDocumentAction(null, formOf({ key: 'settings.menus', version: String(document.info.version), value: JSON.stringify(change(structuredClone(document.value))), intent, ...more }))),
    )
  const withLink = (label: string) => (m: typeof startingSettings.menus) => ({ ...m, menuLinks: [...m.menuLinks, { label, href: '/help/size-guide' }] })

  it('leaves the shop as it is until it is published, keeps an unfinished link out of its preview, and has its own preview words', async () => {
    const before = (await getSettings()).menus
    expect(await save('draft', (m) => ({ ...withLink('Find your size')(m), footer: { ...m.footer, columns: [...m.footer.columns.slice(0, 3), { title: 'New', links: [{ label: '', href: '' }] }] } }))).toMatchObject({ ok: true })
    expect((await getSettings()).menus).toEqual(before)
    const document = await readDocument('settings.menus')
    expect(document.info.hasDraft).toBe(true)
    const preview = await menusOnShop(drawableMenus(document.value))
    expect(preview.menuLinks.at(-1)?.label).toBe('Find your size')
    expect(preview.footer.columns.map((c) => c.title)).not.toContain('New')
    expect(await save('publish', (m) => m)).toMatchObject({ ok: false })
    expect(await save('publish', (m) => ({ ...m, footer: before.footer }))).toMatchObject({ ok: true })
    expect((await getSettings()).menus.menuLinks.at(-1)?.label).toBe('Find your size')
  })

  it('goes on the shop at its time', async () => {
    expect(await save('schedule', withLink('Sizes'), { publishAt: istDateTimeValue(new Date(Date.now() + 3_600_000).toISOString()) })).toMatchObject({ ok: true })
    expect((await getSettings()).menus.menuLinks.map((l) => l.label)).not.toContain('Sizes')
    await db.update(siteDocuments).set({ scheduledAt: new Date(Date.now() - 60_000) }).where(eq(siteDocuments.key, 'settings.menus'))
    expect((await getSettings()).menus.menuLinks.map((l) => l.label)).toContain('Sizes')
  })

  it('is kept, and not published, when a page is added to the footer from its own screen', async () => {
    await save('draft', withLink('Not yet'))
    const [page] = await db.select().from(contentPages).where(eq(contentPages.href, '/legal/cookies'))
    const [someone] = await db.select().from(staff).limit(1)
    const actor = { id: someone!.id, name: 'Priya Nair', role: 'manager' as const }
    // Out of the footer first, on the shop and in the draft, then back.
    const without = (m: typeof startingSettings.menus) => ({ ...m, footer: { ...m.footer, columns: m.footer.columns.map((c) => ({ ...c, links: c.links.filter((l) => l.href !== '/legal/cookies') })) } })
    expect(await changeMenus(actor, without)).toMatchObject({ ok: true, changed: true })
    expect(await linkPageInMenus(actor, page!.id, 'footer')).toMatchObject({ ok: true })
    const { value, published, info } = await readDocument('settings.menus')
    for (const menus of [value, published]) expect(menus.footer.columns.some((c) => c.links.some((l) => l.href === '/legal/cookies'))).toBe(true)
    expect(info.hasDraft).toBe(true)
    expect(published.menuLinks.map((l) => l.label)).not.toContain('Not yet')
    expect(value.menuLinks.map((l) => l.label)).toContain('Not yet')
  })
})

describe('restoring earlier settings', () => {
  it('lists first what will change, in the words of the screen', async () => {
    await saveSettings('owner', 'policies', { standardFee: '99' })
    const [now, first] = await documentHistory('settings.policies')
    expect(await asBrowser(office.owner!, () => versionChangesAction('settings.policies', first!.id))).toEqual({ ok: true, changes: [{ what: 'Standard delivery fee', from: '₹99', to: '₹79' }] })
    expect(await asBrowser(office.owner!, () => versionChangesAction('settings.policies', now!.id))).toEqual({ ok: true, changes: [] })
    // Another document's version, and pages, which have View, have no such list.
    expect(await asBrowser(office.owner!, () => versionChangesAction('settings.delivery', first!.id))).toMatchObject({ ok: false })
    expect(await asBrowser(office.owner!, () => versionChangesAction('home.men', first!.id))).toMatchObject({ ok: false })
  })
})

describe('the checks before saving', () => {
  it('puts each problem under the field that shows it, and saves nothing', async () => {
    const policies = await saveSettings('owner', 'policies', {
      returnDays: 'thirty',
      expressFee: '7.5.0',
      'promises.refundWindow': 'soon',
    })
    expect(policies.ok).toBe(false)
    if (policies.ok) return
    expect(policies.fieldErrors).toMatchObject({
      returnDays: 'Enter the days to return as a number.',
      expressFee: 'Enter the express delivery fee in rupees.',
      'promises.refundWindow': expect.stringMatching(/working days/),
    })

    const contact = await saveSettings('owner', 'contact', { gstin: '99ABCDE1234F1Z5', 'clientServices.phone': '12345' })
    expect(contact.ok).toBe(false)
    if (!contact.ok) {
      expect(contact.fieldErrors!.gstin).toMatch(/state’s GST code/)
      expect(contact.fieldErrors!['clientServices.phone']).toMatch(/\+91/)
    }

    const delivery = await saveSettings('owner', 'delivery', { expressPrefixes: '400, 400', remotePrefixes: '560', 'standardDays.metro': '' })
    expect(delivery.ok).toBe(false)
    if (!delivery.ok) {
      // A problem with one prefix comes back under the list's own field.
      expect(delivery.fieldErrors!.expressPrefixes).toBe('Each entry must be different.')
      expect(delivery.fieldErrors!['standardDays.metro']).toMatch(/days to the express cities/)
    }
    const overlap = await saveSettings('owner', 'delivery', { remotePrefixes: '18, 560' })
    expect(overlap.ok).toBe(false)
    if (!overlap.ok) expect(overlap.fieldErrors!.remotePrefixes).toBe('560 cannot be both express and remote.')

    const store = await saveSettings('owner', 'store', { description: 'Too short.' })
    expect(store.ok).toBe(false)
    if (!store.ok) expect(store.fieldErrors!.description).toMatch(/at least 50 characters/)

    // Nothing was saved.
    for (const group of ['store', 'contact', 'policies', 'delivery', 'status'] as const) expect((await readDocument(`settings.${group}`)).info.version).toBe(1)
    expect(cache.tags).toEqual([])
  })

  it('refuses a link written as on a page beside each field that holds one, since the words of these screens show none', async () => {
    const link = '[contact us](/help/contact)'
    const refused = (fields: string[]) => ({
      ok: false,
      message: `Please check the ${fields.length === 1 ? 'highlighted field' : `${fields.length} highlighted fields`}. Your changes have not been saved.`,
      fieldErrors: Object.fromEntries(fields.map((name) => [name, NO_LINKS])),
    })
    expect(await saveSettings('owner', 'contact', { 'clientServices.hours': `Monday to Saturday, ${link}` })).toEqual(refused(['clientServices.hours']))
    expect(await saveSettings('owner', 'policies', { packing: `Paper only, ${link}.`, 'promises.pickupHours': `10 am, ${link}` })).toEqual(refused(['promises.pickupHours', 'packing']))
    const holidays = JSON.stringify([{ name: `Holi, ${link}`, from: '2027-03-22', to: '' }])
    expect(await saveSettings('owner', 'delivery', { notServedMessage: `We do not deliver there. Please ${link}.`, holidays })).toEqual(refused(['notServedMessage', 'holidays.0.name']))
    expect(await saveSettings('owner', 'status', { mode: 'closed', message: `We are taking stock. Please ${link}.` })).toEqual(refused(['message']))
    // One the shop does not read stops nothing: the message, while the shop is open.
    expect(await saveSettings('owner', 'status', { mode: 'open', message: `We are taking stock. Please ${link}.` })).toMatchObject({ ok: true, changed: { message: STANDARD_MESSAGES.paused } })

    const charts = await readDocument('size-charts')
    const kurta = { key: 'chart:kurta1', name: 'Kurta sizes', drawing: null, note: `Not sure? Please ${link}.`, columns: [{ label: 'Chest', unit: 'cm' }], sizes: [{ size: 'M', values: [104] }] }
    const value = JSON.stringify({ ...charts.value, added: [kurta] })
    expect(await asBrowser(office.owner!, () => saveDocumentAction(null, formOf({ key: 'size-charts', version: String(charts.info.version), value, intent: 'publish' })))).toEqual(refused(['added.0.note']))
    for (const key of ['settings.contact', 'settings.policies', 'settings.delivery', 'size-charts'] as const) expect((await readDocument(key)).info.version, key).toBe(1)
  })

  it('reads rupees as typed, with commas and the rupee sign, and stores paise', async () => {
    const saved = await saveSettings('owner', 'policies', { codMaxOrder: '₹ 75,000', expressFee: '900' })
    expect(saved.ok).toBe(true)
    const { policies } = await getSettings()
    expect(policies.codMaxOrder).toBe(75_000_00)
    expect(policies.expressFee).toBe(900_00)
  })

  it('refuses policies that contradict each other in what customers read, with the reason beside the field, while a shop that has one keeps working', async () => {
    // Both are counted from the day the item is received: checked within 4 working days, refunded within 3.
    const checkTime = 'Refunds to UPI are promised within 3 working days of receiving the item, and this includes checking it. Enter 3 or fewer, or increase the refund time.'
    expect(await saveSettings('owner', 'policies', { 'promises.returnCheckDays': '4' })).toMatchObject({ ok: false, message: `${checkTime} Your changes have not been saved.`, fieldErrors: { 'promises.returnCheckDays': checkTime } })
    // The same when the refund time is made shorter than the check.
    expect(await saveSettings('owner', 'policies', { 'promises.fastRefundWindow': '1 working day' })).toMatchObject({ ok: false, fieldErrors: { 'promises.returnCheckDays': expect.stringMatching(/within 1 working day of receiving the item, .* Enter 1, or increase the refund time\.$/) } })
    // Cash on delivery offered only on orders smaller than the shop takes.
    expect(await saveSettings('owner', 'policies', { minOrder: '3,500' })).toMatchObject({ ok: false, fieldErrors: { minOrder: 'Cash on delivery is offered on orders up to ₹3,000, less than this minimum. Enter ₹3,000 or less, increase its maximum, or turn it off.' } })
    expect((await readDocument('settings.policies')).info.version).toBe(1)

    // As long as the refund takes is accepted.
    expect((await saveSettings('owner', 'policies', { 'promises.returnCheckDays': '3' })).ok).toBe(true)

    // Stored before it was refused: the shop reads every value as it is, and saving asks for the change.
    const { value } = await readDocument('settings.policies')
    const older = { ...value, returnDays: 21, promises: { ...value.promises, returnCheckDays: 10 } }
    await db.update(siteDocuments).set({ published: older }).where(eq(siteDocuments.key, 'settings.policies'))
    expect((await getSettings()).policies).toMatchObject({ returnDays: 21, promises: { returnCheckDays: 10 } })
    expect(await saveSettings('owner', 'policies', { returnDays: '30' })).toMatchObject({ ok: false, fieldErrors: { 'promises.returnCheckDays': checkTime } })
    expect((await saveSettings('owner', 'policies', { returnDays: '30', 'promises.returnCheckDays': '2' })).ok).toBe(true)

    // Nor does an earlier version bring it back.
    const [revision] = await db
      .insert(contentRevisions)
      .values({ kind: 'document', ref: 'settings.policies', version: 1, snapshot: older, state: 'published', note: null })
      .returning({ id: contentRevisions.id })
    const latest = await readDocument('settings.policies')
    const restored = await asBrowser(office.owner!, () => restoreDocumentAction(null, formOf({ key: 'settings.policies', version: String(latest.info.version), revision: String(revision!.id) })))
    expect(restored).toMatchObject({ ok: false, message: `This version cannot be restored. ${checkTime} The shop has not changed.` })
    expect((await getSettings()).policies.returnDays).toBe(30)
  })

  it('puts a refund time in working days right, one stored before too, and refuses one of no days or that runs backwards', async () => {
    const times = async () => (await getSettings()).policies.promises
    expect((await saveSettings('owner', 'policies', { 'promises.returnCheckDays': '1', 'promises.fastRefundWindow': '1 working days', 'promises.refundWindow': '5 to 7 working day' })).ok).toBe(true)
    const { value } = await readDocument('settings.policies')
    expect(value.promises).toMatchObject({ fastRefundWindow: '1 working day', refundWindow: '5 to 7 working days' })
    const refunds = JSON.stringify((await getPage('/help/returns'))!.blocks)
    expect(refunds).toContain('Within 1 working day to a UPI ID')
    expect(refunds).not.toContain('1 working days')

    // Saved as it was typed, before it was put right: read right, and right again in the office.
    await db.update(siteDocuments).set({ published: { ...value, promises: { ...value.promises, fastRefundWindow: '1 working days' } } }).where(eq(siteDocuments.key, 'settings.policies'))
    expect(await times()).toMatchObject({ fastRefundWindow: '1 working day' })
    expect((await fieldsOf('policies')).fields).toMatchObject({ 'promises.fastRefundWindow': '1 working day' })

    const noDays = 'Enter at least 1 working day for the refund time to UPI.'
    expect(await saveSettings('owner', 'policies', { 'promises.fastRefundWindow': '0 working days' })).toMatchObject({ ok: false, message: `${noDays} Your changes have not been saved.`, fieldErrors: { 'promises.fastRefundWindow': noDays } })
    const backwards = 'Enter the refund time to cards and banks from the shorter time to the longer, for example 5 to 7 working days.'
    expect(await saveSettings('owner', 'policies', { 'promises.refundWindow': '10 to 7 working days' })).toMatchObject({ ok: false, fieldErrors: { 'promises.refundWindow': backwards } })
    // Stored before it was refused: the shop keeps every other value of the document.
    const older = { ...value, returnDays: 21, promises: { ...value.promises, refundWindow: '10 to 7 working days' } }
    await db.update(siteDocuments).set({ published: older }).where(eq(siteDocuments.key, 'settings.policies'))
    expect((await getSettings()).policies).toMatchObject({ returnDays: 21, promises: { refundWindow: '10 to 7 working days' } })
  })

  it('checks every link in the menus and refuses an unknown fact', async () => {
    const dead = await saveMenus('owner', (m) => ({ ...m, nav: { ...m.nav, men: [{ label: 'Kids', href: '/kids-and-babies' }, ...m.nav.men.slice(1)] } }))
    expect(dead.ok).toBe(false)
    if (!dead.ok) expect(Object.keys(dead.fieldErrors ?? {})).toContain('nav.men.0.href')
    const fact = await saveMenus('owner', (m) => ({ ...m, footer: { ...m.footer, regionLine: 'Delivering across India in {{standardDay}} days.' } }))
    expect(fact.ok).toBe(false)
    if (!fact.ok) expect(fact.fieldErrors!['footer.regionLine']).toMatch(/standardDay/)
  })

  it('refuses a fact inside a link’s address that a later change could turn into another site', async () => {
    // The review's case: with the season "about", "/{{season}}" read /about, a page, and was saved;
    // the season changed to "/evil.example" then made the footer link "//evil.example".
    expect((await saveSettings('owner', 'store', { season: 'about' })).ok).toBe(true)
    const footerLink = (href: string) => (m: typeof startingSettings.menus) => {
      const [first, ...rest] = m.footer.columns
      return { ...m, footer: { ...m.footer, columns: [{ ...first!, links: [{ ...first!.links[0]!, href }, ...first!.links.slice(1)] }, ...rest] } }
    }
    const moved = await saveMenus('manager', footerLink('/{{season}}'))
    expect(moved.ok).toBe(false)
    if (!moved.ok) expect(moved.fieldErrors!['footer.columns.0.links.0.href']).toMatch(/“Season” cannot be part of an address/)
    // The facts that are addresses of their own, and an email address after mailto:, still may.
    expect((await saveMenus('manager', footerLink('mailto:{{email}}'))).ok).toBe(true)
    expect((await saveMenus('manager', footerLink('{{whatsappHref}}'))).ok).toBe(true)
    expect((await saveSettings('owner', 'store', { season: startingSettings.store.season })).ok).toBe(true)
  })
})

describe('two people, versions and the history', () => {
  it('refuses a save over a newer version, saying who saved it', async () => {
    const { version } = await fieldsOf('policies')
    expect((await saveSettings('owner', 'policies', { returnDays: '40' }, version)).ok).toBe(true)
    const late = await saveSettings('owner', 'policies', { returnDays: '20' }, version)
    expect(late).toMatchObject({ ok: false, conflict: true })
    if (!late.ok) expect(late.message).toMatch(/^You saved this at .+\. Open the latest version to see your changes\.$/)
    // A colleague's page, opened before it as well: who it was.
    const colleague = await saveSettings('manager', 'policies', { returnDays: '20' }, version)
    expect(colleague).toMatchObject({ ok: false, conflict: true, message: expect.stringMatching(/^Priya Nair saved this at .+\. Open the latest version to see their changes\.$/) })
    expect((await getSettings()).policies.returnDays).toBe(40)
  })

  it('opens the shop whatever was typed in the message that nobody reads while it is open', async () => {
    expect(await saveSettings('manager', 'status', { mode: 'closed', message: 'Back soon' })).toMatchObject({ ok: false, fieldErrors: { message: 'Enter the message.' } })
    for (const message of ['Back soon', 'We are moving to a new studio.\n\nWe will be back in a week.', 'We are open {{hoours}}.', '']) {
      expect(await saveSettings('manager', 'status', { mode: 'closed' })).toMatchObject({ ok: true })
      expect(await saveSettings('manager', 'status', { mode: 'open', message, heading: '' }), message).toMatchObject({ ok: true, changed: { message: STANDARD_MESSAGES.paused, heading: STANDARD_HEADING } })
      expect((await readDocument('settings.status')).value).toMatchObject({ mode: 'open', message: STANDARD_MESSAGES.paused, heading: STANDARD_HEADING })
    }
    // The heading has no field while the shop takes no orders: it never keeps the status from being saved, and the message does.
    const heading = 'We are closed for a few days while we move to a larger studio in the same street'
    expect(await saveSettings('manager', 'status', { mode: 'closed', heading })).toMatchObject({ ok: false, fieldErrors: { heading: expect.any(String) } })
    const paused = await saveSettings('manager', 'status', { mode: 'paused', heading, message: 'We are counting our stock until Friday.' })
    expect(paused).toMatchObject({ ok: true, changed: { heading: STANDARD_HEADING } })
    expect((await readDocument('settings.status')).value).toMatchObject({ mode: 'paused', heading: STANDARD_HEADING, message: 'We are counting our stock until Friday.' })
    expect(await saveSettings('manager', 'status', { mode: 'paused', heading, message: 'Back soon' })).toMatchObject({ ok: false, fieldErrors: { message: expect.any(String) } })
    // Words that can be kept stay, for the next time.
    expect(await saveSettings('manager', 'status', { mode: 'open', message: 'We are closed for our annual stocktaking.' })).not.toHaveProperty('changed')
    expect((await readDocument('settings.status')).value.message).toBe('We are closed for our annual stocktaking.')
  })

  it('does not restore a status whose dates have passed, and says so once', async () => {
    const { value } = await readDocument('settings.status')
    const { version } = (await readDocument('settings.status')).info
    const past = { ...value, mode: 'closed', startsAt: '2026-01-05T04:30:00.000Z', opensAt: '2026-01-07T04:30:00.000Z' }
    const [kept] = await db.insert(contentRevisions).values({ kind: 'document', ref: 'settings.status', version: version + 1, snapshot: past, state: 'published' }).returning({ id: contentRevisions.id })
    expect(await asBrowser(office.owner!, () => restoreDocumentAction(null, formOf({ key: 'settings.status', version: String(version), revision: String(kept!.id) })))).toEqual({
      ok: false,
      message: 'This version cannot be restored because its dates have already passed. Please choose another version, or enter new dates and save your changes. The shop has not changed.',
    })
  })

  it('does not restore a version whose words hold a link they cannot show, and names no field of the screen for it', async () => {
    const kept = async (key: 'settings.status' | 'settings.contact', snapshot: object) => {
      const { version } = (await readDocument(key)).info
      const [row] = await db.insert(contentRevisions).values({ kind: 'document', ref: key, version: version + 1, snapshot, state: 'published' }).returning({ id: contentRevisions.id })
      return asBrowser(office.owner!, () => restoreDocumentAction(null, formOf({ key, version: String(version), revision: String(row!.id) })))
    }
    const outdated =
      'This version cannot be restored because part of it is out of date, for example a link to a page that has been removed. Please choose another version, or edit the current one.'
    const { value: status } = await readDocument('settings.status')
    expect(await kept('settings.status', { ...status, mode: 'closed', message: 'We are closed for stocktaking. Please [contact us](/help/contact).' })).toEqual({ ok: false, message: outdated, fieldErrors: { message: NO_LINKS } })
    const { value: contact } = await readDocument('settings.contact')
    expect(await kept('settings.contact', { ...contact, clientServices: { ...contact.clientServices, hours: 'See [our hours](/help/contact)' } })).toEqual({ ok: false, message: outdated, fieldErrors: { 'clientServices.hours': NO_LINKS } })
    // The shop goes on with what it has.
    expect([(await readDocument('settings.status')).info.version, (await readDocument('settings.contact')).info.version]).toEqual([1, 1])
  })

  it('refuses a PIN code that is both express and remote however it is written, and a tracking address of one parcel', async () => {
    const { value } = await readDocument('settings.delivery')
    const remotePrefixes = value.remotePrefixes.join(', ')
    const express = value.expressPrefixes[0]!
    const inside = `${express}001`.slice(0, 6)
    expect(await saveSettings('owner', 'delivery', { remotePrefixes: `${remotePrefixes}, ${inside}` })).toMatchObject({ ok: false, fieldErrors: { remotePrefixes: `${inside} cannot be both express and remote.` } })
    expect(await saveSettings('owner', 'delivery', { remotePrefixes: `${remotePrefixes}, ${express.slice(0, 2)}` })).toMatchObject({ ok: false, fieldErrors: { remotePrefixes: expect.stringMatching(new RegExp(`^${express}.* cannot be both express and remote\\.$`)) } })
    const couriers = (trackingUrl: string) => ({ couriers: JSON.stringify(value.couriers.map((courier, i) => (i === 1 ? { ...courier, trackingUrl } : courier))) })
    for (const url of ['https://www.example.in/track/1234567890', 'https://www.example.in/track/{NUMBER}']) {
      expect(await saveSettings('owner', 'delivery', couriers(url)), url).toMatchObject({
        ok: false,
        fieldErrors: { 'couriers.1.trackingUrl': 'Replace the tracking number in this address with {number}, so that each customer sees their own parcel.' },
      })
    }
    expect(await saveSettings('owner', 'delivery', couriers('https://www.example.in/track/{number}'))).toMatchObject({ ok: true })
  })

  it('refuses a holiday whose year was not typed in full, beside the day it is in', async () => {
    const holidays = (days: { from: string; to: string }) => ({ holidays: JSON.stringify([{ name: 'Republic Day', ...days }]) })
    const full = 'Enter the year in full, for example 2027.'
    expect(await saveSettings('owner', 'delivery', holidays({ from: '0027-01-26', to: '' }))).toMatchObject({ ok: false, fieldErrors: { 'holidays.0.from': full } })
    const both = await saveSettings('owner', 'delivery', holidays({ from: '0027-01-26', to: '0027-01-27' }))
    expect(both).toMatchObject({ ok: false, fieldErrors: { 'holidays.0.from': full, 'holidays.0.to': full } })
    expect(await saveSettings('owner', 'delivery', holidays({ from: '2027-01-26', to: '' }))).toMatchObject({ ok: true })
  })

  it('restores an earlier version as a new one, on the shop at once', async () => {
    expect((await saveSettings('owner', 'contact', { 'clientServices.phone': '+91 22 4000 1234' })).ok).toBe(true)
    expect((await getSettings()).contact.clientServices.phone).toBe('+91 22 4000 1234')
    const history = await documentHistory('settings.contact')
    const first = history.find((r) => r.version === 1)!
    const current = await readDocument('settings.contact')
    // Managers may not restore the owner's settings.
    const refused = await asBrowser(office.manager!, () => restoreDocumentAction(null, formOf({ key: 'settings.contact', version: String(current.info.version), revision: String(first.id) })))
    expect(refused).toMatchObject({ ok: false })
    const restored = await asBrowser(office.owner!, () => restoreDocumentAction(null, formOf({ key: 'settings.contact', version: String(current.info.version), revision: String(first.id) })))
    expect(restored).toMatchObject({ ok: true, version: current.info.version + 1 })
    expect((await getSettings()).contact.clientServices.phone).toBe(startingSettings.contact.clientServices.phone)
  })

  it('reads, saves and restores a Policies document stored before EMI, gift notes, gift cards, alterations, fittings and careers were taken out, keeping its other values', async () => {
    // As the office stored it then (STITCHFORD.md §5, §8): the EMI terms, the gift note's length, the
    // gift cards' values, the alteration window and time, a fitting's length and the careers address
    // beside an owner's own return window.
    const current = await readDocument('settings.policies')
    const older = {
      ...current.value,
      returnDays: 21,
      alterationDays: 30,
      giftCardFrom: 5_000_00,
      emiMinOrder: 15_000_00,
      emiNoCostMonths: [3, 6],
      emiInterestMonths: [9, 12],
      emiAnnualInterestRate: 0.15,
      promises: {
        ...current.value.promises,
        noCostEmiBanks: 'HDFC Bank, ICICI Bank, Axis Bank and SBI',
        giftNoteCharacters: 200,
        giftCardValidityMonths: 12,
        alterationTurnaround: 'seven working days',
        fittingLength: 'about half an hour',
        careersEmail: 'careers@stitchford.com',
      },
    }
    const removedKeys = (value: object) => Object.keys(value).filter((key) => /emi|gift|alteration|fitting|careers/i.test(key))
    expect(removedKeys(older)).toHaveLength(6)
    expect(removedKeys(older.promises)).toHaveLength(6)
    await db.update(siteDocuments).set({ published: older }).where(eq(siteDocuments.key, 'settings.policies'))
    // The shop reads it as stored (not the starting content in its place), without the values taken out.
    const { policies } = await getSettings()
    expect(policies.returnDays).toBe(21)
    expect(removedKeys(policies)).toEqual([])
    expect(removedKeys(policies.promises)).toEqual([])

    // Saved again from the screen, it keeps the window and stores none of them.
    expect((await saveSettings('owner', 'policies', { 'promises.pickupHours': 'between 9 am and 7 pm' })).ok).toBe(true)
    const stored = async () => (await db.select({ published: siteDocuments.published }).from(siteDocuments).where(eq(siteDocuments.key, 'settings.policies')))[0]!.published as typeof older
    expect(await stored()).toMatchObject({ returnDays: 21, promises: { pickupHours: 'between 9 am and 7 pm' } })
    expect(removedKeys(await stored())).toEqual([])
    expect(removedKeys((await stored()).promises)).toEqual([])

    // A version saved back then restores the same way.
    const [revision] = await db
      .insert(contentRevisions)
      .values({ kind: 'document', ref: 'settings.policies', version: 1, snapshot: { ...older, returnDays: 18 }, state: 'published', note: 'Saved before EMI, gift notes, gift cards and alterations were taken out' })
      .returning({ id: contentRevisions.id })
    const latest = await readDocument('settings.policies')
    const restored = await asBrowser(office.owner!, () => restoreDocumentAction(null, formOf({ key: 'settings.policies', version: String(latest.info.version), revision: String(revision!.id) })))
    expect(restored).toMatchObject({ ok: true })
    expect((await getSettings()).policies.returnDays).toBe(18)
    expect(removedKeys(await stored())).toEqual([])
  })

  it('reads and saves a contact document stored with the atelier, saving it again without it (STITCHFORD.md §8)', async () => {
    const current = await readDocument('settings.contact')
    const older = {
      ...current.value,
      atelier: { name: 'Stitchford Atelier', address: '14 Rampart Row, Kala Ghoda, Mumbai 400001', shortAddress: '14 Rampart Row, Kala Ghoda, Mumbai', area: 'Kala Ghoda, Mumbai', city: 'Mumbai' },
    }
    await db.update(siteDocuments).set({ published: older }).where(eq(siteDocuments.key, 'settings.contact'))
    const stored = async () => (await db.select({ published: siteDocuments.published }).from(siteDocuments).where(eq(siteDocuments.key, 'settings.contact')))[0]!.published as Record<string, unknown>
    try {
      // The shop reads it as stored, the rest of it unchanged, with no atelier.
      const { contact } = await getSettings()
      expect(contact).not.toHaveProperty('atelier')
      expect(contact.clientServices).toEqual(current.value.clientServices)
      expect((await saveSettings('owner', 'contact', { 'clientServices.hours': 'Monday to Saturday, 9 am to 7 pm IST' })).ok).toBe(true)
      expect(await stored()).not.toHaveProperty('atelier')
      expect((await stored()).clientServices).toMatchObject({ hours: 'Monday to Saturday, 9 am to 7 pm IST' })
    } finally {
      await db.update(siteDocuments).set({ published: current.value }).where(eq(siteDocuments.key, 'settings.contact'))
    }
  })

  it('keeps an audit entry with what changed, and expires the settings for the shop', async () => {
    expect((await saveSettings('owner', 'policies', { returnDays: '35', 'promises.pickupHours': 'between 9 am and 7 pm' })).ok).toBe(true)
    const [entry] = await db.select().from(staffActions).where(eq(staffActions.entityId, 'settings.policies')).orderBy(desc(staffActions.id)).limit(1)
    expect(entry).toMatchObject({ action: 'document.saved', entity: 'document' })
    expect((entry!.detail as { changed: string[] }).changed).toEqual(expect.arrayContaining(['returnDays', 'promises.pickupHours']))
    expect(cache.tags).toEqual(expect.arrayContaining([['site:doc:settings.policies', { expire: 0 }], ['site:settings', { expire: 0 }]]))
  })
})

describe('Pages that use this value', () => {
  it('lists the stored pages whose words state a value, through its facts', async () => {
    const stated = await whereSettingsStated('policies', ['returnDays', 'expressFee', 'codMaxOrder', 'promises.faultMonths'])
    // The number itself, and the phrases that say it.
    expect(stated.returnDays!.facts.map((f) => f.name)).toEqual(expect.arrayContaining(['returnDays', 'returnsPromise', 'returnsAndExchanges']))
    expect(stated.returnDays!.places.map((p) => p.label)).toEqual(expect.arrayContaining([expect.stringMatching(/Returns/)]))
    for (const place of stated.returnDays!.places) expect(place.officeHref).toMatch(/^\/admin\//)
    expect(stated.codMaxOrder!.facts.map((f) => f.name)).toEqual(['paymentMethods', 'codMax', 'cashOnDelivery', 'cashOnDeliveryListed'])
    expect(stated['promises.faultMonths']!.places.length).toBeGreaterThan(0)
    // Returns sent by courier go to the registered office, now that there is no atelier (STITCHFORD.md §8).
    const contact = await whereSettingsStated('contact', ['registeredOffice'])
    expect(contact.registeredOffice!.places.map((p) => p.label)).toEqual(expect.arrayContaining([expect.stringMatching(/Returns/)]))
    // The delivery days follow into the phrase that states them all.
    const delivery = await whereSettingsStated('delivery', ['standardDays.metro'])
    expect(delivery['standardDays.metro']!.facts.map((f) => f.name)).toEqual(['standardDaysMetro', 'standardTimes'])
    // Every fact the starting content uses is somewhere.
    expect((await factUsage()).get('phoneLink')?.length).toBeGreaterThan(0)
  })

  it('refuses words with express facts while express is off, and lists the pages that state them under the switch', async () => {
    const [delivery] = await db.select().from(contentPages).where(eq(contentPages.href, '/help/delivery'))
    if (!delivery) throw new Error('no delivery page')
    const document = delivery.published as { blocks: Block[] }
    const express = { ...document, blocks: [...document.blocks, { type: 'p', text: 'Express delivery costs {{expressFee}} when you order by {{expressCutoff}}.' }] }
    const save = (version: number) => asBrowser(office.manager!, () => savePageAction(null, formOf({ id: String(delivery.id), version: String(version), value: JSON.stringify(express), intent: 'publish' })))
    const refused = await save(delivery.version)
    expect(refused).toMatchObject({ ok: false })
    if (refused.ok) return
    expect(refused.fieldErrors?.[`blocks.${document.blocks.length}.text`]).toBe(
      '“expressFee” and “expressCutoff” are about express delivery, which is turned off in Settings, Policies. Please remove them.',
    )
    // Once express is on, the same words are saved, and the switch lists their page.
    expect((await saveSettings('owner', 'policies', { expressOn: 'on' })).ok).toBe(true)
    expect(await save(delivery.version)).toMatchObject({ ok: true })
    const stated = await whereSettingsStated('policies', ['expressOn'])
    expect(stated.expressOn!.facts.map((f) => f.name)).toEqual(expect.arrayContaining(['expressFee', 'expressCutoff']))
    expect(stated.expressOn!.places.map((p) => p.officeHref)).toContain(`/admin/site/pages/${delivery.id}`)
  })
})

describe('what checkout showed is what is charged', () => {
  /** What the checkout page showed for this bag and delivery: its lines and total, as the form posts them. */
  /** What checkout shows for the bag: its lines, and the total for the delivery method and way to pay (cash on delivery adds its fee). */
  async function shown(deliveryMethod: 'standard' | 'express' = 'standard', payment: 'online' | 'cod' = 'online') {
    const [cart, rules] = await Promise.all([getCart(), getShopRules()])
    const priced = await getDeliveryTotals(cart, rules)
    const byMethod = deliveryMethod === 'express' ? priced.express! : priced.standard
    return { lines: cart.lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })), total: byMethod[payment].total }
  }
  async function stockOf(variantId: number) {
    const [row] = await db.select({ stock: variants.stock }).from(variants).where(eq(variants.id, variantId))
    return row!.stock
  }
  const orderCount = async () => (await db.select({ id: orders.id }).from(orders)).length

  it('refuses an express fee changed while checkout was open, reserving nothing, and places it at the total shown again', async () => {
    // Express is offered once it is switched on (it starts off: STITCHFORD.md §5).
    expect((await saveSettings('owner', 'policies', { expressOn: 'on' })).ok).toBe(true)
    await bagWith('the-linen-shirt', 'L')
    const id = await variantOf('the-linen-shirt', 'L')
    const before = await shown('express', 'cod')
    expect((await saveSettings('owner', 'policies', { expressFee: '1,500' })).ok).toBe(true)
    const [stock, count] = [await stockOf(id), await orderCount()]
    const refused = await placeOrder(checkout({ method: 'cod' }, { deliveryMethod: 'express', expected: before }))
    const now = before.total - 149_00 + 1_500_00
    expect(refused).toEqual({ ok: false, message: `Your total is now ${formatINR(now)}. You have not been charged. Please review your order and place it again.`, changed: { total: now } })
    expect(await stockOf(id)).toBe(stock)
    expect(await orderCount()).toBe(count)

    // Pressed again with what the page now shows: placed at that total, the cash on delivery fee in it.
    const placed = await placeOrder(checkout({ method: 'cod' }, { deliveryMethod: 'express', expected: await shown('express', 'cod') }))
    expect(placed.ok).toBe(true)
    if (!placed.ok) return
    const [order] = await db.select().from(orders).where(eq(orders.number, placed.orderNumber))
    expect(order!.total).toBe(now)
    expect(order!).toMatchObject({ deliveryFee: 1_500_00, codFee: 49_00, total: 1_199_00 + 1_500_00 + 49_00 })
  })

  it('refuses a price changed in the office while checkout was open', async () => {
    await bagWith('the-oxford-shirt', 'L')
    const id = await variantOf('the-oxford-shirt', 'L')
    const before = await shown()
    const [product] = await db.select({ id: products.id, price: products.price }).from(products).where(eq(products.slug, 'the-oxford-shirt'))
    await db.update(products).set({ price: product!.price + 1_000_00 }).where(eq(products.id, product!.id))
    try {
      const stock = await stockOf(id)
      const refused = await placeOrder(checkout({ method: 'card' }, { expected: before }))
      expect(refused).toMatchObject({ ok: false, changed: { total: before.total + 1_000_00 } })
      expect(await stockOf(id)).toBe(stock)
    } finally {
      await db.update(products).set({ price: product!.price }).where(eq(products.id, product!.id))
    }
  })

  it('refuses a bag changed in another tab, even at the same total', async () => {
    await bagWith('the-oxford-shirt', 'L')
    const before = await shown()
    const line = (await getCart()).lines[0]!
    expect((await setLineQuantity(line.id, 2)).ok).toBe(true)
    const refused = await placeOrder(checkout({ method: 'card' }, { expected: before }))
    expect(refused).toMatchObject({ ok: false, message: 'Your bag has changed. Please review it and place your order again.', changed: { lines: true } })
    // The same total with another size: still the bag the page did not show.
    await bagWith('the-oxford-shirt', 'L')
    const eight = await shown()
    jar.clear()
    await addToBag(await variantOf('the-oxford-shirt', 'S'))
    expect(await placeOrder(checkout({ method: 'card' }, { expected: eight }))).toMatchObject({ ok: false, changed: { lines: true } })
  })

  it('refuses cash on delivery once the limit is lowered while checkout was open', async () => {
    await bagWith('the-linen-shirt', 'L')
    const before = await shown('standard', 'cod')
    expect((await saveSettings('owner', 'policies', { codMaxOrder: '1,000' })).ok).toBe(true)
    const count = await orderCount()
    expect(await placeOrder(checkout({ method: 'cod' }, { expected: before }))).toMatchObject({ ok: false, fieldErrors: { payment: 'Cash on delivery is not available on orders above ₹1,000. Please choose another payment method.' } })
    expect(await orderCount()).toBe(count)
  })
})

describe('the shop follows the settings at once', () => {
  it('offers cash on delivery up to the limit set, and order placement checks the same limit', async () => {
    // Cash up to ₹1,000: a ₹1,199 shirt is over it.
    expect((await saveSettings('owner', 'policies', { codMaxOrder: '1,000' })).ok).toBe(true)
    await bagWith('the-linen-shirt', 'S')
    expect((await getCart()).totals.codAvailable).toBe(false)
    const refused = await placeOrder(checkout({ method: 'cod' }))
    expect(refused).toMatchObject({ ok: false, message: 'Cash on delivery is not available on orders above ₹1,000. Please choose another payment method.' })

    expect((await saveSettings('owner', 'policies', { codMaxOrder: '1,500' })).ok).toBe(true)
    expect((await getShopRules()).codMaxOrder).toBe(1_500_00)
    expect((await getCart()).totals.codAvailable).toBe(true)
    const placed = await placeOrder(checkout({ method: 'cod' }))
    expect(placed.ok).toBe(true)

    // Back to ₹1,000: refused again.
    expect((await saveSettings('owner', 'policies', { codMaxOrder: '1,000' })).ok).toBe(true)
    await bagWith('the-linen-shirt', 'M')
    expect(await placeOrder(checkout({ method: 'cod' }))).toMatchObject({ ok: false, fieldErrors: { payment: 'Cash on delivery is not available on orders above ₹1,000. Please choose another payment method.' } })
  })

  it('follows the UPI limit, and takes no EMI whatever the settings say', async () => {
    // A ₹1,199 shirt: over a UPI limit of ₹1,000.
    expect((await saveSettings('owner', 'policies', { upiMaxPerTransaction: '1,000' })).ok).toBe(true)
    await bagWith('the-linen-shirt', 'S')
    const cart = await getCart()
    expect(cart.totals.upiAvailable).toBe(false)
    expect(cart.totals).not.toHaveProperty('emiFrom')
    expect(await placeOrder(checkout({ method: 'upi', flow: 'qr' }))).toMatchObject({ ok: false, fieldErrors: { payment: 'UPI is available on orders up to ₹1,000. Please choose another payment method.' } })
    // EMI terms in the form (an older screen's fields) are not settings: nothing offers EMI.
    expect((await saveSettings('owner', 'policies', { emiMinOrder: '1,000', emiNoCostMonths: '3' })).ok).toBe(true)
    expect(await getSettings().then((s) => Object.keys(s.policies).filter((key) => /emi/i.test(key)))).toEqual([])
    const before = await db.select({ id: orders.id }).from(orders)
    expect(await placeOrder(checkout({ method: 'emi', bank: 'HDFC Bank', months: 3 }))).toMatchObject({ ok: false, fieldErrors: { 'payment.method': 'Choose a payment method.' } })
    expect(await db.select({ id: orders.id }).from(orders)).toHaveLength(before.length)
    expect((await placeOrder(checkout({ method: 'card' }))).ok).toBe(true)
  })

  it('refuses express while it is switched off, and charges the express fee set once it is on', async () => {
    await bagWith('the-oxford-shirt', 'L')
    const count = (await db.select({ id: orders.id }).from(orders)).length
    expect(await placeOrder(checkout({ method: 'upi', flow: 'qr' }, { deliveryMethod: 'express' }))).toEqual({
      ok: false,
      message: 'Express delivery is currently unavailable.',
      fieldErrors: { deliveryMethod: 'Express delivery is currently unavailable. Please choose standard delivery.' },
    })
    expect(await db.select({ id: orders.id }).from(orders)).toHaveLength(count)
    // Neither the PIN check nor checkout offers it.
    expect((await checkPinAction('560001')).express).toBeUndefined()
    expect((await getDeliveryTotals(await getCart(), await getShopRules())).express).toBeNull()

    expect((await saveSettings('owner', 'policies', { expressOn: 'on', expressFee: '900' })).ok).toBe(true)
    expect((await checkPinAction('560001')).express).toMatchObject({ fee: 900_00 })
    const placed = await placeOrder(checkout({ method: 'upi', flow: 'qr' }, { deliveryMethod: 'express' }))
    expect(placed.ok).toBe(true)
    if (!placed.ok) return
    const [order] = await db.select().from(orders).where(eq(orders.number, placed.orderNumber))
    expect(order!.deliveryFee).toBe(900_00)
    // The fee's GST at the shirt's 5%, inside the total.
    expect(order!.deliveryFeeTax).toBe(900_00 - Math.round((900_00 * 100) / 105))
    expect(order!.total).toBe(999_00 + 900_00)
  })

  it('charges the standard delivery and cash on delivery fees set, free from the amount set, for new orders only', async () => {
    await bagWith('the-poplin-shirt', 'L')
    const before = await placeOrder(checkout({ method: 'cod' }))
    expect(before.ok).toBe(true)
    if (!before.ok) return
    expect((await saveSettings('owner', 'policies', { freeDeliveryFrom: '1,499', standardFee: '99', codFee: '59' })).ok).toBe(true)
    await bagWith('the-poplin-shirt', 'M')
    const cart = await getCart()
    expect(cart.totals).toMatchObject({ deliveryFee: 99_00, freeDeliveryShortfall: 650_00 })
    const after = await placeOrder(checkout({ method: 'cod' }))
    expect(after.ok).toBe(true)
    if (!after.ok) return
    const [first] = await db.select().from(orders).where(eq(orders.number, before.orderNumber))
    const [second] = await db.select().from(orders).where(eq(orders.number, after.orderNumber))
    // The Poplin Shirt, ₹849: placed under the starting rules (₹79 and ₹49), then under the new ones.
    expect(first!).toMatchObject({ deliveryFee: 79_00, codFee: 49_00, total: 977_00 })
    expect(second!).toMatchObject({ deliveryFee: 99_00, codFee: 59_00, total: 1_007_00 })
  })

  it('applies a new GSTIN to new orders only, and keeps each order’s seller and return window', async () => {
    await bagWith('the-oxford-shirt', 'L')
    const before = await placeOrder(checkout({ method: 'cod' }))
    expect(before.ok).toBe(true)
    if (!before.ok) return

    // Registered in Karnataka now: an order delivered in Bengaluru is charged CGST and SGST.
    expect((await saveSettings('owner', 'contact', { gstin: '29ABCDE1234F1Z5' })).ok).toBe(true)
    expect((await saveSettings('owner', 'policies', { returnDays: '21' })).ok).toBe(true)
    await bagWith('the-oxford-shirt', 'S')
    const after = await placeOrder(checkout({ method: 'cod' }))
    expect(after.ok).toBe(true)
    if (!after.ok) return

    const [first] = await db.select().from(orders).where(eq(orders.number, before.orderNumber))
    const [second] = await db.select().from(orders).where(eq(orders.number, after.orderNumber))
    expect(first!.seller).toMatchObject({ gstin: '27ABCDE1234F1Z5', stateCode: '27' })
    expect(first!.igst).toBeGreaterThan(0)
    expect(first!.returnDays).toBe(15)
    expect(second!.seller).toMatchObject({ gstin: '29ABCDE1234F1Z5', stateCode: '29' })
    expect(second!.igst).toBe(0)
    expect(second!.cgst + second!.sgst).toBe(second!.taxTotal)
    expect(second!.returnDays).toBe(21)
  })

  it('splits the GST of an order moved to cash on delivery by its own seller, whatever the GSTIN is by then', async () => {
    await bagWith('the-oxford-shirt', 'L')
    const placed = await placeOrder(checkout({ method: 'card' }))
    if (!placed.ok) throw new Error(placed.message)
    expect((await saveSettings('owner', 'contact', { gstin: '29ABCDE1234F1Z5' })).ok).toBe(true)
    const { codTotals } = (await getPaymentPage(placed.paymentId!))!
    expect(codTotals.split).toMatchObject({ cgst: 0, sgst: 0 })
    expect(await retryPayment(placed.orderNumber, { method: 'cod' }, codTotals.total)).toMatchObject({ ok: true })
    const [order] = await db.select().from(orders).where(eq(orders.number, placed.orderNumber))
    expect(order).toMatchObject({ status: 'confirmed', cgst: 0, sgst: 0, igst: order!.taxTotal })
  })

  it('keeps an order placed before sellers were kept to the starting seller and return window', async () => {
    await bagWith('the-oxford-shirt', 'L')
    const placed = await placeOrder(checkout({ method: 'cod' }))
    expect(placed.ok).toBe(true)
    if (!placed.ok) return
    // As an order placed before drizzle/0006_order_seller.sql: neither is recorded.
    await db.update(orders).set({ seller: null, returnDays: null }).where(eq(orders.number, placed.orderNumber))
    expect((await saveSettings('owner', 'contact', { gstin: '29ABCDE1234F1Z5', registeredOffice: '1 MG Road, Bengaluru, Karnataka 560001' })).ok).toBe(true)
    expect((await saveSettings('owner', 'policies', { returnDays: '15' })).ok).toBe(true)
    const [old] = await db.select().from(orders).where(eq(orders.number, placed.orderNumber))
    // Its invoice names the seller it was sold under (with the IGST it was charged), not the settings now.
    expect(orderSeller(old!)).toEqual(sellerSnapshot(startingSettings.contact))
    expect(isInterState(old!, orderSeller(old!))).toBe(true)
    expect(orderReturnDays(old!)).toBe(startingSettings.policies.returnDays)
  })


  it('offers express delivery where the prefixes set say, and dates standard delivery by the days set', async () => {
    expect((await saveSettings('owner', 'policies', { expressOn: 'on' })).ok).toBe(true)
    const before = await checkPinAction('380015')
    expect(before).toMatchObject({ ok: true, city: 'Ahmedabad' })
    expect(before.ok && before.express).toBeUndefined()
    await bagWith('the-oxford-shirt', 'L')
    const ahmedabad = { fullName: 'Meera Iyer', pin: '380015', line1: '4 Law Garden', line2: 'Ellisbridge', landmark: '', city: 'Ahmedabad', stateCode: '24' }
    expect(await placeOrder(checkout({ method: 'cod' }, { address: ahmedabad, deliveryMethod: 'express' }))).toMatchObject({
      ok: false,
      fieldErrors: { deliveryMethod: 'Express delivery is available in Mumbai, Delhi NCR and Bengaluru. Please choose standard delivery for this PIN code.' },
    })

    const { fields } = await fieldsOf('delivery')
    expect(
      (
        await saveSettings('owner', 'delivery', {
          expressPrefixes: `${fields.expressPrefixes}, 380`,
          expressCities: 'Mumbai, Delhi NCR, Bengaluru and Ahmedabad',
          'standardDays.rest': '9',
        })
      ).ok,
    ).toBe(true)
    // The product page's PIN check and checkout's delivery choices follow at once.
    const after = await checkPinAction('380015')
    expect(after.ok && after.express).toMatchObject({ fee: 149_00 })
    const placed = await placeOrder(checkout({ method: 'cod' }, { address: ahmedabad, deliveryMethod: 'express' }))
    expect(placed.ok).toBe(true)
    if (!placed.ok) return
    const [order] = await db.select().from(orders).where(eq(orders.number, placed.orderNumber))
    expect(order!.deliveryMethod).toBe('express')
    // Standard delivery to the rest of India takes the days set: dated later than before.
    expect((await getShopRules()).standardDays.rest).toBe(9)
    expect(before.ok && after.ok && after.standardArrives !== before.standardArrives).toBe(true)
  })

  it('writes messages with the store’s name and courier as they are now', async () => {
    expect((await saveSettings('owner', 'store', { name: 'Loom & Co' })).ok).toBe(true)
    expect((await saveSettings('owner', 'delivery', { couriers: JSON.stringify([{ name: 'Blue Dart', trackingUrl: '', on: true }]) })).ok).toBe(true)
    await bagWith('the-oxford-shirt', 'L')
    const placed = await placeOrder(checkout({ method: 'cod' }))
    expect(placed.ok).toBe(true)
    if (!placed.ok) return
    const [message] = await db
      .select()
      .from(outbox)
      .where(and(eq(outbox.template, 'order-confirmed'), like(outbox.body, `%${placed.orderNumber}%`)))
      .limit(1)
    expect(message!.body).toMatch(/^Thank you, Meera\. Your Loom & Co order SF-\d+ is confirmed and will arrive on /)
    expect(message!.body).toContain('as soon as Blue Dart collects your parcel')
  })
})
