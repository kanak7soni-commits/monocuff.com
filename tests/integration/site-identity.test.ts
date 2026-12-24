import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { NextRequest } from 'next/server'
import sharp, { type Sharp } from 'sharp'
import { and, asc, desc, eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, jar, newBrowser, type Browser } from './setup'
import { migrationNamed, statementsOf } from './migrations'
import { restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import { saveSettingsAction } from '@/app/actions/admin/site/settings'
import { subscribeAction } from '@/app/actions/subscriptions'
import { POST as uploadBrandFile } from '@/app/(admin)/admin/(office)/settings/store/upload/route'
import { homeMetadata, siteMetadata } from '@/lib/metadata'
import { BRAND_FILE_JPEG, BRAND_FILE_MAX_BYTES, BRAND_FILE_SVG, BRAND_FILE_TOO_LARGE, type BrandFileKind } from '@/lib/site/brand-files'
import { stringsIn } from '@/lib/site/checks'
import { NEWSLETTER_OFF, storeWording, type AnnouncementSettings, type MenusSettings, type StoreIcon, type StoreLogo } from '@/lib/site/settings'
import { contactToForm, fileText, storeToForm, type FlatForm } from '@/lib/site/settings-forms'
import { updateDetails } from '@/server/account'
import { signInStaff } from '@/server/admin/auth'
import type { StaffRole } from '@/server/admin/permissions'
import { changeCategoryAddress } from '@/server/admin/site/addresses'
import { readDocument } from '@/server/admin/site/documents'
import { factUsage, whereLinked } from '@/server/admin/site/usage'
import { sendCode, verifyCode } from '@/server/auth'
import { addToBag } from '@/server/cart'
import { db } from '@/server/db/client'
import { categories, contentPages, contentRevisions, journalStories, newsletterSubscribers, orders, outbox, products, rateLimitHits, siteDocuments, staff, users, variants } from '@/server/db/schema'
import { sendOrderConfirmation } from '@/server/messages'
import { setOrderWhatsappUpdates } from '@/server/order-updates'
import { placeOrder } from '@/server/orders'
import { getAnnouncement, getDocument, getPage, getSettings, listPages, listStories } from '@/server/site'
import { loadStartingContent } from '@/server/site/load'
import { fileStorage, UPLOADS_PATH } from '@/server/storage'
import { store as startingStore } from '@/theme/store'

/*
 * The shop's identity and customer care as the owner sets them (Settings, Store details and Contact
 * and legal), followed to where customers meet them: the logo, icon and picture for shared links;
 * WhatsApp with its own number or not offered at all, the CIN on orders and messages.
 */

const PASSWORD = 'stitchford-office-2026'
const EMAIL = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com' } as const
const uploads = mkdtempSync(join(tmpdir(), 'stitchford-identity-uploads-'))
const office: Partial<Record<StaffRole, Browser>> = {}
const TO_FORM = { store: storeToForm, contact: contactToForm } as const

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  process.env.UPLOAD_DIR = uploads
  await db.delete(rateLimitHits)
  for (const role of ['owner', 'manager'] as const) {
    const browser = newBrowser()
    const signed = await asBrowser(browser, () => signInStaff(EMAIL[role], PASSWORD))
    if (!signed.ok) throw new Error(`could not sign in ${role}`)
    office[role] = browser
  }
}, 180_000)

afterAll(() => {
  rmSync(uploads, { recursive: true, force: true })
})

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

/** Saves the announcement or the menus with some values changed, as their screens send them. */
async function saveSite(key: 'settings.announcement', change: (value: AnnouncementSettings) => AnnouncementSettings): Promise<Awaited<ReturnType<typeof saveDocumentAction>>>
async function saveSite(key: 'settings.menus', change: (value: MenusSettings) => MenusSettings): Promise<Awaited<ReturnType<typeof saveDocumentAction>>>
async function saveSite(key: 'settings.announcement' | 'settings.menus', change: (value: never) => unknown) {
  const document = await readDocument(key)
  return asBrowser(office.owner!, () => saveDocumentAction(null, formOf({ key, version: String(document.info.version), value: JSON.stringify(change(document.value as never)), intent: 'publish' })))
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

const CONFIRMATION = {
  email: 'meera.iyer@example.in',
  mobile: '+919900012345',
  whatsapp: true,
  name: 'Meera Iyer',
  orderNumber: 'SF-0999',
  items: [{ name: 'The Linen Shirt', colourName: 'White', sizeLabel: 'Size M', quantity: 1, unitPrice: 1_499_00 }],
  address: { fullName: 'Meera Iyer', line1: '14 Kasturba Road', line2: '', city: 'Bengaluru', stateName: 'Karnataka', pin: '560001' },
  total: 1_499_00,
  deliveryFee: 0,
  codFee: 0,
  arrives: 'Thursday 29 October',
  returns: { days: 15, fee: 0 },
}

describe('WhatsApp', () => {
  it('is not offered anywhere once the owner turns it off: no word of it on any page or in the menus, and back when it is on again', async () => {
    expect(await save('contact', { 'whatsapp.on': 'off' }, 'manager')).toMatchObject({ ok: false, message: 'Only owners can do this.' })
    const told = async () => {
      const documents = [await getSettings().then(({ menus, announcement }) => ({ menus, announcement })), await listPages(), await getDocument('home.men')]
      return documents.flatMap((document) => stringsIn(document).map((field) => field.text)).filter((text) => /whatsapp|wa\.me/i.test(text))
    }
    expect((await told()).length).toBeGreaterThan(5)
    expect(await save('contact', { 'whatsapp.on': 'off' })).toMatchObject({ ok: true })
    expect(await told()).toEqual([])
    expect(await save('contact', { 'whatsapp.on': 'on' })).toMatchObject({ ok: true })
    expect((await told()).length).toBeGreaterThan(5)
  })

  it('takes a page and a story with a title about it off the shop until it is on again', async () => {
    const page = (await listPages()).find((one) => one.href === '/help/size-guide')!
    const story = (await listStories())[0]!
    await db.update(contentPages).set({ published: sql`jsonb_set(${contentPages.published}, '{title}', '"Order on WhatsApp"')` }).where(eq(contentPages.slug, page.slug))
    await db.update(journalStories).set({ published: sql`jsonb_set(${journalStories.published}, '{title}', '"A day on WhatsApp"')` }).where(eq(journalStories.slug, story.slug))
    const listed = async () => [(await listPages()).find((one) => one.href === page.href)?.title, (await listStories()).find((one) => one.slug === story.slug)?.title]
    expect(await listed()).toEqual(['Order on WhatsApp', 'A day on WhatsApp'])
    await save('contact', { 'whatsapp.on': 'off' })
    expect(await listed()).toEqual([undefined, undefined])
    expect((await listPages()).every((one) => one.title)).toBe(true)
    await save('contact', { 'whatsapp.on': 'on' })
    expect(await listed()).toEqual(['Order on WhatsApp', 'A day on WhatsApp'])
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
    expect(await setOrderWhatsappUpdates(before, true)).toMatchObject({ ok: false, message: 'Order updates on WhatsApp are currently unavailable. We will send your updates by SMS and email.' })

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
    expect(await updateDetails({ whatsappUpdates: true })).toMatchObject({ ok: false, message: expect.stringContaining('currently unavailable') })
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

/* ───────────────────────── The logo, the icon and the picture for shared links ───────────────────────── */

const RED = { r: 170, g: 51, b: 51, alpha: 1 }
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 }
/** A red box with clear margins around it, as a logo exported from a drawing program often has. */
const boxed = (width: number, height: number, margin: number): Sharp =>
  sharp({ create: { width, height, channels: 4, background: RED } }).extend({ top: margin, bottom: margin, left: margin, right: margin, background: CLEAR })

/** Sends a file as the Store details screen does. */
async function send(kind: BrandFileKind, bytes: Uint8Array | string, role: 'owner' | 'manager' | null = 'owner') {
  const body = new FormData()
  body.set('kind', kind)
  body.set('file', new File([bytes as BlobPart], 'file'))
  const request = new NextRequest('http://localhost:3000/admin/settings/store/upload', { method: 'POST', body, headers: { origin: 'http://localhost:3000', host: 'localhost:3000' } })
  const response = await asBrowser(role ? office[role]! : newBrowser(), () => uploadBrandFile(request))
  return { status: response.status, ...((await response.json()) as { ok: true; value: StoreLogo & StoreIcon; note: string | null } | { ok: false; message: string }) }
}

/** A stored file's picture. */
async function stored(address: string) {
  const bytes = await fileStorage().read(address.slice(UPLOADS_PATH.length + 1))
  if (!bytes) throw new Error(`nothing stored at ${address}`)
  return sharp(bytes)
}

describe('the logo and the icon', () => {
  it('takes a PNG or WebP logo with its clear background, without the empty margins around it', async () => {
    const png = await send('logo', await boxed(600, 100, 40).png().toBuffer())
    expect(png).toMatchObject({ ok: true, value: { src: expect.stringMatching(/^\/uploads\/brand\/logo-[\w-]+\.png$/), width: 600, height: 100 } })
    const webp = await send('logoDark', await boxed(400, 100, 10).webp({ lossless: true }).toBuffer())
    if (!webp.ok) throw new Error(webp.message)
    expect(await (await stored(webp.value.src)).metadata()).toMatchObject({ format: 'webp', width: 400, height: 100 })
  })

  it('keeps a logo without margins as it was uploaded, but for what the file tells of its making', async () => {
    const plain = await boxed(600, 100, 0).png().toBuffer()
    const kept = await send('logo', plain)
    if (!kept.ok) throw new Error(kept.message)
    expect(Buffer.compare(Buffer.from((await fileStorage().read(kept.value.src.slice(UPLOADS_PATH.length + 1)))!), plain)).toBe(0)
    // Exported from a telephone, with a name and the place it was taken at: as with photographs, neither is served to the shop's visitors.
    const telling = boxed(600, 100, 0).withExif({ IFD0: { Artist: 'Ananya Rao' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '19/1 4/1 0/1' } })
    for (const file of [await telling.clone().png().toBuffer(), await telling.clone().webp({ lossless: true }).toBuffer()]) {
      expect((await sharp(file).metadata()).exif?.toString('latin1')).toContain('Ananya Rao')
      const answer = await send('logo', file)
      if (!answer.ok) throw new Error(answer.message)
      const picture = await stored(answer.value.src)
      expect(await picture.metadata()).toMatchObject({ width: 600, height: 100 })
      expect((await picture.metadata()).exif).toBeUndefined()
      expect(await picture.raw().toBuffer()).toEqual(await sharp(file).raw().toBuffer())
    }
  })

  it('says when a logo will show as a box, and refuses what cannot be one with the reason', async () => {
    expect(await send('logo', await sharp({ create: { width: 600, height: 200, channels: 3, background: '#fff' } }).png().toBuffer())).toMatchObject({ ok: true, note: 'This picture does not have a transparent background, so a box will show around the logo.' })
    const refusal = async (kind: BrandFileKind, bytes: Uint8Array | string) => {
      const answer = await send(kind, bytes)
      return answer.ok ? null : answer.message
    }
    expect(await refusal('logo', '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="900" height="200"></svg>')).toBe(BRAND_FILE_SVG)
    expect(await refusal('logo', await boxed(600, 100, 0).flatten().jpeg().toBuffer())).toBe(BRAND_FILE_JPEG)
    expect(await refusal('logo', await boxed(200, 100, 100).png().toBuffer())).toContain('200 pixels wide without its empty margins')
    expect(await refusal('logo', await boxed(400, 900, 0).png().toBuffer())).toContain('too tall')
    // The header draws a logo 24 px high at most this wide; a longer one would be a line.
    expect(await refusal('logo', await boxed(1200, 100, 0).png().toBuffer())).toBe('The logo is too wide for the header. Please upload one no more than 10 times as wide as it is tall.')
    expect(await refusal('logo', await sharp({ create: { width: 9000, height: 6000, channels: 4, background: RED } }).png({ compressionLevel: 9 }).toBuffer())).toBe('The picture is 9,000 by 6,000 pixels. Please upload a smaller one.')
    expect(await refusal('logo', await sharp({ create: { width: 600, height: 200, channels: 4, background: CLEAR } }).png().toBuffer())).toContain('The picture is blank.')
    expect(await refusal('logo', (await boxed(600, 100, 0).png({ compressionLevel: 0 }).toBuffer()).subarray(0, 4000))).toContain('could not be read')
    expect(await refusal('logo', new Uint8Array(BRAND_FILE_MAX_BYTES + 1))).toBe(BRAND_FILE_TOO_LARGE)
    expect(await refusal('icon', await boxed(600, 500, 0).png().toBuffer())).toContain('square')
    expect(await refusal('icon', await boxed(300, 300, 0).png().toBuffer())).toContain('at least 512 by 512')
  })

  it('says when a logo is hard to see on its background, by the shop’s own colours', async () => {
    const mark = (background: string) => sharp({ create: { width: 600, height: 100, channels: 4, background } }).extend({ top: 20, bottom: 20, left: 20, right: 20, background: CLEAR }).png().toBuffer()
    const note = async (kind: BrandFileKind, colour: string) => {
      const answer = await send(kind, await mark(colour))
      if (!answer.ok) throw new Error(answer.message)
      return answer.note
    }
    expect(await note('logo', '#ffffff')).toBe('The logo is hard to see on the page background. Please check the preview, and upload a darker version if needed.')
    expect(await note('logoDark', '#121816')).toBe('The logo is hard to see on the footer’s dark background. Please check the preview, and upload a lighter version if needed.')
    expect(await note('logo', '#121816')).toBeNull()
    expect(await note('logoDark', '#ffffff')).toBeNull()
  })

  it('is the owner’s to upload', async () => {
    const file = await boxed(600, 100, 0).png().toBuffer()
    expect(await send('logo', file, 'manager')).toMatchObject({ status: 403, ok: false })
    expect(await send('logo', file, null)).toMatchObject({ status: 403, ok: false })
  })

  it('makes every size of the icon, on a solid ground where phones need one', async () => {
    const answer = await send('icon', await boxed(500, 500, 50).png().toBuffer())
    if (!answer.ok) throw new Error(answer.message)
    const { value } = answer
    const sizes = await Promise.all((['src', 'tab', 'apple', 'medium', 'maskable'] as const).map(async (key) => { const m = await (await stored(value[key])).metadata(); return [key, m.width, m.height, m.format] }))
    expect(sizes).toEqual([['src', 512, 512, 'png'], ['tab', 48, 48, 'png'], ['apple', 180, 180, 'png'], ['medium', 192, 192, 'png'], ['maskable', 512, 512, 'png']])
    for (const key of ['apple', 'maskable'] as const) expect((await (await stored(value[key])).stats()).isOpaque).toBe(true)
  })

  it('shows once saved, and goes back to the wordmark and the drawn icon when removed', async () => {
    const logo = await send('logo', await boxed(600, 100, 0).png().toBuffer())
    const icon = await send('icon', await boxed(600, 600, 0).png().toBuffer())
    if (!logo.ok || !icon.ok) throw new Error('not uploaded')
    expect((await getSettings()).store).toMatchObject({ logo: null, icon: null })
    expect(await save('store', { logo: fileText(logo.value), icon: fileText(icon.value) })).toMatchObject({ ok: true })
    expect((await getSettings()).store).toMatchObject({ logo: logo.value, logoDark: null, icon: icon.value })
    expect(await save('store', { logo: '', icon: '' })).toMatchObject({ ok: true })
    expect((await getSettings()).store).toMatchObject({ logo: null, icon: null })
    // An address that is not one of the shop's files is refused, whatever the form sent.
    expect(await save('store', { logo: fileText({ src: 'https://elsewhere.example/logo.png', width: 600, height: 100 }) })).toMatchObject({ ok: false })
  })
})

const PHOTOGRAPH = { src: '/images/editorial/fastening-a-shirt-cuff.jpg', alt: 'Shirts hanging on a rail in daylight' }

describe('the picture for shared links', () => {

  it('is cut to 1200 by 630 on the server and shown for pages without a picture of their own', async () => {
    const settings = await getSettings()
    expect(siteMetadata({ store: settings.store, description: 'd' }).openGraph).toMatchObject({ images: [{ url: expect.stringContaining('/images/brand/share.png') }] })
    // The file named by the form is never taken.
    expect(await save('store', { sharePicture: fileText({ ...PHOTOGRAPH, crop: '50% 20%', file: '/uploads/brand/another.jpg' }) })).toMatchObject({ ok: true })
    const first = (await getSettings()).store.sharePicture!
    expect(first).toMatchObject({ src: PHOTOGRAPH.src, crop: '50% 20%', file: expect.stringMatching(/^\/uploads\/brand\/share-[\w-]+\.jpg$/) })
    expect(await (await stored(first.file)).metadata()).toMatchObject({ width: 1200, height: 630, format: 'jpeg' })
    expect(siteMetadata({ store: (await getSettings()).store, description: 'd' }).openGraph).toMatchObject({ images: [{ url: expect.stringContaining(first.file), width: 1200, height: 630, alt: PHOTOGRAPH.alt }] })
    // Another field changed: the same file. Another crop: a new one.
    await save('store', { season: 'Spring 2027' })
    expect((await getSettings()).store.sharePicture!.file).toBe(first.file)
    await save('store', { sharePicture: fileText({ ...first, crop: '50% 80%' }) })
    expect((await getSettings()).store.sharePicture!.file).not.toBe(first.file)
    await save('store', { sharePicture: '' })
    expect((await getSettings()).store.sharePicture).toBeNull()
  })

  it('needs a description, and a photograph that can be read', async () => {
    expect(await save('store', { sharePicture: fileText({ ...PHOTOGRAPH, alt: '' }) })).toMatchObject({ ok: false, fieldErrors: { 'sharePicture.alt': expect.any(String) } })
    expect(await save('store', { sharePicture: fileText({ ...PHOTOGRAPH, src: '/uploads/media/gone.jpg' }) })).toMatchObject({ ok: false, fieldErrors: { 'sharePicture.src': expect.stringContaining('could not be read') } })
  })
})

it('says what to do where the host has no storage for photographs: the logo, the icon and the picture for shared links stay as they are', async () => {
  const message = expect.stringContaining('Photograph storage is not connected yet')
  vi.stubEnv('VERCEL', '1')
  try {
    expect(await send('logo', await boxed(600, 100, 0).png().toBuffer())).toMatchObject({ ok: false, message })
    expect(await send('icon', await boxed(600, 600, 0).png().toBuffer())).toMatchObject({ ok: false, message })
    expect(await save('store', { sharePicture: fileText({ ...PHOTOGRAPH, crop: '50% 20%' }) })).toMatchObject({ ok: false, message, fieldErrors: { 'sharePicture.src': message } })
  } finally {
    vi.unstubAllEnvs()
  }
  expect((await getSettings()).store).toMatchObject({ logo: null, icon: null, sharePicture: null })
})

describe('the announcement', () => {
  const DAY = 86_400_000
  const day = (offset: number) => new Date(Date.now() + offset * DAY + 19_800_000).toISOString().slice(0, 10)

  const words = { text: 'Sale', shortText: '', link: { label: '', href: '' } }
  const USUAL = { on: true, text: 'Free returns', shortText: '', link: { label: '', href: '' }, checkout: true }
  /** Saves the usual announcement with one for certain days beside it. */
  const change = (days: Partial<AnnouncementSettings['days']>, usual: Partial<AnnouncementSettings> = {}) => saveSite('settings.announcement', (value) => ({ ...value, ...USUAL, ...usual, days: { on: true, ...words, from: null, until: null, ...days } }))

  it('for certain days takes the place of the usual one on them, and the usual one comes back by itself', async () => {
    expect(await change({ from: day(0), until: day(0) })).toMatchObject({ ok: true })
    expect(await getAnnouncement()).toEqual({ ...words, checkout: true })
    await change({ from: day(1), until: day(2) })
    expect(await getAnnouncement()).toMatchObject({ text: 'Free returns', checkout: true })
    await change({ from: null, until: day(-1) })
    expect(await getAnnouncement()).toMatchObject({ text: 'Free returns' })
    await change({ on: false, from: day(0), until: day(0) })
    expect(await getAnnouncement()).toMatchObject({ text: 'Free returns' })
  })

  it('for certain days shows on them while the usual one is hidden, and nothing shows on the others', async () => {
    await change({ from: day(0), until: day(1) }, { on: false })
    expect(await getAnnouncement()).toMatchObject({ text: 'Sale' })
    await change({ from: day(1), until: day(2) }, { on: false })
    expect(await getAnnouncement()).toBeNull()
    expect(await change({ on: false }, { on: false, text: '' })).toMatchObject({ ok: true })
    expect(await getAnnouncement()).toBeNull()
  })

  it('for certain days needs its last day, and has its words checked by name: facts, links and lengths', async () => {
    expect(await change({})).toMatchObject({ ok: false, fieldErrors: { 'days.until': 'Enter the last day.' } })
    expect(await change({ until: day(3), text: 'Returns within {{returnDay}} days', link: { label: 'Shop the sale', href: '/men/no-such-page' } })).toMatchObject({
      ok: false,
      fieldErrors: { 'days.text': expect.stringMatching(/“returnDay” is not recognised/), 'days.link.href': expect.stringMatching(/There is no page at \/men\/no-such-page/) },
    })
    expect(await change({ until: day(3), text: 'Free returns within {{returnDays}} days' })).toMatchObject({ ok: true })
    expect(await getAnnouncement()).toMatchObject({ text: 'Free returns within 15 days' })
    expect((await factUsage()).get('returnDays')?.map((place) => place.label)).toContain('Announcement')
  })

  it('has its words checked once it is shown: one that is hidden is kept as it was written', async () => {
    const text = 'Our festive collection is here. '.repeat(6).trim()
    expect(await change({ on: false, text, link: { label: 'Shop now', href: '' } }, { text: 'Free returns' })).toMatchObject({ ok: true })
    expect(await getAnnouncement()).toMatchObject({ text: 'Free returns' })
    expect((await readDocument('settings.announcement')).value.days).toMatchObject({ on: false, text, link: { label: 'Shop now', href: '' } })
    expect(await change({ until: day(3), text })).toMatchObject({ ok: false, fieldErrors: { 'days.text': 'Keep the full text to 140 characters.' } })
  })

  it('for certain days keeps its link to what is in the shop, follows a changed address, and is found by what links to it', async () => {
    const link = { label: 'Shop linen', href: '/men/linen-shirts' }
    await change({ until: day(3), link })
    expect(await getAnnouncement()).toMatchObject({ link })
    expect((await whereLinked('/men/linen-shirts')).map((place) => place.label)).toContain('Announcement')
    await db.update(categories).set({ hidden: true }).where(eq(categories.slug, 'linen-shirts'))
    expect(await getAnnouncement()).toMatchObject({ text: 'Sale', link: { label: 'Shop linen', href: '' } })
    await db.update(categories).set({ hidden: false }).where(eq(categories.slug, 'linen-shirts'))

    const [linen] = await db.select({ id: categories.id, version: categories.version }).from(categories).where(eq(categories.slug, 'linen-shirts'))
    const [owner] = await db.select({ id: staff.id, name: staff.name, role: staff.role }).from(staff).where(eq(staff.role, 'owner'))
    expect(await changeCategoryAddress(owner!, linen!.id, 'linen', linen!.version)).toMatchObject({ ok: true })
    expect((await readDocument('settings.announcement')).value.days.link.href).toBe('/men/linen')
    expect(await changeCategoryAddress(owner!, linen!.id, 'linen-shirts', linen!.version + 1)).toMatchObject({ ok: true })
    expect((await readDocument('settings.announcement')).value.days.link.href).toBe('/men/linen-shirts')
  })

  it('stored with days before there were two parts shows what it showed, and can be brought back', async () => {
    const older = (days: { from: string | null; until: string | null }) => ({ on: true, text: 'The Diwali sale', shortText: '', link: { label: '', href: '' }, ...days, checkout: false })
    const store = (published: unknown) => db.update(siteDocuments).set({ published }).where(eq(siteDocuments.key, 'settings.announcement'))
    await store(older({ from: day(-1), until: day(1) }))
    expect(await getAnnouncement()).toMatchObject({ text: 'The Diwali sale', checkout: false })
    await store(older({ from: day(1), until: null }))
    expect(await getAnnouncement()).toBeNull()
    await store(older({ from: null, until: day(-1) }))
    expect(await getAnnouncement()).toBeNull()
    // A first day alone was enough then: such a version still opens, and still restores.
    await store(older({ from: day(-1), until: null }))
    expect(await getAnnouncement()).toMatchObject({ text: 'The Diwali sale' })
    const [revision] = await db
      .insert(contentRevisions)
      .values({ kind: 'document', ref: 'settings.announcement', version: 900, snapshot: older({ from: day(-1), until: null }), state: 'published' })
      .returning({ id: contentRevisions.id })
    const { info } = await readDocument('settings.announcement')
    expect(await asBrowser(office.owner!, () => restoreDocumentAction(null, formOf({ key: 'settings.announcement', version: String(info.version), revision: String(revision!.id) })))).toMatchObject({ ok: true })
    expect(await getAnnouncement()).toMatchObject({ text: 'The Diwali sale' })
  })

  it('is left out while it is about WhatsApp and the shop does not offer it, never an empty bar', async () => {
    const chat = { text: 'Order on WhatsApp', shortText: '', link: { label: '', href: '' } }
    const saved = await change({ on: false }, chat)
    expect(saved).toMatchObject({ ok: true })
    expect(await getAnnouncement()).toMatchObject({ text: 'Order on WhatsApp' })
    await save('contact', { 'whatsapp.on': 'off' })
    expect(await getAnnouncement()).toBeNull()
    await save('contact', { 'whatsapp.on': 'on' })
    expect(await getAnnouncement()).toMatchObject({ text: 'Order on WhatsApp' })
    // The one for certain days gives way to the usual one instead.
    expect(await change({ ...chat, until: day(1) })).toMatchObject({ ok: true })
    expect(await getAnnouncement()).toMatchObject({ text: 'Order on WhatsApp' })
    await save('contact', { 'whatsapp.on': 'off' })
    expect(await getAnnouncement()).toMatchObject({ text: 'Free returns' })
    await save('contact', { 'whatsapp.on': 'on' })
  })
})

describe('the menus', () => {
  it('keep a hidden link in the office and off the shop, and take two links to one address', async () => {
    const before = (await getSettings()).menus.nav.men
    const saved = await saveSite('settings.menus', (menus) => {
      const [first, second, ...rest] = menus.nav.men
      return { ...menus, nav: { ...menus.nav, men: [first!, { ...second!, show: 'hidden' }, { ...first!, label: 'Just in' }, ...rest] } }
    })
    expect(saved).toMatchObject({ ok: true })
    const stored = (await readDocument('settings.menus')).value.nav.men
    const shown = (await getSettings()).menus.nav.men
    // One more link to the first's address, and the second hidden.
    expect(shown.map((link) => link.label)).toEqual(before.flatMap((link, i) => (i === 0 ? [link.label] : i === 1 ? ['Just in'] : [link.label])))
    expect(stored[1]).toMatchObject({ label: before[1]!.label, show: 'hidden' })
    expect(shown.filter((link) => link.href === stored[0]!.href)).toHaveLength(2)
  })

  it('keep a hidden link that is not finished, and ask for it once it is shown', async () => {
    const link = { label: '', href: '' }
    const saved = (show: 'hidden' | 'all') => saveSite('settings.menus', (menus) => ({ ...menus, menuLinks: [{ ...link, show }, ...menus.menuLinks.filter(({ label }) => label)] }))
    const before = (await getSettings()).menus.menuLinks
    expect(await saved('hidden')).toMatchObject({ ok: true })
    expect((await readDocument('settings.menus')).value.menuLinks[0]).toEqual({ ...link, show: 'hidden' })
    expect((await getSettings()).menus.menuLinks).toEqual(before)
    expect(await saved('all')).toMatchObject({ ok: false, fieldErrors: { 'menuLinks.0.label': 'Enter the link text.', 'menuLinks.0.href': expect.any(String) } })
  })

  it('refuse a panel’s product that is not in the shop', async () => {
    const saved = await saveSite('settings.menus', (menus) => ({ ...menus, nav: { ...menus.nav, men: menus.nav.men.map((link, i) => (i === 0 ? { ...link, panel: { kind: 'product', slug: 'no-such-shirt' } } : link)) } }))
    expect(saved).toMatchObject({ ok: false, fieldErrors: { 'nav.men.0.panel.slug': expect.any(String) } })
  })

  it('name the cards accepted once for the footer and the terms of sale', async () => {
    const terms = async () => JSON.stringify(await getPage('/legal/terms'))
    expect(await terms()).toContain('Credit and debit cards: RuPay, Visa, Mastercard and American Express')
    const marks = (acceptedPayments: string[]) => saveSite('settings.menus', (menus) => ({ ...menus, footer: { ...menus.footer, acceptedPayments } }))
    expect(await marks(['UPI', 'Visa', 'RuPay', 'Net banking'])).toMatchObject({ ok: true })
    expect((await getSettings()).menus.footer.acceptedPayments).toEqual(['UPI', 'Visa', 'RuPay', 'Net banking'])
    expect(await terms()).toContain('Credit and debit cards: Visa and RuPay"')
    expect(await marks(['UPI', 'Cards'])).toMatchObject({ ok: true })
    expect(await terms()).toContain('Credit and debit cards"')
  })
})

describe('the newsletter', () => {
  it('takes no new subscriber anywhere while it is turned off, and keeps the list', async () => {
    const on = (value: boolean) => saveSite('settings.menus', (menus) => ({ ...menus, footer: { ...menus.footer, newsletter: { ...menus.footer.newsletter, on: value } } }))
    const addresses = async () => (await db.select({ email: newsletterSubscribers.email }).from(newsletterSubscribers)).map((row) => row.email).sort()
    await db.insert(newsletterSubscribers).values({ email: 'reader@example.in', source: 'footer' })
    const before = await addresses()
    expect(await on(false)).toMatchObject({ ok: true })
    const visitor = newBrowser()
    expect(await asBrowser(visitor, () => subscribeAction('new.reader@example.in'))).toEqual({ ok: false, message: NEWSLETTER_OFF })
    expect(await addresses()).toEqual(before)
    await on(true)
    expect(await asBrowser(visitor, () => subscribeAction('new.reader@example.in'))).toMatchObject({ ok: true })
    expect(await addresses()).toHaveLength(before.length + 1)
  })
})

describe('what search engines show', () => {
  it('is the store’s title and description on the home page, their facts following the policies', async () => {
    expect(await save('store', { titleLine: 'shirts, returned free within {{returnDays}} days', description: 'Shop men’s shirts made in India. Free returns within {{returnDays}} days, and delivery is free from {{freeDeliveryFrom}}.' })).toMatchObject({ ok: true })
    const settings = await getSettings()
    const home = homeMetadata({ store: settings.store, ...storeWording(settings) })
    expect(home.title).toEqual({ absolute: 'Stitchford: shirts, returned free within 15 days' })
    expect(home.description).toBe('Shop men’s shirts made in India. Free returns within 15 days, and delivery is free from ₹999.')
    expect(home.openGraph).toMatchObject({ title: 'Stitchford: shirts, returned free within 15 days', description: home.description })
  })

  it('refuses facts in the other store details, one that does not exist, and a description too long with their values', async () => {
    expect(await save('store', { season: '{{returnDays}}' })).toMatchObject({ ok: false, fieldErrors: { season: expect.stringMatching(/^Details from Settings cannot be inserted in this field/) } })
    expect(await save('store', { titleLine: 'shirts from {{lowestPrice}}' })).toMatchObject({ ok: false, fieldErrors: { titleLine: expect.stringMatching(/lowestPrice/) } })
    const long = await save('store', { description: `${'Shirts for men, made in India. '.repeat(5)}{{registeredOffice}}` })
    expect(long).toMatchObject({ ok: false, fieldErrors: { description: expect.stringMatching(/160 characters/) } })
  })

  it('carries the codes for Google and Meta on every page, from the code or the whole tag', async () => {
    const google = 'abcDEF123456789012345678901234567890-_xyz12'
    expect(await save('store', { 'verification.google': `<meta name="google-site-verification" content="${google}" />`, 'verification.meta': 'a1b2c3d4e5f6g7h8i9j0a1b2c3d4e5' })).toMatchObject({ ok: true })
    const { store } = await getSettings()
    expect(siteMetadata({ store, description: '' }).verification).toEqual({ google, other: { 'facebook-domain-verification': 'a1b2c3d4e5f6g7h8i9j0a1b2c3d4e5' } })
    expect(await save('store', { 'verification.google': 'https://example.com/<script>' })).toMatchObject({ ok: false, fieldErrors: { 'verification.google': expect.stringMatching(/^Enter the code from Google/) } })
    expect(await save('store', { 'verification.google': '', 'verification.meta': '' })).toMatchObject({ ok: true })
    expect(siteMetadata({ store: (await getSettings()).store, description: '' }).verification).toEqual({})
  })

  it('moves the home page’s words for search engines to Store details, with migration 0019, and never over the owner’s own', async () => {
    // The words it carried across state the returns in fixed words, which the return_words step brings to today's.
    const statements = ['0019_search_words', migrationNamed('return_words')].flatMap(statementsOf)
    /** The migration on a shop loaded earlier, where the owner has saved the home page (`by`) or nobody has; a second run changes nothing. */
    const moved = async (store: object, home: object, by: string | null) => {
      await loadStartingContent(db, { reset: true })
      const words = (values: object) => sql`${siteDocuments.published} || ${JSON.stringify(values)}::jsonb`
      await db.update(siteDocuments).set({ published: words(store) }).where(eq(siteDocuments.key, 'settings.store'))
      await db.update(siteDocuments).set({ published: words(home), updatedBy: by, publishedBy: by }).where(eq(siteDocuments.key, 'home.men'))
      const read = async () => {
        const [row] = await db.select().from(siteDocuments).where(eq(siteDocuments.key, 'settings.store'))
        const { titleLine, description } = row!.published as { titleLine: string; description: string }
        return { titleLine, description, by: row!.updatedBy, publishedBy: row!.publishedBy }
      }
      for (const statement of statements) await db.execute(sql.raw(statement))
      const once = await read()
      for (const statement of statements) await db.execute(sql.raw(statement))
      expect(await read()).toEqual(once)
      return once
    }
    const [owner] = await db.select({ id: staff.id }).from(staff).where(eq(staff.email, EMAIL.owner))
    const by = owner!.id
    const now = { titleLine: startingStore.titleLine, description: startingStore.description }
    const earlier = { titleLine: 'men’s clothing', description: 'Shop men’s shirts in Oxford cotton, linen, poplin and denim. Free delivery on orders of ₹999 or more, free returns within 15 days and cash on delivery.' }
    const second = { ...earlier, description: 'Shop men’s shirts in Oxford cotton, linen, poplin and denim. Free delivery on orders of ₹999 or more and free 15-day returns. Cash on delivery available.' }
    const homeThen = { title: 'Men’s shirts', description: 'Men’s shirts and nothing else: Oxford, linen, poplin, denim and chambray, in sizes S to 3XL, made in India. Free returns within {{returnDays}} days.' }

    // Nobody wrote words of their own: today's starting words, and still nobody's, so a deployment keeps them current.
    for (const store of [earlier, second]) expect(await moved(store, homeThen, null)).toEqual({ ...now, by: null, publishedBy: null })
    // The owner has changed other parts of the home page only.
    expect(await moved(earlier, homeThen, by)).toEqual({ ...now, by: null, publishedBy: null })
    // The owner's words on the home page go across with their name, so a deployment leaves them alone.
    const own = { title: 'Linen shirts for men', description: 'Shirts for men in linen and denim, made in India. Free returns within {{returnDays}} days.' }
    expect(await moved(earlier, own, by)).toEqual({ titleLine: own.title, description: own.description, by, publishedBy: by })
    expect(await moved(earlier, { ...homeThen, title: 'men’s shirts with free returns within {{returnDays}} days' }, by)).toMatchObject({ titleLine: 'men’s shirts with free returns within {{returnDays}} days', description: now.description, by })
    // Words the owner wrote in Store details stay, whatever the home page said.
    const kept = { titleLine: 'linen shirts', description: 'Linen shirts for men, made in India in sizes S to 3XL, with free returns.' }
    expect(await moved(kept, own, by)).toEqual({ ...kept, by: null, publishedBy: null })
  })
})
