/**
 * The store's settings, as the office edits them and the shop reads them (getSettings() in
 * src/server/site): one document per group, each published as soon as it is saved. The starting
 * values come from src/theme/store.ts and src/content/facts.ts (./starting-settings.ts). Amounts are
 * paise; the office's forms take rupees.
 *
 * Pure: the office's forms, the server and the unit tests share these schemas.
 */

import { z } from 'zod'
import { STATES } from '@/lib/states'
import { oneSide, scopeOf } from '@/lib/sides'
import { HOUSE_FACES, type HouseFaceKey } from '@/theme/faces'
import { store } from '@/theme/store'
import { ALL_PAY_METHODS, offeredMethods, PAY_METHODS } from '@/lib/pay-methods'
import { OWN_DELIVERY, TRACKING_PLACE, type Courier } from '@/lib/courier'
import { MONDAY_TO_SATURDAY } from '@/lib/working-days'
import { SHOP_MODES } from './shop-status'
import { count, hexSchema, hrefSchema, line, linkKind, linkSchema, paise, prose } from './fields'

/* ───────────────────────── Store details ───────────────────────── */

/**
 * "Wording for one side" (spec SIDES.md §12.2): the words shown instead while the shop sells only
 * women's or only men's clothing. A version left empty keeps the main words.
 */
function oneSideWording(what: string, max: number) {
  const version = () =>
    z
      .string()
      .trim()
      .max(max, `Keep the replacement text for ${what} to ${max} characters.`)
      .refine((value) => !/[\r\n]/.test(value), `Keep the replacement text for ${what} on one line.`)
      .optional()
  return z.object({ women: version(), men: version() }).optional()
}

export const storeSettingsSchema = z.object({
  /** As customers read it ("About …", the browser tab, messages). */
  name: line('the store name', 40),
  /** The name as the header and footer write it: drawn while it is the word the store's drawing spells (src/theme/logo.ts), otherwise set as text. */
  wordmark: line('the wordmark', 24),
  /** For search engines and link previews when a page has none of its own. */
  description: line('the description for search engines', 160, { min: 50 }),
  /** The browser tab on a page without a title of its own reads the name, a colon and these words. */
  titleLine: line('the title after the store name', 80).default(store.titleLine),
  /** The description and the title's words while one side of the shop is closed (SIDES.md §12.4). */
  oneSide: z
    .object({
      description: oneSideWording('the description', 160),
      titleLine: oneSideWording('the title after the store name', 80),
    })
    .default({}),
  /** The season named on the home pages, New in and the collections ("Winter 2026"). */
  season: line('the season', 30),
  /** The office's name, in its header and the browser tab. */
  officeName: line('the office name', 40),
})
export type StoreSettings = z.output<typeof storeSettingsSchema>

/**
 * The store's description (search engines, link previews, structured data) and the browser tab's
 * title on pages without one of their own, in the wording for the sides open now.
 */
export function storeWording(settings: Pick<SiteSettings, 'store' | 'sides'>): { description: string; title: string } {
  const { state } = scopeOf(settings.sides)
  const s = settings.store
  return {
    description: oneSide(s.description, s.oneSide.description, state),
    title: `${s.name}: ${oneSide(s.titleLine, s.oneSide.titleLine, state)}`,
  }
}

/* ───────────────────────── Contact and legal ───────────────────────── */

const phoneSchema = z
  .string({ error: 'Enter the telephone number.' })
  .trim()
  .regex(/^\+91[\d ]{10,14}$/, 'Enter the number with +91, as customers dial it, for example +91 22 4000 1234.')
  .refine((value) => value.replace(/\D/g, '').length === 12, 'Enter the number with +91 and ten digits.')

const emailSchema = z.string({ error: 'Enter the email address.' }).trim().toLowerCase().pipe(z.email('Enter an email address such as care@example.in.'))

/** GSTIN: 2-digit state code, PAN, entity number, Z, check character. */
export const GSTIN = /^(\d{2})[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/

/*
 * Stitchford has no atelier to visit (STITCHFORD.md §8): the atelier's name and addresses are gone, and
 * a contact document stored with them still parses (a plain object drops the keys it no longer has)
 * and is saved again without them. Returns sent by courier go to the registered office.
 */
export const contactSettingsSchema = z.object({
  legalName: line('the legal name', 120),
  registeredOffice: line('the registered office', 200),
  gstin: z
    .string({ error: 'Enter the GSTIN.' })
    .trim()
    .toUpperCase()
    .regex(GSTIN, 'Enter the 15-character GSTIN, for example 27ABCDE1234F1Z5.')
    .refine((value) => STATES.some((s) => s.code === value.slice(0, 2)), 'The first two digits of the GSTIN must be a state’s GST code.'),
  /** The UPI ID payments are made to (shown in the UPI QR code). */
  upiPayee: z
    .string({ error: 'Enter the UPI ID.' })
    .trim()
    .regex(/^[\w.-]{2,64}@[a-z][a-z0-9.-]{1,40}$/i, 'Enter a UPI ID such as yourstore@icici.'),
  /** Customer care (the key keeps its first name, so stored documents still parse). */
  clientServices: z.object({
    phone: phoneSchema,
    email: emailSchema,
    /** "Monday to Saturday, 10 am to 7 pm IST" */
    hours: line('the opening hours', 80),
  }),
  grievanceOfficer: z.object({
    name: line('the Grievance Officer’s name', 80),
    email: emailSchema,
    phone: phoneSchema,
  }),
})
export type ContactSettings = z.output<typeof contactSettingsSchema>

/** "+91 22 4000 1234" → "tel:+912240001234" */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`
}

/** "+91 22 4000 1234" → "https://wa.me/912240001234" */
export function whatsappHref(phone: string): string {
  return `https://wa.me/${phone.replace(/\D/g, '')}`
}

/** The seller's GST state code from the GSTIN ("27" for Maharashtra): CGST + SGST within it, IGST elsewhere. */
export function sellerStateCode(gstin: string): string {
  return gstin.slice(0, 2)
}

/** The state named by a GSTIN ("Maharashtra"), or null. */
export function sellerStateName(gstin: string): string | null {
  return STATES.find((s) => s.code === sellerStateCode(gstin))?.name ?? null
}

/* ───────────────────────── Policies and service promises ───────────────────────── */

/** A time in working days, ending with its longest number: "5 to 7 working days", "3 working days". */
const workingDays = (what: string, example: string) =>
  line(what, 40).refine((value) => /(\d+) working days?$/.test(value), `End ${what} with a number of working days, for example ${example}.`)

/*
 * The policies and promises are plain objects: a key they no longer have is dropped when a stored
 * document is read, so a document saved before a setting was taken out (the EMI terms, the gift
 * note's length, the smallest gift card and how long one lasts: STITCHFORD.md §5; the alteration
 * window, the alteration time, the length of a fitting and the careers address, as Stitchford offers
 * no alterations, fittings or repairs and has no careers page: §8) still parses, keeps its other
 * values and is saved again without it.
 */
export const promisesSchema = z.object({
  returnCheckDays: count('the days to check a return', 1, 30),
  /** "5 to 7 working days": refunds are dated by its last number (src/lib/refunds.ts windowDays). */
  refundWindow: workingDays('the refund time to cards and banks', '5 to 7 working days'),
  /** "3 working days" */
  fastRefundWindow: workingDays('the refund time to UPI', '3 working days'),
  /** "within the hour during opening times" */
  whatsappReply: line('the WhatsApp reply time', 80),
  /** "between 10 am and 6 pm" */
  pickupHours: line('the pickup hours', 60),
  /** "within one working day" */
  emailReply: line('the email reply time', 60),
  /** Courier charge reimbursed for a self-shipped return, in paise. */
  selfShipCap: paise('the courier charge reimbursed', 10_000),
  damageReportHours: count('the hours to report damage', 1, 720),
  /** A fault in the making within this many months of delivery: the item is replaced or refunded. */
  faultMonths: count('the months defects are covered', 1, 120),
  deliveryAttempts: count('the delivery attempts', 1, 10),
  accessibilityReplyDays: count('the days to reply about accessibility', 1, 30),
  inactiveAccountYears: count('the years before an inactive account is deleted', 1, 10),
})
export type Promises = z.output<typeof promisesSchema>

/*
 * The money rules (STITCHFORD.md §5). Every amount is in paise and includes GST. The fees, the
 * free-delivery threshold, the express switch, the ways to pay, cash on delivery's other rules, the time
 * items are held, the limits of an order, the stock rules and checkout's optional parts came after the first stored documents, so a
 * document saved before them reads them as their starting values (src/theme/store.ts, or what the shop did without them) and is saved
 * again with them. Only a key missing altogether is filled in, as it is in such a document: a field
 * the office's form sends empty arrives as the key with no value, and is refused under its own name
 * ("Enter the standard delivery fee in rupees."), never quietly saved as the starting amount. A zod
 * default would fill both.
 */
const POLICIES_ADDED_LATER = {
  freeDeliveryFrom: store.policies.freeDeliveryFrom,
  standardFee: store.policies.standardFee,
  expressOn: store.policies.expressOn,
  codFee: store.policies.codFee,
  payMethods: ALL_PAY_METHODS,
  codMinOrder: 0,
  codExcludedPins: [] as string[],
  holdMinutes: 15,
  remoteFee: null,
  expressFreeFrom: null,
  minOrder: 0,
  maxPerItem: 5,
  maxItems: null,
  lowStockShown: true,
  lowStockSize: 2,
  lowStockProduct: 3,
  officeLowStock: 3,
  notifyOn: true,
  deliveryNotesOn: false,
  newsletterTickOn: true,
  gstinOn: true,
  guestOn: true,
} as const

/** A stored document with the keys added after it was saved, at their starting values. */
function withMissing(value: unknown, added: Readonly<Record<string, unknown>>): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const missing = Object.entries(added).filter(([key]) => !Object.hasOwn(value, key))
  return missing.length ? { ...Object.fromEntries(missing), ...value } : value
}

/** PIN codes in full, or their first digits, wherever a list of them is kept. */
const pinList = (max = 300) =>
  z
    .array(z.string().trim().regex(/^[1-9]\d{0,5}$/, 'Enter each PIN code in full, or its first digits, for example 400 or 400050.'))
    .max(max, `Enter up to ${max} PIN codes.`)
    .refine((values) => new Set(values).size === values.length, 'Enter each PIN code only once.')

const onOff = (what: string) => z.boolean({ error: `Choose whether ${what}.` })

export const policiesSettingsSchema = z.preprocess(
  (value) => withMissing(value, POLICIES_ADDED_LATER),
  z.object({
    returnDays: count('the days to return', 7, 365),
    /** Standard delivery is free when the goods, after any discount, come to this or more (₹0: always free). */
    freeDeliveryFrom: paise('the order value for free delivery', 1_00_000),
    /** Standard delivery below that amount. */
    standardFee: paise('the standard delivery fee', 1_000),
    /** Charged in its place, below the same amount, to the remote PIN codes of Settings, Delivery; null charges the same everywhere. */
    remoteFee: paise('the remote delivery fee', 5_000).nullable(),
    /** Next-day express delivery is offered (to the PIN codes of Settings, Delivery) only while this is on. */
    expressOn: z.boolean({ error: 'Choose whether express delivery is offered.' }),
    expressFee: paise('the express delivery fee', 10_000),
    /** Express delivery is free when the goods, after any discount, come to this or more; null always charges its fee. */
    expressFreeFrom: paise('the order value for free express delivery', 5_00_000).nullable(),
    /** Express orders placed before this hour (24-hour clock, IST) go out the same day. */
    expressCutoffHour: count('the express cut-off time', 8, 20),
    /** The ways to pay, each on or off, in the order customers see them (src/lib/pay-methods.ts). */
    payMethods: z
      .array(z.object({ method: z.enum(PAY_METHODS), on: z.boolean() }))
      .refine((ways) => PAY_METHODS.every((m) => ways.filter((w) => w.method === m).length === 1), 'Choose whether each payment method is offered.')
      .refine((ways) => ways.some((w) => w.on), 'Turn on at least one payment method.'),
    upiMaxPerTransaction: paise('the maximum UPI payment', 5_00_000),
    /** Cash on delivery for orders up to this: the goods after any discount and the delivery, not its own fee. */
    codMaxOrder: paise('the maximum cash on delivery order', 5_00_000),
    /** The smallest order it is offered on, compared in the same way (₹0: any order). */
    codMinOrder: paise('the minimum cash on delivery order', 5_00_000),
    /** PIN codes, or their first digits, where cash on delivery is not offered. */
    codExcludedPins: pinList(),
    /** Added to an order paid in cash on delivery. */
    codFee: paise('the cash on delivery fee', 1_000),
    /** How long an order waiting for its payment keeps its items. */
    holdMinutes: count('the time to reserve items', 10, 60),
    /** The smallest order: the goods after any discount (₹0: any order). */
    minOrder: paise('the minimum order value', 5_00_000),
    /** The most of one size and colour in an order, and of all items together (null: no limit). */
    maxPerItem: count('the maximum quantity of one item', 1, 20),
    maxItems: count('the maximum number of items in an order', 1, 500).nullable(),
    /** "Only 2 left" for customers: from how many left in a size and in a whole product, or never. */
    lowStockShown: onOff('customers see when stock is low'),
    lowStockSize: count('the low stock number for a size', 1, 20),
    lowStockProduct: count('the low stock number for a product', 1, 50),
    /** The office's own Low stock lists, for each size. */
    officeLowStock: count('the low stock number for the office', 1, 100),
    /** Notify me on sold-out sizes. */
    notifyOn: onOff('Notify me is offered'),
    /** Checkout's optional parts. */
    deliveryNotesOn: onOff('customers can add delivery instructions'),
    newsletterTickOn: onOff('the newsletter is offered at checkout'),
    gstinOn: onOff('customers can add a GSTIN'),
    guestOn: onOff('customers can order without signing in'),
    promises: promisesSchema,
  })
  .superRefine((value, ctx) => {
    if (value.remoteFee === 0) ctx.addIssue({ code: 'custom', path: ['remoteFee'], message: 'Enter a fee of ₹1 or more, or leave the field empty to charge the standard fee.' })
    if (value.remoteFee && (value.standardFee === 0 || value.freeDeliveryFrom === 0)) {
      ctx.addIssue({ code: 'custom', path: ['remoteFee'], message: 'Standard delivery is now free on every order. Leave this empty, or enter a standard delivery fee and an order value for free delivery first.' })
    }
    if (value.payMethods.some((w) => w.on) && !offeredMethods(value).length) {
      ctx.addIssue({ code: 'custom', path: ['payMethods'], message: 'Turn on another payment method. UPI and cash on delivery are not offered while their maximum is ₹0.' })
    }
    if (value.codMaxOrder > 0 && value.codMinOrder > value.codMaxOrder) {
      ctx.addIssue({ code: 'custom', path: ['codMinOrder'], message: 'Enter an amount no higher than the maximum cash on delivery order.' })
    }
  }),
)
export type PoliciesSettings = z.output<typeof policiesSettingsSchema>

/* ───────────────────────── Delivery ───────────────────────── */

const prefixes = (what: string, min: number) =>
  z
    .array(z.string().trim().regex(/^\d{2,6}$/, 'Enter each PIN code prefix as 2 to 6 digits.'))
    .min(min, `Enter at least ${min} PIN code prefix for ${what}.`)
    .max(80, `Enter up to 80 PIN code prefixes for ${what}.`)
    .refine((values) => new Set(values).size === values.length, 'Enter each PIN code prefix only once.')

/** The couriers a shop starts with after its own: the ones the office always offered. */
const OTHER_COURIERS = ['Blue Dart', 'Delhivery', 'DTDC', 'India Post']

/** The starting list: the usual courier first, then the others, without tracking addresses. */
export function startingCouriers(usual: string): Courier[] {
  return [...new Set([usual, ...OTHER_COURIERS])].map((name) => ({ name, trackingUrl: '', on: true }))
}

const courierSchema = z.object({
  name: line('the courier’s name', 40).refine((name) => name.toLowerCase() !== OWN_DELIVERY.toLowerCase(), 'Own delivery is always offered when an order is dispatched. Enter a courier’s name.'),
  trackingUrl: z
    .string()
    .trim()
    .max(300, 'Keep the tracking address to 300 characters.')
    .refine((url) => !url || linkKind(url.replaceAll(TRACKING_PLACE, '1')) === 'https', `Enter a full address that starts with https://, with ${TRACKING_PLACE} where the tracking number goes, or leave the field empty.`),
  on: z.boolean(),
})

/** The delivery code asked for at the door: not used, the courier's own (typed when an order is dispatched), or made by the shop. */
export const DELIVERY_CODES = ['none', 'courier', 'shop'] as const
export type DeliveryCodeKind = (typeof DELIVERY_CODES)[number]

const weekdays = (what: string) =>
  z
    .array(z.number().int().min(0).max(6))
    .min(1, `Choose at least one day for ${what}.`)
    .refine((days) => new Set(days).size === days.length, 'Choose each day only once.')

/** "2027-01-26", a day of the calendar. */
const isDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value)

/** A holiday lasts 60 days at most, so there is always a next working day to promise. */
const LONGEST_HOLIDAY = 60

/** One day long when its last day is left blank. */
const holidaySchema = z
  .object({ name: line('the holiday’s name', 60), from: z.string().refine(isDay, 'Enter the first day.'), to: z.string() })
  .transform((holiday) => ({ ...holiday, to: holiday.to || holiday.from }))
  .superRefine((holiday, ctx) => {
    const length = (Date.parse(holiday.to) - Date.parse(holiday.from)) / 86_400_000
    if (!isDay(holiday.to)) ctx.addIssue({ code: 'custom', path: ['to'], message: 'Enter the last day, or leave the field empty.' })
    else if (length < 0) ctx.addIssue({ code: 'custom', path: ['to'], message: 'Enter a last day on or after the first day.' })
    else if (length >= LONGEST_HOLIDAY) ctx.addIssue({ code: 'custom', path: ['to'], message: `Keep a holiday to ${LONGEST_HOLIDAY} days. To close for longer, use Settings, Shop status.` })
  })

/** What was added to the Delivery document after the first ones were stored, as the shop worked before. */
const DELIVERY_ADDED_LATER = {
  dispatchDays: MONDAY_TO_SATURDAY,
  courierDays: MONDAY_TO_SATURDAY,
  holidays: [] as { name: string; from: string; to: string }[],
  prepareDays: 1,
  dispatchCutoffHour: 12,
  notServed: [] as string[],
  notServedMessage: 'We do not currently deliver to this PIN code.',
  pinCodes: [] as { pin: string; town: string; state: string }[],
  deliveryCode: 'shop',
} as const

/** A stored Delivery document as it is now: one that named a single courier (`carrier`) gets the list, with that one first. */
function deliveryNow(value: unknown): unknown {
  const filled = withMissing(value, DELIVERY_ADDED_LATER)
  if (!filled || typeof filled !== 'object' || Object.hasOwn(filled, 'couriers')) return filled
  const { carrier } = filled as { carrier?: unknown }
  return typeof carrier === 'string' ? { ...filled, couriers: startingCouriers(carrier.trim()) } : filled
}

export const deliverySettingsSchema = z.preprocess(
  deliveryNow,
  z.object({
    /** PIN code prefixes where next-day express delivery is offered. */
    expressPrefixes: prefixes('express delivery', 1),
    /** The cities those prefixes cover, as the pages say it ("Mumbai, Delhi NCR and Bengaluru"). */
    expressCities: line('the express cities', 120),
    /** Working days from dispatch for standard delivery. */
    standardDays: z.object({
      metro: count('the days to the express cities', 1, 15),
      sameState: count('the days within the home state', 1, 15),
      rest: count('the days to the rest of India', 1, 20),
      remote: count('the days to remote areas', 1, 30),
    }),
    /** Prefixes treated as remote (North East, Jammu and Kashmir, Ladakh, the islands). */
    remotePrefixes: prefixes('remote areas', 0),

    /* Working days (src/lib/working-days.ts). */

    /** The weekdays orders are dispatched, and those the courier delivers and collects (0 is Sunday). */
    dispatchDays: weekdays('dispatch'),
    courierDays: weekdays('delivery'),
    /** Days on which nothing is dispatched, delivered or collected. */
    holidays: z.array(holidaySchema).max(60, 'Keep the list to 60 holidays. Remove those that have passed.'),
    /** Working days from a standard order to its dispatch; with 0, the same day when placed before the cut-off hour (IST). */
    prepareDays: count('the days to prepare an order', 0, 10),
    dispatchCutoffHour: count('the cut-off time for same-day dispatch', 8, 20),

    /* Where the shop delivers. */

    /** PIN codes, or their first digits, the shop does not deliver to, and what customers read there. */
    notServed: pinList(),
    notServedMessage: line('the message for these PIN codes', 160, { min: 10 }),
    /** PIN codes added to the country's table, or corrected, read before it (src/server/pincode.ts). */
    pinCodes: z
      .array(
        z.object({
          pin: z.string().trim().regex(/^[1-9]\d{5}$/, 'Enter the 6-digit PIN code, for example 400050.'),
          town: line('the town or city', 60, { min: 2 }),
          state: z.string().refine((code) => STATES.some((s) => s.code === code), 'Choose the state.'),
        }),
      )
      .max(200, 'Keep the list to 200 PIN codes.')
      .superRefine((rows, ctx) => {
        rows.forEach((row, i) => {
          if (rows.findIndex((r) => r.pin === row.pin) < i) ctx.addIssue({ code: 'custom', path: [i, 'pin'], message: 'This PIN code is already in the list.' })
        })
      }),

    /* Couriers. */

    /** The first one that is on is the usual courier, named to customers before an order is dispatched. */
    couriers: z
      .array(courierSchema)
      .max(20, 'Keep the list to 20 couriers.')
      .refine((couriers) => couriers.some((c) => c.on), 'Keep at least one courier on.')
      .superRefine((couriers, ctx) => {
        couriers.forEach((courier, i) => {
          if (couriers.findIndex((c) => c.name.toLowerCase() === courier.name.toLowerCase()) < i) ctx.addIssue({ code: 'custom', path: [i, 'name'], message: 'This courier is already in the list.' })
        })
      }),
    deliveryCode: z.enum(DELIVERY_CODES, { error: 'Choose whether a delivery code is used.' }),
  })
  .superRefine((value, ctx) => {
    const both = value.expressPrefixes.filter((p) => value.remotePrefixes.includes(p))
    if (both.length) ctx.addIssue({ code: 'custom', path: ['remotePrefixes'], message: `${both.join(', ')} cannot be both express and remote.` })
  }),
)
export type DeliverySettings = z.output<typeof deliverySettingsSchema>

/* ───────────────────────── Shop status ───────────────────────── */

/**
 * Whether the shop is open, not taking orders or closed (src/lib/site/shop-status.ts), with the
 * message customers read and the moment it opens by itself. A time already past is kept: the shop
 * has opened. The office refuses one when it is saved (src/server/admin/site/documents.ts).
 */
export const statusSettingsSchema = z.object({
  mode: z.enum(SHOP_MODES, { error: 'Choose whether the shop is open.' }),
  message: prose('the message', 300, { min: 10 }).refine((v) => !/[\r\n]/.test(v), 'Keep the message in one paragraph.'),
  opensAt: z.iso.datetime({ error: 'Enter the date and time, or leave the field empty.' }).nullable(),
})

/* ───────────────────────── Announcement ───────────────────────── */

export const announcementSettingsSchema = z.object({
  /** Shown above the header on every page; off hides the bar. */
  on: z.boolean({ error: 'Choose whether the announcement is shown.' }),
  /** From 768 px, with the link after it. */
  text: prose('the full text', 140, { min: 10 }).refine((v) => !/[\r\n]/.test(v), 'Keep the full text on one line.'),
  /** Phones: one short line, without the link. */
  shortText: prose('the short text for phones', 60, { min: 10 }).refine((v) => !/[\r\n]/.test(v), 'Keep the short text for phones on one line.'),
  link: z.object({
    label: line('the link text', 32),
    href: hrefSchema,
  }),
})
export type AnnouncementSettings = z.output<typeof announcementSettingsSchema>

/* ───────────────────────── Menus and footer ───────────────────────── */

/** A link in a menu: the nav row's items are short (32 characters); the phone menu's and the footer's links may be longer. */
const navItem = (labelMax: number) =>
  z.object({
    label: line('the link text', labelMax),
    href: hrefSchema,
    /** The Sale item, in the sale colour. */
    emphasis: z.literal('sale').optional(),
  })
export const navItemSchema = navItem(32)
export type SiteNavItem = z.output<typeof navItemSchema>

const navList = (what: string, max: number, labelMax = 32) =>
  z.array(navItem(labelMax)).min(1, `Add at least one link to ${what}.`).max(max, `Keep ${what} to ${max} links.`)

/*
 * The desktop menu's panels had a services column (alterations, fittings, repairs), which Stitchford
 * does not offer (STITCHFORD.md §8): a menus document stored with it still parses (the key is dropped)
 * and is saved again without it.
 */
export const menusSettingsSchema = z.object({
  nav: z.object({
    // The shop sells men only (STITCHFORD.md §3): the women's menu is no longer edited and starts
    // empty, and a stored one still parses.
    women: z.array(navItemSchema).max(12).default([]),
    men: navList('the menu', 12),
  }),
  /** The phone menu's links under the categories. */
  menuLinks: navList('the phone menu', 10, 48),
  /** Offered in the search dialog and when a search finds nothing. */
  popularSearches: z
    .array(z.object({ label: line('the label', 32), query: line('the search term', 40) }))
    .max(8, 'Add up to 8 popular searches.'),
  footer: z.object({
    newsletter: z.object({
      title: line('the newsletter heading', 48),
      text: line('the newsletter text', 120),
    }),
    columns: z
      .array(z.object({ title: line('the column heading', 32), links: navList('a footer column', 10, 48) }))
      .min(1, 'Add at least one footer column.')
      .max(4, 'Add up to 4 footer columns.'),
    /** The payment marks, in order: UPI, RuPay, Visa, Mastercard, Amex, Net banking. */
    acceptedPayments: z.array(line('the payment method', 20)).max(10, 'Add up to 10 payment methods.'),
    acceptedPaymentsSentence: line('the payment methods text', 160),
    /** "We deliver across India. Prices are in ₹ and include GST." */
    regionLine: line('the region text', 100),
  }),
})
export type MenusSettings = z.output<typeof menusSettingsSchema>

/* ───────────────────────── Appearance ───────────────────────── */

/**
 * The named colours of the dye book (src/theme/tokens.css, layer 1) that the office can change.
 * Roles (layer 2) keep pointing at them, so a colour changed here changes every role that uses it.
 */
const HOUSE_FACE_KEYS = HOUSE_FACES.map((face) => face.key) as [HouseFaceKey, ...HouseFaceKey[]]

export const NAMED_COLOURS = [
  'oxford',
  'oxford-deep',
  'poplin',
  'sky',
  'rule',
  'pencil',
  'ink',
  'graphite',
  'madras-green',
  'madras-green-deep',
  'sprig',
  'bengal-red',
  'marker-paper',
  'inv-text',
  'inv-body',
  'inv-muted',
  'inv-small',
  'inv-line',
  'inv-hairline',
] as const
export type NamedColour = (typeof NAMED_COLOURS)[number]

export const appearanceSettingsSchema = z.object({
  /** Each named colour as #rrggbb. A colour left out keeps tokens.css's value. */
  colours: z.partialRecord(z.enum(NAMED_COLOURS), hexSchema),
  /** The house typeface, a key of HOUSE_FACES in src/theme/faces.ts. */
  houseFace: z.enum(HOUSE_FACE_KEYS, { error: 'Choose a heading typeface.' }),
  /** The wordmark's letter spacing in em (0.34 in tokens.css). Null keeps tokens.css's. */
  wordmarkTracking: z.number().min(0, 'Choose a letter spacing of 0 or more.').max(0.6, 'Choose a letter spacing of 0.6 at most.').nullable(),
})
export type AppearanceSettings = z.output<typeof appearanceSettingsSchema>

/* ───────────────────────── Women and Men ───────────────────────── */

/**
 * Which sides of the shop are open (the owner can turn either off; at least one stays on). See
 * src/server/site/README.md ("Women and Men") for everything that follows a side being off.
 */
export const sidesSettingsSchema = z
  .object({
    women: z.boolean(),
    men: z.boolean(),
  })
  .refine((value) => value.women || value.men, { message: 'Keep Women or Men open: the shop needs at least one.', path: ['women'] })
export type SidesSettings = z.output<typeof sidesSettingsSchema>

/* ───────────────────────── All of them ───────────────────────── */

export const SETTINGS_SCHEMAS = {
  store: storeSettingsSchema,
  contact: contactSettingsSchema,
  policies: policiesSettingsSchema,
  delivery: deliverySettingsSchema,
  status: statusSettingsSchema,
  announcement: announcementSettingsSchema,
  menus: menusSettingsSchema,
  appearance: appearanceSettingsSchema,
  sides: sidesSettingsSchema,
} as const

export type SettingsGroup = keyof typeof SETTINGS_SCHEMAS
export const SETTINGS_GROUPS = Object.keys(SETTINGS_SCHEMAS) as SettingsGroup[]

/** Every setting the shop reads: getSettings() in src/server/site. */
export type SiteSettings = { [G in SettingsGroup]: z.output<(typeof SETTINGS_SCHEMAS)[G]> }

/** The document key a settings group is stored under ("settings.announcement"). */
export function settingsKey(group: SettingsGroup): `settings.${SettingsGroup}` {
  return `settings.${group}`
}

/**
 * The store's name and wordmark, as a Client Component receives them from its server parent
 * (`brandOf(await getSettings())`): the header's wordmark, "Stitchford, home", "New to Stitchford?".
 */
export interface Brand {
  name: string
  wordmark: string
}

export function brandOf(settings: Pick<SiteSettings, 'store'>): Brand {
  return { name: settings.store.name, wordmark: settings.store.wordmark }
}

/**
 * The office's name as the office header sets it under the wordmark. A name that starts with the
 * store's ("Stitchford office" under the Stitchford wordmark) gives only the rest ("office"), so the
 * header does not say the name twice; any other name ("Back office") stays whole.
 */
export function officeNameUnderWordmark(brand: Brand, officeName: string): string {
  const name = `${brand.name.trim().toLowerCase()} `
  const office = officeName.trim()
  const rest = office.toLowerCase().startsWith(name) ? office.slice(name.length).trim() : ''
  return rest || office
}

/** Values the shop works out from the settings rather than storing them. */
export function derivedSettings(settings: Pick<SiteSettings, 'contact'>) {
  const { contact } = settings
  return {
    phoneHref: telHref(contact.clientServices.phone),
    whatsappHref: whatsappHref(contact.clientServices.phone),
    sellerStateCode: sellerStateCode(contact.gstin),
  }
}

export { hexSchema, linkSchema }

/**
 * The announcement from its office form's fields (`on`, `text`, `shortText`, `link.label`,
 * `link.href`), ready for its schema. A checkbox sends "on" when ticked and nothing otherwise.
 */
export function announcementFromForm(form: Record<string, unknown>): unknown {
  const text = (name: string) => (typeof form[name] === 'string' ? (form[name] as string) : undefined)
  return {
    on: form.on === 'on' || form.on === 'true',
    text: text('text'),
    shortText: text('shortText'),
    link: { label: text('link.label'), href: text('link.href') },
  }
}
