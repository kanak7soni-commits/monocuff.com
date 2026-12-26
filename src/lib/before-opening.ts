/**
 * Before you open: what is done before the first order, at the top of Overview. A new shop starts with
 * invented company details, sample orders, a starting catalogue and nothing connected (design/DESIGN.md
 * §16, STITCHFORD.md §11, the README's "Putting it online"). Each of these is a line here: what it is, why it
 * matters, its state, and the field or screen where it is done.
 *
 * A line is done when the shop itself shows it (a saved value is no longer the starting one, a provider
 * is connected), or when someone confirms it: where only a person can tell, or where the starting
 * value happens to be the right one. Pure: what is known comes in as `OpeningFacts`
 * (src/server/admin/before-opening.ts reads them).
 */

import type { FlatForm } from '@/lib/site/settings-forms'
import type { Permission } from '@/server/admin/permissions'
import { pieceList } from '@/ui/ShopTheLook/words'
import { countLabel } from './admin-format'
import { listed } from './pay-methods'

export const OPENING_GROUPS = [
  { key: 'company', label: 'Company details' },
  { key: 'catalogue', label: 'Catalogue' },
  { key: 'samples', label: 'Sample content' },
  { key: 'services', label: 'Services and access' },
  { key: 'checks', label: 'Details to check' },
] as const
export type OpeningGroupKey = (typeof OPENING_GROUPS)[number]['key']

interface Item {
  group: OpeningGroupKey
  title: string
  /** Its state while it is still to be done: "Sample", "Not connected". */
  state: string
  /** The field or the screen where it is done. */
  href: string
  /** Who can do it there, and so who can confirm it. */
  permission: Permission
  /** The button that settles it by hand; none where only the shop itself can show that it is done. */
  confirm?: string
}

const CONTACT = '/admin/settings/contact'
const POLICIES = '/admin/settings/policies'
const DELIVERY = '/admin/settings/delivery'

/** A detail of the company or of its customer care, in one field of Settings, Contact and legal. */
const detail = (title: string, field: string, { state = 'Sample', confirm = 'This is correct' } = {}): Item => ({
  group: 'company',
  title,
  state,
  href: `${CONTACT}#setting-${field}`,
  permission: 'settings.edit',
  confirm,
})

/** What only a person can tell: done once somebody has said so. */
const check = (title: string, href: string, permission: Permission): Item => ({ group: 'checks', title, state: 'To check', href, permission, confirm: 'Mark as checked' })

export const OPENING_ITEMS = {
  'legal-name': detail('Legal name', 'legalName'),
  'registered-office': detail('Registered office', 'registeredOffice'),
  gstin: detail('GSTIN', 'gstin'),
  cin: detail('CIN', 'cin', { state: 'Not entered', confirm: 'We do not have a CIN' }),
  upi: detail('UPI ID', 'upiPayee'),
  'care-phone': detail('Customer care telephone', 'clientServices-phone'),
  'care-email': detail('Customer care email address', 'clientServices-email'),
  'care-hours': detail('Customer care hours', 'clientServices-hours'),
  whatsapp: detail('WhatsApp', 'whatsapp-on'),
  grievance: detail('Grievance Officer', 'grievanceOfficer-name'),

  'first-product': { group: 'catalogue', title: 'First product', state: 'Not added', href: '/admin/products', permission: 'products.create' },

  discounts: { group: 'samples', title: 'Starting offer and code', state: 'In use', href: '/admin/discounts', permission: 'discounts.edit', confirm: 'Keep these discounts' },
  'sample-orders': { group: 'samples', title: 'Sample orders and customers', state: 'Sample', href: '/admin/settings/store#sample-data', permission: 'settings.edit' },
  'sample-staff': { group: 'samples', title: 'Sample staff accounts', state: 'Sample', href: '/admin/staff', permission: 'staff.manage' },
  products: { group: 'samples', title: 'Starting products', state: 'Sample', href: '/admin/products?status=active', permission: 'products.edit', confirm: 'These are our products' },
  'product-photographs': { group: 'samples', title: 'Product photographs', state: 'Sample', href: '/admin/products?status=active', permission: 'products.edit' },
  'starting-sale': { group: 'samples', title: 'Starting sale price', state: 'Sample', href: '/admin/products', permission: 'products.price' },
  'site-photographs': { group: 'samples', title: 'Photographs on the site', state: 'Sample', href: '/admin/site/photographs?kind=built-in', permission: 'content.edit', confirm: 'Keep these pictures' },
  'share-picture': { group: 'samples', title: 'Picture for shared links', state: 'Sample', href: '/admin/settings/store#store-share', permission: 'settings.edit', confirm: 'Keep this picture' },
  'journal-author': { group: 'samples', title: 'Journal author', state: 'Sample', href: '/admin/site/journal', permission: 'content.edit', confirm: 'This is correct' },

  storage: { group: 'services', title: 'Photograph storage', state: 'Not connected', href: '/admin/site/photographs', permission: 'settings.edit' },
  emails: { group: 'services', title: 'Emails to customers', state: 'Not connected', href: '/admin/messages/providers', permission: 'settings.edit' },
  payments: { group: 'services', title: 'Payments', state: 'Test mode', href: `${POLICIES}#policies-paying`, permission: 'settings.edit' },
  address: { group: 'services', title: 'Web address', state: 'Not set', href: '/admin/settings/store#store-search', permission: 'settings.edit' },
  scheduled: { group: 'services', title: 'Scheduled task', state: 'Not set', href: '/admin/orders?status=pending_payment', permission: 'settings.edit' },
  'second-way-in': { group: 'services', title: 'A second way to sign in', state: 'Not set up', href: '/admin/password#recovery-codes', permission: 'staff.manage' },

  'invoice-number': check('Next invoice number', `${CONTACT}#next-invoice-number`, 'settings.edit'),
  gst: check('GST rates and HSN codes', `${CONTACT}#contact-gst`, 'settings.edit'),
  maker: check('Manufacturer', `${CONTACT}#contact-maker`, 'settings.edit'),
  fees: check('Delivery fees and returns', POLICIES, 'settings.policies'),
  couriers: check('Couriers and tracking', `${DELIVERY}#delivery-couriers`, 'settings.policies'),
  holidays: check('Holidays', `${DELIVERY}#setting-holidays`, 'settings.policies'),
  'range-words': check('Words about your range', '/admin/site/home', 'content.edit'),
  'size-guide': check('Size guide', '/admin/size-guide', 'content.edit'),
  'legal-pages': check('Legal pages', '/admin/site/pages', 'content.edit'),
} satisfies Record<string, Item>

export type OpeningKey = keyof typeof OPENING_ITEMS
const KEYS = Object.keys(OPENING_ITEMS) as OpeningKey[]

export const openingItem = (key: OpeningKey): Item => OPENING_ITEMS[key]
export const isOpeningKey = (value: unknown): value is OpeningKey => typeof value === 'string' && Object.hasOwn(OPENING_ITEMS, value)

/** Who confirmed a line, or hid the list, and when. */
export interface Confirmation {
  by: string
  at: Date
}
export type Confirmations = Partial<Record<OpeningKey, Confirmation>>

/** The fields of Settings, Contact and legal that a line stands for, as their form names them (src/lib/site/settings-forms.ts). */
const FIELDS = {
  'legal-name': ['legalName'],
  'registered-office': ['registeredOffice'],
  gstin: ['gstin'],
  upi: ['upiPayee'],
  'care-phone': ['clientServices.phone'],
  'care-email': ['clientServices.email'],
  'care-hours': ['clientServices.hours'],
  grievance: ['grievanceOfficer.name', 'grievanceOfficer.email', 'grievanceOfficer.phone'],
} as const satisfies Partial<Record<OpeningKey, readonly string[]>>
type DetailKey = keyof typeof FIELDS

/**
 * What the shop started with in the fields of Settings, Contact and legal that hold an invented value,
 * by field, without those someone has confirmed: a field that still holds it is marked Sample there.
 */
export function sampleValues(starting: FlatForm, confirmed: Confirmations): Record<string, string> {
  const fields = (Object.keys(FIELDS) as DetailKey[]).filter((key) => !confirmed[key]).flatMap((key): readonly string[] => FIELDS[key])
  return Object.fromEntries(fields.flatMap((field) => (starting[field] ? [[field, starting[field]]] : [])))
}

export interface OpeningFacts {
  /** The fields of Settings, Contact and legal as they are saved, and as the shop started. */
  contact: FlatForm
  starting: FlatForm
  /** The starting offer and code, while customers can use them: "Any 2 shirts for ₹1,799", "WELCOME10". */
  offer: string | null
  code: string | null
  /** The sample orders and customers left ("4 orders and 2 customers"), or null. */
  samples: string | null
  /** The email addresses of the sample staff accounts that can still sign in. */
  sampleStaff: readonly string[]
  /** Products customers can see, products published (some may be in hidden categories) and drafts, whoever added them. */
  productsInShop: number
  productsPublished: number
  productDrafts: number
  /** Products of the starting catalogue that are in the shop as they came. */
  startingProducts: number
  /** Products in the shop shown by an illustration. */
  illustrated: number
  /** Products of the starting catalogue still on sale from a price nobody was charged. */
  startingSales: readonly { name: string; slug: string }[]
  /** Pictures on the site that came with the shop. */
  sitePictures: number
  /** The name written on the standard picture for shared links, once the shop has another; and whether the owner has chosen a picture. */
  nameOnSharePicture: string | null
  ownSharePicture: boolean
  /** Journal stories signed by the starting author, and that name. */
  signedStories: number
  startingAuthor: string
  /** Whether uploaded photographs have a place; null on a host that keeps files itself, where nothing is to be connected. */
  photographStorage: boolean | null
  emailsConnected: boolean
  paymentsLive: boolean
  /** The address that links in messages and search results use, and whether it is a domain of the shop's own. */
  address: string
  ownDomain: boolean
  taskScheduled: boolean
  /** An owner who forgets their password can still sign in. */
  secondWayIn: boolean
  confirmed: Confirmations
}

/** What keeps customers from the first product: none is added, none is published, or each one is in a hidden category. Undefined once they can see one. */
function firstProduct({ productsInShop, productsPublished, productDrafts }: OpeningFacts): { text: string; state?: string; href?: string } | undefined {
  if (productsInShop) return undefined
  if (productsPublished)
    return { text: 'Customers have nothing to buy yet, as your published products are in hidden categories. Show a category in the shop.', state: 'Hidden', href: '/admin/categories' }
  if (productDrafts) return { text: 'Customers have nothing to buy yet. Publish your first product once its details are complete.', state: 'Not published' }
  return { text: 'Customers have nothing to buy yet. Add your first product, and publish it once its details are complete.' }
}

const are = (n: number) => (n === 1 ? 'is' : 'are')
const them = (n: number) => (n === 1 ? 'it' : 'them')

/** A detail of the company is to do while one of its fields holds what the shop started with. */
const whileSample = (key: DetailKey, text: string) => ({ contact, starting }: OpeningFacts) => (FIELDS[key].some((field) => starting[field] && contact[field] === starting[field]) ? text : null)
const always = (text: string) => () => text

/** What to do about each line and why, in a sentence or two; null once the shop shows that it is done, undefined for a line that does not concern this shop. */
const TO_DO: Record<OpeningKey, (facts: OpeningFacts) => string | null | undefined> = {
  'legal-name': whileSample('legal-name', 'The registered name of your business. It is printed on invoices and in the terms of sale.'),
  'registered-office': whileSample('registered-office', 'Your registered address. It is shown on invoices, on product pages and in the footer.'),
  gstin: whileSample('gstin', 'Your GST registration number. An invoice is not valid without it, and its first two digits decide which GST each order is charged.'),
  cin: ({ contact }) => (contact.cin ? null : 'A registered company must show its Corporate Identity Number on its website and invoices.'),
  upi: whileSample('upi', 'UPI payments from customers go to this ID, so it must be yours.'),
  'care-phone': whileSample('care-phone', 'The number customers call. It is shown across the shop, in emails and on invoices.'),
  'care-email': whileSample('care-email', 'Customers write to this address, and their replies to the shop’s emails arrive there.'),
  'care-hours': whileSample('care-hours', 'When customers can call. The hours are shown with the telephone number.'),
  whatsapp: ({ contact, starting }) =>
    contact['whatsapp.on'] === 'on' && (contact['whatsapp.phone'] || contact['clientServices.phone']) === starting['clientServices.phone']
      ? 'Chats from the shop open with this number. If you do not use WhatsApp, choose Not offered.'
      : null,
  grievance: whileSample('grievance', 'The law requires an online shop to name a person who answers complaints, with an email address and a telephone number.'),

  'first-product': (facts) => firstProduct(facts)?.text,

  discounts: ({ offer, code }) => {
    const inUse = [...(offer ? [`the offer “${offer}”`] : []), ...(code ? [`the code ${code}`] : [])]
    return inUse.length ? `Customers can use ${listed(inUse, 'and')}. Change or pause what you do not wish to offer.` : null
  },
  'sample-orders': ({ samples }) => (samples ? `Clear the ${samples} supplied as samples, so that your sales figures and invoice numbers start with real orders.` : null),
  'sample-staff': ({ sampleStaff }) =>
    sampleStaff.length ? `The sample password of ${listed(sampleStaff, 'and')} is publicly known, so other people could sign in to the office with it. Add accounts for your own staff, then deactivate ${sampleStaff.length === 1 ? 'this one' : 'these'}.` : undefined,
  products: ({ startingProducts: n }) =>
    n ? `${countLabel(n, 'product')} in the shop ${are(n)} from the starting catalogue, with sample details. Replace ${them(n)} with your own, or check the details and confirm ${them(n)}.` : null,
  'product-photographs': ({ illustrated: n }) => (n ? `${countLabel(n, 'product')} in the shop ${are(n)} shown with illustrations. Upload photographs, so that customers see what they will receive.` : null),
  'starting-sale': ({ startingSales: sales }) =>
    sales.length
      ? `${pieceList(sales.map((product) => product.name))} ${sales.length === 1 ? 'shows' : 'show'} an earlier price that no customer was charged, which consumer law does not allow. Remove the sale price.`
      : undefined,
  'site-photographs': ({ sitePictures: n }) => (n ? `${countLabel(n, 'picture')} on the site came with the shop: illustrations, and photographs of other makers’ clothing. Replace ${them(n)} with your own.` : null),
  'share-picture': ({ nameOnSharePicture: name, ownSharePicture }) =>
    !name ? undefined : ownSharePicture ? null : `Links to the shop shared on WhatsApp and similar services show a picture with the name ${name}. Choose a photograph of your own.`,
  'journal-author': ({ signedStories: n, startingAuthor }) =>
    n ? `${countLabel(n, 'journal story', 'journal stories')} ${are(n)} signed by ${startingAuthor}, a sample name. Enter the name of your own author.` : null,

  storage: ({ photographStorage: connected }) =>
    connected === null ? undefined : connected ? null : 'Photographs cannot be uploaded until the shop has storage for them. Ask a developer to connect a Blob store with public access in the hosting settings, then deploy the shop again.',
  emails: ({ emailsConnected }) => (emailsConnected ? null : 'Order confirmations and sign-in codes are not sent until an email service is connected.'),
  payments: ({ paymentsLive }) => (paymentsLive ? null : 'Payments are in test mode, so no money is taken. Ask a developer to connect your payment provider.'),
  address: ({ ownDomain, address }) => (ownDomain ? null : `Links in emails and search results lead to ${address}. Ask a developer to connect your own domain and enter it as SITE_URL in the hosting settings.`),
  scheduled: ({ taskScheduled }) => (taskScheduled ? null : 'Each day it cancels unpaid orders, returns their items to stock, sends waiting emails and deletes personal data when the privacy policy says. Ask a developer to set CRON_SECRET in the hosting settings.'),
  'second-way-in': ({ secondWayIn }) => (secondWayIn ? null : 'An owner who forgets their password needs a recovery code, or another owner, to sign in again. Create the codes and keep them in a safe place.'),

  'invoice-number': always('Invoices are numbered in order, from 1 on 1 April. If you have already issued invoices this financial year, continue from your last number.'),
  gst: always('Ask your accountant to check the GST rates on clothing here, and the HSN code of each product. Both are printed on every invoice.'),
  maker: always('Product pages say that your company makes the clothing. If another company does, enter its name and address.'),
  fees: always('Customers are promised the delivery fees, the return window and the reply times entered here. Please check that you can keep them.'),
  couriers: always('Keep the couriers you use, and add the address of each one’s tracking page, so that customers can track an order.'),
  holidays: always('Enter the days when nothing is dispatched. They are left out of the delivery dates customers are given.'),
  'range-words': always('The home page, the About page, the FAQs, the journal, the introductions of collections and the description for search engines name the fabrics, styles and sizes of the starting range. Change what does not match the clothing you sell.'),
  'size-guide': always('Customers choose their size from these measurements. Ask whoever makes your clothing to check them.'),
  'legal-pages': always('Read the terms of sale, the privacy policy and the other legal pages, and ask a lawyer to check them with your company’s details in place. When every product has its own photographs, remove the sentence about illustrations from the terms of sale, and correct the one on the Credits page.'),
}

export interface OpeningLine extends Item {
  key: OpeningKey
  /** What to do and why; null once it is done. It may name an amount (Typeset sets it). */
  text: string | null
  done: boolean
  /** Who said so, for a line settled by hand. */
  confirmed: Confirmation | null
}

/** The list for this shop, in order. */
export function openingLines(facts: OpeningFacts): OpeningLine[] {
  return KEYS.flatMap((key): OpeningLine[] => {
    const toDo = TO_DO[key](facts)
    if (toDo === undefined) return []
    const item = openingItem(key)
    const confirmed = (toDo && item.confirm && facts.confirmed[key]) || null
    const text = confirmed ? null : toDo
    // Where it is done, and its state, when they depend on the shop.
    const own = key === 'starting-sale' ? { href: `/admin/products/${facts.startingSales[0]!.slug}` } : key === 'first-product' ? firstProduct(facts) : {}
    return [{ ...item, ...own, key, text, done: text === null, confirmed }]
  })
}

export const leftToDo = (lines: readonly OpeningLine[]): number => lines.filter((line) => !line.done).length
