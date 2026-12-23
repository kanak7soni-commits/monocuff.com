/**
 * What restoring an earlier version of the settings would change, in the words of the settings'
 * own screens ("Standard delivery fee", from "₹79" to "₹99"), shown before the owner restores it
 * (src/ui/admin/VersionHistory). Pure: the server reads the two versions, the unit tests share it.
 */

import { formatFullDate, hourLabel } from '@/lib/dates'
import { clothingRatesPhrase, type ClothingRates } from '@/lib/gst'
import { formatINR } from '@/lib/money'
import { PAY_METHOD_LABELS, type PayMethod } from '@/lib/pay-methods'
import { stateByCode } from '@/lib/states'
import { weekdaysPhrase } from '@/lib/working-days'
import { HOUSE_FACES } from '@/theme/faces'
import { colourName } from './appearance'
import { tokenFacts, withFacts, type FactValues } from './facts'
import { fieldsOf, MESSAGE_FIELD_NAMES, MESSAGE_KINDS, withDetailNames } from './messages'
import { NAMED_COLOURS } from './settings'
import { SOCIAL_SERVICES, type SocialService } from './social'
import { opensAtWords, type ShopMode } from './shop-status'
import { WORDING_PARTS, wordingLabel } from './wording'
import { SIZE_CHART_GARMENTS, SIZE_CHART_KEYS, type ExtraColumn } from './size-charts'

export interface Change {
  /** The setting, as its screen names it. */
  what: string
  /** Its value now, and in the version to restore; both null for a change that words cannot show (another photograph). */
  from: string | null
  to: string | null
}

type Read = (value: unknown) => string
type Row = Record<string, unknown>

/** How a part of a document is told: its name and how its value reads, or, for a list, each item's name and its own parts. */
type Told = { label: string; read: Read } | { label: string; item: (row: Row) => string; parts: Record<string, Told> }

const NONE = 'None'
const words: Read = (value) => (value === undefined || value === null || value === '' ? NONE : String(value))
const text = (label: string): Told => ({ label, read: words })
const onOff = (label: string): Told => ({ label, read: (v) => (v ? 'On' : 'Off') })
const money = (label: string): Told => ({ label, read: (v) => (v === null || v === undefined ? NONE : formatINR(Number(v))) })
const hour = (label: string): Told => ({ label, read: (v) => hourLabel(Number(v)) })
const days = (label: string): Told => ({ label, read: (v) => weekdaysPhrase(v as number[]) })
const day = (label: string): Told => ({ label, read: (v) => (v ? formatFullDate(new Date(`${String(v)}T06:30:00Z`)) : NONE) })
const percent = (label: string): Told => ({ label, read: (v) => (v === null || v === undefined ? NONE : `${Number(v)}%`) })
const plainList = (label: string): Told => ({ label, read: (v) => (Array.isArray(v) && v.length ? v.join(', ') : NONE) })
const choice = (label: string, options: Record<string, string>): Told => ({ label, read: (v) => options[String(v)] ?? words(v) })
/** A picture or a file: only whether there is one can be said. */
const file = (label: string): Told => ({ label, read: (v) => (v ? 'Uploaded' : NONE) })
const list = (label: string, item: (row: Row) => string, parts: Record<string, Told>): Told => ({ label, item, parts })

const MODES: Record<ShopMode, string> = { open: 'Open', paused: 'Not taking orders', closed: 'Closed' }
const SHOWS = { undefined: 'All screens', all: 'All screens', computers: 'Computers only', phones: 'Phones only', hidden: 'Hidden' }
const FACES = Object.fromEntries(HOUSE_FACES.map((face) => [face.key, face.label]))

const link: Record<string, Told> = { href: text('address'), show: choice('visibility', SHOWS) }
const linkName = (row: Row) => String(row.label)

const chartRow = (extra: readonly ExtraColumn[] | undefined): Record<string, Told> => ({
  chestIn: text('Indian size'),
  fitsChestCm: { label: 'fits chest', read: (v) => `${(v as number[]).join(' to ')} cm` },
  chestCm: { label: 'chest', read: (v) => `${String(v)} cm` },
  lengthCm: { label: 'length', read: (v) => `${String(v)} cm` },
  shoulderCm: { label: 'shoulder', read: (v) => `${String(v)} cm` },
  sleeveCm: { label: 'sleeve', read: (v) => `${String(v)} cm` },
  more: { label: extra?.length ? extra.map((column) => column.label.toLowerCase()).join(', ') : 'other measurements', read: (v) => (Array.isArray(v) && v.length ? v.join(', ') : NONE) },
})

const UNITS = { cm: 'Centimetres', in: 'Inches', none: 'No unit' }
/** A size's measurements in a chart the owner added: "98 to 102, 71.5". */
const chartValues: Read = (value) => (Array.isArray(value) && value.length ? value.map((one) => (Array.isArray(one) ? one.join(' to ') : String(one))).join(', ') : NONE)

/** The words of a message as the history shows them: each detail by its name, and the original words where the owner has none. */
const messageWords: Read = (value) => (typeof value === 'string' ? withDetailNames(value) : 'Original wording')
/** A setting that follows the shop's own while it is blank. */
const followed = (label: string, follows: string): Told => ({ label, read: (value) => (value ? String(value) : follows) })

/** Every part of the documents whose versions are compared, by its path; the unit test holds each document to this list. */
export const TOLD = {
  'settings.store': {
    name: text('Store name'),
    wordmark: text('Wordmark'),
    logo: file('Logo'),
    logoDark: file('Logo for dark backgrounds'),
    icon: file('Icon'),
    sharePicture: file('Picture for shared links'),
    officeName: text('Office name'),
    titleLine: text('Title after the store name'),
    description: text('Description'),
    'oneSide.titleLine.men': text('Replacement title'),
    'oneSide.titleLine.women': text('Replacement title for women'),
    'oneSide.description.men': text('Replacement description'),
    'oneSide.description.women': text('Replacement description for women'),
    'verification.google': text('Google verification code'),
    'verification.meta': text('Meta verification code'),
    season: text('Season'),
  },
  'settings.contact': {
    'clientServices.phone': text('Telephone'),
    'clientServices.email': text('Email address'),
    'clientServices.hours': text('Opening hours'),
    'whatsapp.on': onOff('WhatsApp'),
    'whatsapp.phone': text('WhatsApp number'),
    legalName: text('Legal name'),
    registeredOffice: text('Registered office'),
    'parcels.address': text('Address for parcels and returns'),
    'parcels.phone': text('Telephone for parcels and returns'),
    gstin: text('GSTIN'),
    cin: text('CIN'),
    'maker.name': text('Manufacturer'),
    'maker.address': text('Manufacturer’s address'),
    upiPayee: text('UPI ID for payments'),
    'invoice.prefix': text('Invoice number prefix'),
    'invoice.pan': text('PAN'),
    'invoice.signatory': text('Authorised signatory'),
    'invoice.note': text('Note on invoices'),
    packingNote: text('Note on packing slips'),
    'clothingGst.from': day('GST on clothing: in force from'),
    'clothingGst.limit': money('GST on clothing: price limit'),
    'clothingGst.lowRate': percent('GST on clothing: up to the limit'),
    'clothingGst.highRate': percent('GST on clothing: above the limit'),
    'clothingGst.next': { label: 'GST on clothing: next change', read: nextRatesWords },
    'grievanceOfficer.name': text('Grievance Officer’s name'),
    'grievanceOfficer.email': text('Grievance Officer’s email address'),
    'grievanceOfficer.phone': text('Grievance Officer’s telephone'),
  },
  'settings.policies': {
    payMethods: {
      label: 'Payment methods',
      read: (v) =>
        (v as { method: PayMethod; on: boolean }[])
          .filter((way) => way.on)
          .map((way) => PAY_METHOD_LABELS[way.method])
          .join(', ') || NONE,
    },
    returnDays: text('Days to return'),
    returnFee: money('Return fee'),
    returnsBy: choice('How items are returned', { pickup: 'Doorstep pickup', customer: 'The customer sends the parcel' }),
    firstPickupDay: text('First pickup day, in working days'),
    packing: text('Packing instructions'),
    exchangesOn: onOff('Exchanges'),
    customerCancelOn: onOff('Customers can cancel online'),
    exchangeHandover: choice('Delivery of the new size', { pickup: 'At the pickup', after: 'Sent afterwards' }),
    saleReturns: choice('Returns of Sale items', { policy: 'Like other items', exchange: 'Exchange only', none: 'Not returnable' }),
    percentOffShown: onOff('Percentage off beside sale prices'),
    returnReasons: list('Reasons for a return', (row) => String(row.words), { on: onOff('offered'), fault: onOff('our fault') }),
    freeDeliveryFrom: money('Free standard delivery from'),
    standardFee: money('Standard delivery fee'),
    remoteFee: money('Fee for remote areas'),
    expressOn: onOff('Express delivery'),
    expressFee: money('Express delivery fee'),
    expressFreeFrom: money('Free express delivery from'),
    expressCutoffHour: hour('Express cut-off time'),
    upiMaxPerTransaction: money('Maximum UPI payment'),
    codMaxOrder: money('Maximum cash on delivery order'),
    codMinOrder: money('Minimum cash on delivery order'),
    codExcludedPins: plainList('PIN codes without cash on delivery'),
    codFee: money('Cash on delivery fee'),
    codCheck: choice('Confirm before packing', { none: 'No', first: 'First orders only', all: 'All orders' }),
    holdMinutes: text('Time to pay online, in minutes'),
    minOrder: money('Minimum order value'),
    maxPerItem: text('Maximum quantity of one item'),
    maxItems: text('Maximum items in an order'),
    lowStockShown: onOff('Low stock for customers'),
    lowStockSize: text('Low stock in a size'),
    lowStockProduct: text('Low stock in a product'),
    officeLowStock: text('Low stock for staff'),
    notifyOn: onOff('Notify me'),
    deliveryNotesOn: onOff('Delivery instructions'),
    newsletterTickOn: onOff('Newsletter at checkout'),
    gstinOn: onOff('GSTIN for business invoices'),
    guestOn: onOff('Ordering without an account'),
    reviewsOn: onOff('Ratings and reviews'),
    'promises.returnCheckDays': text('Days to check a return'),
    'promises.refundWindow': text('Refund time to cards and banks'),
    'promises.fastRefundWindow': text('Refund time to UPI'),
    'promises.whatsappReply': text('WhatsApp reply time'),
    'promises.pickupHours': text('Pickup hours'),
    'promises.emailReply': text('Email reply time'),
    'promises.selfShipCap': money('Courier charge reimbursed'),
    'promises.damageReportHours': text('Hours to report damage'),
    'promises.faultMonths': text('Months defects are covered'),
    'promises.deliveryAttempts': text('Delivery attempts'),
    'promises.accessibilityReplyDays': text('Days to reply about accessibility'),
    'promises.inactiveAccountYears': text('Years before an inactive account is deleted'),
  },
  'settings.delivery': {
    dispatchDays: days('Orders are dispatched on'),
    courierDays: days('The courier delivers and collects on'),
    prepareDays: text('Days to prepare an order'),
    dispatchCutoffHour: hour('Same-day cut-off time'),
    holidays: list('Holidays', (row) => String(row.name), { from: day('first day'), to: day('last day') }),
    'standardDays.metro': text('Days to the express cities'),
    'standardDays.sameState': text('Days within the home state'),
    'standardDays.rest': text('Days to the rest of India'),
    'standardDays.remote': text('Days to remote areas'),
    expressPrefixes: plainList('PIN codes for express delivery'),
    expressCities: text('Express cities'),
    remotePrefixes: plainList('PIN codes of remote areas'),
    notServed: plainList('PIN codes not served'),
    notServedMessage: text('Message for PIN codes not served'),
    pinCodes: list('PIN codes added', (row) => String(row.pin), { town: text('town or city'), state: { label: 'state', read: (v) => stateByCode(String(v))?.name ?? words(v) } }),
    couriers: list('Couriers', (row) => String(row.name), { trackingUrl: text('tracking address'), on: onOff('offered') }),
    deliveryCode: choice('Delivery code', { none: 'Not used', courier: 'Provided by the courier', shop: 'Provided by the shop' }),
  },
  'settings.status': {
    mode: choice('The shop is', MODES),
    heading: text('Heading of the closed page'),
    message: text('Message'),
    startsAt: { label: 'From', read: (v) => (v ? opensAtWords(String(v)) : NONE) },
    opensAt: { label: 'Opens again on', read: (v) => (v ? opensAtWords(String(v)) : NONE) },
  },
  'settings.announcement': {
    on: onOff('Usual announcement'),
    text: text('Usual announcement: full text'),
    shortText: text('Usual announcement: short text for phones'),
    'link.label': text('Usual announcement: link text'),
    'link.href': text('Usual announcement: link address'),
    'days.on': onOff('Announcement for certain days'),
    'days.text': text('For certain days: full text'),
    'days.shortText': text('For certain days: short text for phones'),
    'days.link.label': text('For certain days: link text'),
    'days.link.href': text('For certain days: link address'),
    'days.from': day('For certain days: first day'),
    'days.until': day('For certain days: last day'),
    checkout: onOff('Show at checkout'),
  },
  'settings.menus': {
    'nav.men': list('Menu', linkName, { ...link, emphasis: { label: 'sale colour', read: (v) => (v === 'sale' ? 'On' : 'Off') }, panel: { label: 'panel', read: panelWords } }),
    menuLinks: list('Phone menu links', linkName, link),
    itemCounts: onOff('Number of items'),
    popularSearches: list('Popular searches', linkName, { query: text('search term') }),
    social: list('Social media pages', (row) => (row.service === 'other' ? String(row.name) : SOCIAL_SERVICES[row.service as SocialService]), { href: text('address') }),
    'footer.newsletter.on': onOff('Newsletter'),
    'footer.newsletter.title': text('Newsletter heading'),
    'footer.newsletter.text': text('Newsletter text'),
    'footer.columns': list('Footer columns', (row) => String(row.title), { links: list('links', linkName, link) }),
    'footer.acceptedPayments': plainList('Payment methods in the footer'),
    'footer.acceptedPaymentsSentence': text('Payment methods text'),
    'footer.regionLine': text('Delivery and price note'),
  },
  'settings.words': {
    ...Object.fromEntries(WORDING_PARTS.flatMap(({ key, title, fields }) => fields.map(({ name, label }) => [`${key}.${name}`, text(wordingLabel(title, label))]))),
    'notFound.links': list('Page not found: links', linkName, { href: text('address') }),
    'signIn.benefits': plainList('Sign in: benefits of an account'),
  },
  'settings.appearance': {
    ...Object.fromEntries(NAMED_COLOURS.map((key) => [`colours.${key}`, text(colourName(key))])),
    houseFace: choice('Heading font', FACES),
    wordmarkTracking: text('Wordmark letter spacing'),
  },
  'fabrics.index': {
    shown: { label: 'Fabrics section', read: (v) => (v ? 'Shown' : 'Hidden') },
    title: text('Title'),
    intro: text('Introduction'),
    closing: text('Closing line'),
    description: text('Description for search engines'),
  },
  messages: {
    ...Object.fromEntries(
      MESSAGE_KINDS.flatMap((kind): [string, Told][] => [
        ...(kind.always === null ? [[`kinds.${kind.key}.off`, { label: kind.label, read: (off) => (off ? 'Off' : 'On') }] satisfies [string, Told]] : []),
        ...fieldsOf(kind.key).map((field): [string, Told] => [`kinds.${kind.key}.${field}`, { label: `${kind.label}: ${MESSAGE_FIELD_NAMES[field]}`, read: messageWords }]),
      ]),
    ),
    signOff: { label: 'Closing words of every email', read: messageWords },
    senderName: followed('Sender’s name', 'The store name'),
    replyTo: followed('Reply address', 'The customer care email address'),
    footer: { label: 'Line at the foot of every email', read: messageWords },
  },
  'size-charts': {
    ...Object.fromEntries(SIZE_CHART_KEYS.map((key) => [key, list(`${SIZE_CHART_GARMENTS[key]} sizes`, (row) => String(row.size), chartRow(undefined))])),
    ...Object.fromEntries(SIZE_CHART_KEYS.map((key) => [`extra.${key}`, list(`${SIZE_CHART_GARMENTS[key]} measurements added`, linkName, { unit: choice('unit', UNITS) })])),
    added: list('Size charts added', (row) => String(row.name), {
      drawing: { label: 'drawing', read: (v) => (v === 'shirt' ? 'Shirt' : NONE) },
      columns: list('measurements', linkName, { unit: choice('unit', UNITS) }),
      sizes: list('sizes', (row) => String(row.size), { values: { label: 'measurements', read: chartValues } }),
      note: text('how to measure'),
    }),
  },
} as const satisfies Record<string, Record<string, Told>>

export type ComparedKey = keyof typeof TOLD

/** Whether a document's versions can be compared in words (the settings, the Fabrics page and the size charts; pages, stories and the home page have View). */
export function isCompared(key: string): key is ComparedKey {
  return Object.hasOwn(TOLD, key)
}

/** "1 April 2027: 5% where the value of a piece before tax is ₹2,500 or less, and 18% where it is higher". */
function nextRatesWords(value: unknown): string {
  const next = value as ClothingRates | null | undefined
  return next ? `${formatFullDate(new Date(`${next.from}T06:30:00Z`))}: ${clothingRatesPhrase(next)}` : NONE
}

function panelWords(value: unknown): string {
  const panel = value as { kind?: string; slug?: string; text?: string } | undefined
  if (!panel || panel.kind === 'auto') return 'Automatic'
  if (panel.kind === 'none') return NONE
  return panel.kind === 'product' ? `Product: ${panel.slug}` : `Photograph: ${panel.text}`
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const at = (value: unknown, path: string) => path.split('.').reduce<unknown>((part, key) => (part && typeof part === 'object' ? (part as Row)[key] : undefined), value)

function compare(told: Record<string, Told>, now: unknown, then: unknown, name: (label: string) => string, out: Change[]) {
  for (const [path, part] of Object.entries(told)) {
    const [from, to] = [at(now, path), at(then, path)]
    if (same(from, to)) continue
    const what = name(part.label)
    if ('read' in part) {
      const [a, b] = [part.read(from), part.read(to)]
      out.push(a === b ? { what, from: null, to: null } : { what, from: a, to: b })
      continue
    }
    const [rowsNow, rowsThen] = [from, to].map((rows) => (Array.isArray(rows) ? (rows as Row[]) : []))
    const names = (rows: Row[]) => rows.map(part.item).join(', ') || NONE
    const count = out.length
    if (names(rowsNow!) !== names(rowsThen!)) out.push({ what, from: names(rowsNow!), to: names(rowsThen!) })
    // The items in both, by name: what else about them differs.
    const used = new Set<Row>()
    for (const row of rowsThen!) {
      const twin = rowsNow!.find((other) => part.item(other) === part.item(row) && !used.has(other))
      if (!twin) continue
      used.add(twin)
      compare(part.parts, twin, row, (label) => `${what}, ${part.item(row)}: ${label}`, out)
    }
    if (out.length === count) out.push({ what, from: null, to: null })
  }
}

/** What would change in the shop if `then` replaced `now`, in the order of the screen; words with the facts in them as customers read them. */
export function changesBetween(key: ComparedKey, now: unknown, then: unknown, facts: FactValues = tokenFacts): Change[] {
  const out: Change[] = []
  compare(TOLD[key], now, then, (label) => label, out)
  return out.map((change) => {
    if (change.from === null || change.to === null) return change
    const [from, to] = [withFacts(change.from, facts), withFacts(change.to, facts)]
    // The same words, once stated by a fact and once typed.
    return from === to ? { ...change, from: null, to: null } : { ...change, from, to }
  })
}
