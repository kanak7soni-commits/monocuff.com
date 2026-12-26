import { describe, expect, it } from 'vitest'
import { isOpeningKey, leftToDo, OPENING_GROUPS, OPENING_ITEMS, openingLines, sampleValues, type OpeningFacts, type OpeningKey } from '@/lib/before-opening'
import { contactToForm, contactFromForm } from '@/lib/site/settings-forms'
import { contactSettingsSchema } from '@/lib/site/settings'
import { startingSettings } from '@/lib/site/starting-settings'
import { can, permissionForPath, STAFF_ROLES } from '@/server/admin/permissions'

/** Before you open (src/lib/before-opening.ts): what is on the list, when a line is done, and which fields are marked Sample. */

const starting = contactToForm(startingSettings.contact)
const YESTERDAY = { by: 'Priya Nair', at: new Date('2026-12-21T10:00:00Z') }

/** A shop as it is set up: nothing changed, nothing connected, nobody has confirmed anything. */
const NEW_SHOP: OpeningFacts = {
  contact: starting,
  starting,
  offer: 'Any 2 shirts for ₹1,799',
  code: 'WELCOME10',
  samples: '4 orders and 2 customers',
  sampleStaff: ['priya@stitchford.com'],
  productsInShop: 21,
  productsPublished: 21,
  productDrafts: 0,
  startingProducts: 21,
  illustrated: 21,
  startingSales: [{ name: 'The Chambray Shirt', slug: 'the-chambray-shirt' }],
  sitePictures: 14,
  nameOnSharePicture: null,
  ownSharePicture: false,
  signedStories: 3,
  startingAuthor: 'Meera Iyer',
  photographStorage: false,
  emailsConnected: false,
  paymentsLive: false,
  address: 'stitchford.vercel.app',
  ownDomain: false,
  taskScheduled: false,
  secondWayIn: false,
  confirmed: {},
}

/** The same shop with its own details everywhere and everything connected. */
const READY: OpeningFacts = {
  ...NEW_SHOP,
  contact: {
    ...starting,
    legalName: 'Asha Clothing Private Limited',
    registeredOffice: '4 Church Street, Bengaluru, Karnataka 560001',
    gstin: '29AAGCA1234F1Z5',
    cin: 'U18101KA2024PTC123456',
    upiPayee: 'ashaclothing@hdfcbank',
    'clientServices.phone': '+91 80 4000 1234',
    'clientServices.email': 'care@asha.example',
    'clientServices.hours': 'Every day, 9 am to 6 pm IST',
    'grievanceOfficer.name': 'Nandini Rao',
    'grievanceOfficer.email': 'grievance@asha.example',
    'grievanceOfficer.phone': '+91 80 4000 1235',
  },
  offer: null,
  code: null,
  samples: null,
  sampleStaff: [],
  startingProducts: 0,
  illustrated: 0,
  startingSales: [],
  sitePictures: 0,
  nameOnSharePicture: 'Stitchford',
  ownSharePicture: true,
  signedStories: 0,
  photographStorage: true,
  emailsConnected: true,
  paymentsLive: true,
  address: 'www.asha.example',
  ownDomain: true,
  taskScheduled: true,
  secondWayIn: true,
}

/** A shop set up with an empty catalogue (SEED_SAMPLE_DATA=false). */
const EMPTY_SHOP: OpeningFacts = { ...NEW_SHOP, offer: null, code: null, samples: null, sampleStaff: [], productsInShop: 0, productsPublished: 0, startingProducts: 0, illustrated: 0, startingSales: [] }

const line = (facts: OpeningFacts, key: OpeningKey) => openingLines(facts).find((l) => l.key === key)
const keys = Object.keys(OPENING_ITEMS) as OpeningKey[]

describe('Before you open', () => {
  it('lists everything to do in a new shop, each with what to do, why, and a place in the office', () => {
    const lines = openingLines(NEW_SHOP)
    expect(lines.map((l) => l.key)).toEqual(keys.filter((key) => key !== 'first-product' && key !== 'share-picture'))
    expect(leftToDo(lines)).toBe(lines.length)
    for (const { key, group, text, href, permission, state } of [...lines, ...[EMPTY_SHOP, { ...EMPTY_SHOP, productDrafts: 1 }, { ...EMPTY_SHOP, productsPublished: 1 }].map((shop) => line(shop, 'first-product')!)]) {
      expect(OPENING_GROUPS.map((g) => g.key), key).toContain(group)
      expect(text, key).toMatch(/^[A-Z\d].*\.$/)
      expect(state, key).toMatch(/^[A-Z]/)
      // Whoever may do the line can open the screen it leads to (Change password is for everyone).
      const path = href.split(/[?#]/)[0]!
      const toOpen = permissionForPath(path)
      if (path !== '/admin/password') expect(toOpen, href).not.toBeNull()
      for (const role of STAFF_ROLES) if (toOpen && can(role, permission)) expect(can(role, toOpen), `${key} as ${role}`).toBe(true)
    }
  })

  it('leaves only what a person has to confirm once the shop is ready, and nothing after that', () => {
    const left = openingLines(READY).filter((l) => !l.done)
    expect(left.map((l) => l.key)).toEqual(['invoice-number', 'gst', 'maker', 'fees', 'couriers', 'holidays', 'range-words', 'size-guide', 'legal-pages'])
    expect(left.every((l) => l.confirm === 'Mark as checked')).toBe(true)
    const checked = Object.fromEntries(left.map((l) => [l.key, YESTERDAY]))
    expect(leftToDo(openingLines({ ...READY, confirmed: checked }))).toBe(0)
  })

  it('says a company detail is a sample until it differs from the starting one, whichever of its fields that is', () => {
    expect(line({ ...NEW_SHOP, contact: { ...starting, legalName: 'Asha Clothing Private Limited' } }, 'legal-name')).toMatchObject({ done: true, text: null })
    expect(line({ ...NEW_SHOP, contact: { ...starting, 'grievanceOfficer.name': 'Nandini Rao' } }, 'grievance')).toMatchObject({ done: false, state: 'Sample' })
    // The starting CIN is blank, so it is asked for rather than called a sample.
    expect(line(NEW_SHOP, 'cin')).toMatchObject({ state: 'Not entered', confirm: 'We do not have a CIN' })
    expect(line({ ...NEW_SHOP, contact: { ...starting, cin: 'U18101KA2024PTC123456' } }, 'cin')!.done).toBe(true)
  })

  it('asks about WhatsApp only while chats would open with the starting number', () => {
    const whatsapp = (changes: Record<string, string>) => line({ ...NEW_SHOP, contact: { ...starting, ...changes } }, 'whatsapp')!.done
    expect(whatsapp({})).toBe(false)
    expect(whatsapp({ 'whatsapp.on': 'off' })).toBe(true)
    expect(whatsapp({ 'whatsapp.phone': '+91 98450 12345' })).toBe(true)
    // It follows the telephone number until it has one of its own.
    expect(whatsapp({ 'clientServices.phone': '+91 80 4000 1234' })).toBe(true)
  })

  it('keeps who confirmed a line and when, and forgets it once the shop itself shows the line is done', () => {
    const confirmed = { gstin: YESTERDAY }
    expect(line({ ...NEW_SHOP, confirmed }, 'gstin')).toMatchObject({ done: true, text: null, confirmed: YESTERDAY })
    expect(line({ ...READY, confirmed }, 'gstin')).toMatchObject({ done: true, confirmed: null })
    // Only the shop can show that emails are sent, whatever is stored.
    expect(line({ ...NEW_SHOP, confirmed: { emails: YESTERDAY } }, 'emails')).toMatchObject({ done: false, confirmed: null })
  })

  it('leaves out what does not concern this shop', () => {
    const lines = openingLines({ ...NEW_SHOP, sampleStaff: [], startingSales: [] }).map((l) => l.key)
    expect(lines).not.toContain('sample-staff')
    expect(lines).not.toContain('starting-sale')
    expect(line(NEW_SHOP, 'starting-sale')!.href).toBe('/admin/products/the-chambray-shirt')
  })

  it('names the picture of shared links only once the shop has another name than the one on it', () => {
    expect(line(NEW_SHOP, 'share-picture')).toBeUndefined()
    const renamed = { ...NEW_SHOP, nameOnSharePicture: 'Stitchford' }
    expect(line(renamed, 'share-picture')).toMatchObject({
      done: false,
      href: '/admin/settings/store#store-share',
      text: 'Links to the shop shared on WhatsApp and similar services show a picture with the name Stitchford. Choose a photograph of your own.',
    })
    expect(line({ ...renamed, ownSharePicture: true }, 'share-picture')).toMatchObject({ done: true, text: null })
  })

  it('asks for the first product while customers have nothing to buy, and says what is still missing', () => {
    expect(line(EMPTY_SHOP, 'first-product')).toMatchObject({ done: false, state: 'Not added', href: '/admin/products', text: expect.stringContaining('Add your first product') })
    expect(line({ ...EMPTY_SHOP, productDrafts: 2 }, 'first-product')).toMatchObject({ done: false, state: 'Not published', href: '/admin/products', text: expect.stringContaining('Publish your first product') })
    expect(line({ ...EMPTY_SHOP, productDrafts: 2, productsPublished: 1 }, 'first-product')).toMatchObject({ done: false, state: 'Hidden', href: '/admin/categories', text: expect.stringContaining('hidden categories') })
    expect(line({ ...EMPTY_SHOP, productsInShop: 1, productsPublished: 1 }, 'first-product')).toBeUndefined()
    // Nothing of the starting catalogue is there to replace.
    for (const key of ['products', 'product-photographs', 'discounts', 'sample-orders'] as const) expect(line(EMPTY_SHOP, key)!.done, key).toBe(true)
  })

  it('asks for photograph storage where the host keeps no files itself, until it is connected', () => {
    expect(line(NEW_SHOP, 'storage')).toMatchObject({ title: 'Photograph storage', state: 'Not connected', done: false })
    expect(line(READY, 'storage')).toMatchObject({ done: true, text: null })
    expect(line({ ...NEW_SHOP, photographStorage: null }, 'storage')).toBeUndefined()
  })

  it('names what is in use, in the singular and the plural', () => {
    expect(line(NEW_SHOP, 'discounts')!.text).toBe('Customers can use the offer “Any 2 shirts for ₹1,799” and the code WELCOME10. Change or pause what you do not wish to offer.')
    expect(line({ ...NEW_SHOP, offer: null }, 'discounts')!.text).toContain('Customers can use the code WELCOME10.')
    expect(line({ ...NEW_SHOP, startingProducts: 1, signedStories: 1 }, 'products')!.text).toBe(
      '1 product in the shop is from the starting catalogue, with sample details. Replace it with your own, or check the details and confirm it.',
    )
    expect(line({ ...NEW_SHOP, signedStories: 1 }, 'journal-author')!.text).toContain('1 journal story is signed by Meera Iyer')
  })
})

describe('the Sample marks in Settings, Contact and legal', () => {
  it('marks every invented detail, and none that is confirmed or blank', () => {
    expect(Object.keys(sampleValues(starting, {})).sort()).toEqual(
      ['clientServices.email', 'clientServices.hours', 'clientServices.phone', 'grievanceOfficer.email', 'grievanceOfficer.name', 'grievanceOfficer.phone', 'gstin', 'legalName', 'registeredOffice', 'upiPayee'].sort(),
    )
    const left = sampleValues(starting, { grievance: YESTERDAY, upi: YESTERDAY })
    expect(Object.keys(left).filter((name) => name.startsWith('grievanceOfficer') || name === 'upiPayee')).toEqual([])
    expect(left.gstin).toBe(startingSettings.contact.gstin)
  })

  it('the shop that is ready would pass the checks of its own form', () => {
    expect(contactSettingsSchema.safeParse(contactFromForm(READY.contact)).error?.issues ?? []).toEqual([])
  })
})

it('takes only the lines of the list', () => {
  expect(isOpeningKey('gstin')).toBe(true)
  expect(isOpeningKey('toString')).toBe(false)
  expect(isOpeningKey(null)).toBe(false)
})
