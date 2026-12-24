/**
 * The store's settings, as the office edits them and the shop reads them (getSettings() in
 * src/server/site): one document per group, each published as soon as it is saved. The starting
 * values come from src/theme/store.ts and src/content/facts.ts (./starting-settings.ts). Amounts are
 * paise; the office's forms take rupees.
 *
 * Pure: the office's forms, the server and the unit tests share these schemas.
 */

import { z } from 'zod'
import { STARTING_CLOTHING_GST } from '@/lib/gst'
import { STARTING_PACKING, STARTING_RETURN_REASONS } from '@/lib/return-terms'
import { STATES } from '@/lib/states'
import { oneSide, scopeOf } from '@/lib/sides'
import { HOUSE_FACES, type HouseFaceKey } from '@/theme/faces'
import { store } from '@/theme/store'
import { formatINR } from '@/lib/money'
import { ALL_PAY_METHODS, methodLimits, offeredMethods, PAY_METHOD_LABELS, PAY_METHODS } from '@/lib/pay-methods'
import { windowDays, windowRange } from '@/lib/refunds'
import { OWN_DELIVERY, TRACKING_PLACE, type Courier } from '@/lib/courier'
import { MONDAY_TO_SATURDAY } from '@/lib/working-days'
import { altSchema, count, cropSchema, FOOTER_COLUMNS_MAX, hexSchema, HREF_PROBLEM, hrefSchema, hrefShapeAllowed, isoDateSchema, isPhotoAddress, line, linkSchema, paise, photoSrcSchema, productSlugSchema, prose, tidyHref } from './fields'
import { linkKind } from './link-kind'
import { SHOP_MODES, STANDARD_HEADING } from './shop-status'
import { SOCIAL_SERVICES, type SocialService } from './social'
import { whileShown, withHidden } from './while-shown'
import { wordingSettingsSchema } from './wording'
import { phoneNumber, telHref, tollFree, whatsappHref } from './telephone'

export { telHref, whatsappHref }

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

/** A file of the store's own (a logo, a size of the icon) in the storage, at the address its upload answered with. */
const fileAddress = z.string().trim().max(500).refine(isPhotoAddress, 'Please upload the file again.')
const pixels = z.number().int().positive().max(20_000)

/** A logo, kept as it was uploaded (PNG or WebP), with its size. */
export const logoSchema = z.object({ src: fileAddress, width: pixels, height: pixels })
export type StoreLogo = z.output<typeof logoSchema>

/** The store's own icon in the sizes browsers and phones ask for, made from one square picture (src/server/admin/site/brand-files.ts). */
export const iconSchema = z.object({
  /** 512 px: the manifest's, and the preview in the office. */
  src: fileAddress,
  /** 48 px: the browser tab and /favicon.ico. */
  tab: fileAddress,
  /** 180 px, on a solid ground: iPhone and iPad home screens. */
  apple: fileAddress,
  /** 192 px, for the manifest. */
  medium: fileAddress,
  /** 512 px with room around the picture, for launchers that crop icons to a shape. */
  maskable: fileAddress,
})
export type StoreIcon = z.output<typeof iconSchema>

/** The picture for shared links: the photograph chosen, its crop, and the 1200 by 630 file made from it when it is saved. */
export const sharePictureSchema = z.object({
  src: photoSrcSchema,
  width: pixels.optional(),
  height: pixels.optional(),
  alt: altSchema,
  crop: cropSchema,
  /** The cropped file (made on the server; what is sent for it is ignored). */
  file: fileAddress,
})
export type SharePicture = z.output<typeof sharePictureSchema>

/** A value a stored document may not have yet (saved before the setting existed): then there is none. */
const orNone = <Schema extends z.ZodType>(schema: Schema) => schema.nullish().transform((value) => value ?? null)

/** A site verification code: the code itself, taken out of the whole tag when that is what was copied. */
const verificationCode = (form: RegExp, service: string) =>
  z
    .string()
    .trim()
    .transform((value) => /\bcontent\s*=\s*["']([^"']*)["']/i.exec(value)?.[1]?.trim() ?? value)
    .refine((value) => !value || form.test(value), `Enter the code from ${service}: letters and numbers without spaces, at least 20 characters.`)
    .default('')

export const storeSettingsSchema = z.object({
  /** As customers read it ("About …", the browser tab, messages). */
  name: line('the store name', 40),
  /** The name as the header and footer write it: drawn while it is the word the store's drawing spells (src/theme/logo.ts), otherwise set as text. */
  wordmark: line('the wordmark', 24),
  /** The store's own logo, for light grounds; none: the wordmark. */
  logo: orNone(logoSchema),
  /** The same for dark grounds (the footer); none: the wordmark in the light text of the ground. */
  logoDark: orNone(logoSchema),
  /** The store's own icon for the browser tab and home screens; none: the drawn button. */
  icon: orNone(iconSchema),
  /** The picture for links to pages without a picture of their own; none: the drawn one. */
  sharePicture: orNone(sharePictureSchema),
  /**
   * The home page's description in search results and shared links, and that of any page without
   * its own. It may hold facts, so its figures follow the policies: 160 characters with their
   * values (storeFields), a little more as stored.
   */
  description: line('the description for search engines', 300, { min: 50 }),
  /** The home page's title, and that of any page without its own: the name, a colon and these words, which may hold facts. */
  titleLine: line('the title after the store name', 80).default(store.titleLine),
  /** The description and the title's words while one side of the shop is closed (SIDES.md §12.4). */
  oneSide: z
    .object({
      description: oneSideWording('the description', 300),
      titleLine: oneSideWording('the title after the store name', 80),
    })
    .default({}),
  /** The season named on the home pages, New in and the collections ("Winter 2026"). */
  season: line('the season', 30),
  /** The office's name, in its header and the browser tab. */
  officeName: line('the office name', 40),
  /** The codes that prove to Google and Meta that the shop is the store's own, in every page's head; empty: none. */
  verification: z
    .object({
      google: verificationCode(/^[\w-]{20,100}$/, 'Google'),
      meta: verificationCode(/^[a-z0-9]{20,64}$/i, 'Meta'),
    })
    .default({ google: '', meta: '' }),
})
export type StoreSettings = z.output<typeof storeSettingsSchema>

/**
 * The home page's description and title, which pages without their own share (search engines, link
 * previews, the browser tab), in the wording for the sides open now.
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

/** A telephone number customers can dial: a landline or mobile with +91, or a toll-free 1800 or 1860 number (./telephone.ts). */
const telephone = ({ optional }: { optional: boolean }) =>
  z
    .string({ error: 'Enter the telephone number.' })
    .trim()
    .transform((value, ctx) => {
      if (!value && optional) return ''
      const number = phoneNumber(value)
      if (number) return number
      ctx.addIssue({
        code: 'custom',
        message: value
          ? 'Enter the number with +91 and ten digits, or a toll-free 1800 or 1860 number, for example +91 22 4000 1234 or 1800 123 4567.'
          : 'Enter the telephone number.',
      })
      return z.NEVER
    })
const phoneSchema = telephone({ optional: false })

const emailSchema = z.string({ error: 'Enter the email address.' }).trim().toLowerCase().pipe(z.email('Enter an email address such as care@example.in.'))

/** GSTIN: 2-digit state code, PAN, entity number, Z, check character. */
export const GSTIN = /^(\d{2})[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/

/** CIN: listed or unlisted, 5-digit industry code, state, year of incorporation, type of company, 6-digit registration number. */
export const CIN = /^[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/

/** PAN: five letters, four digits and a letter. */
const PAN = /^[A-Z]{5}\d{4}[A-Z]$/

/** The prefix of the credit notes' own series, so an invoice's can never be the same. */
export const CREDIT_NOTE_PREFIX = 'CN'

/** One line of text up to `max` characters, empty when left out; `what` names it in messages. */
const optionalLine = (what: string, max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep ${what} to ${max} characters.`)
    .refine((value) => !/[\r\n]/.test(value), `Keep ${what} on one line.`)
    .default('')

const gstRate = (what: string) => count(what, 0, 40)
const clothingRates = {
  from: isoDateSchema,
  /** The value of one piece before tax up to which the lower rate applies. */
  limit: paise('the price limit', 1_00_000),
  lowRate: gstRate('the rate up to the limit'),
  highRate: gstRate('the rate above the limit'),
}

/*
 * Stitchford has no atelier to visit (STITCHFORD.md §8): the atelier's name and addresses are gone, and
 * a contact document stored with them still parses (a plain object drops the keys it no longer has)
 * and is saved again without them.
 */
const contactFields = z.object({
  legalName: line('the legal name', 120),
  registeredOffice: line('the registered office', 200),
  /**
   * Where parcels are packed and returns are received, when that is not the registered office: a
   * small company is often registered at a home or at its accountant's. Either left empty is the
   * registered office or the customer care telephone (./parcels.ts). Documents saved before have none.
   */
  parcels: z
    .object({
      address: optionalLine('the address', 300).refine((value) => value === '' || /(?<!\d)[1-9]\d{2}\s?\d{3}(?!\d)/.test(value), 'Include the PIN code, so that parcels can be returned to you.'),
      phone: telephone({ optional: true }),
    })
    .default({ address: '', phone: '' }),
  gstin: z
    .string({ error: 'Enter the GSTIN.' })
    .trim()
    .toUpperCase()
    .regex(GSTIN, 'Enter the 15-character GSTIN, for example 27ABCDE1234F1Z5.')
    .refine((value) => STATES.some((s) => s.code === value.slice(0, 2)), 'The first two digits of the GSTIN must be a state’s GST code.'),
  /** The company's Corporate Identity Number; empty for a store that is not a company, or has not entered it. */
  cin: z
    .string()
    .optional()
    .transform((value) => (value ?? '').replace(/\s/g, '').toUpperCase())
    .refine((value) => value === '' || CIN.test(value), 'Enter the 21-character CIN, for example U14101MH2024PTC123456, or leave it blank.'),
  /**
   * Who makes or packs the clothing when it is another company (Legal Metrology: product pages name the
   * manufacturer): both lines, or neither while the company makes its own. A product may name another
   * (`ProductDetails.maker`); src/lib/product-page.ts reads both, and the terms of sale follow
   * (`{{clothingMade}}`, ./facts.ts). Documents saved before have none.
   */
  maker: z.object({ name: optionalLine('the name', 120), address: optionalLine('the address', 300) }).default({ name: '', address: '' }),
  /** The UPI ID payments are made to (shown in the UPI QR code). */
  upiPayee: z
    .string({ error: 'Enter the UPI ID.' })
    .trim()
    .regex(/^[\w.-]{2,64}@[a-z][a-z0-9.-]{1,40}$/i, 'Enter a UPI ID such as yourstore@icici.'),
  /** Customer care (the key keeps its first name, so stored documents still parse). */
  clientServices: z.object({
    phone: phoneSchema,
    email: emailSchema,
    /** "Monday to Saturday, 10 am to 7 pm IST". Shown through `derivedSettings`, which writes it for its place. */
    hours: line('the opening hours', 80),
  }),
  /** Customer care on WhatsApp: offered or not, and its own number (empty: the telephone number). Documents saved before it offered it on the telephone number. */
  whatsapp: z
    .object({
      on: z.boolean({ error: 'Choose whether WhatsApp is offered.' }),
      phone: telephone({ optional: true }),
    })
    .default({ on: true, phone: '' }),
  grievanceOfficer: z.object({
    name: line('the Grievance Officer’s name', 80),
    email: emailSchema,
    phone: phoneSchema,
  }),
  /**
   * What the owner decides of the GST invoice: the letters its number starts with (the next number
   * is kept with the counter, src/server/invoices.ts), and three lines left out while empty. Each
   * invoice keeps them as they were when it was issued. Documents saved before have none.
   */
  invoice: z
    .object({
      prefix: z
        .string({ error: 'Enter a prefix of 1 to 3 letters or digits, for example SF.' })
        .trim()
        .toUpperCase()
        .regex(/^[A-Z0-9]{1,3}$/, 'Enter a prefix of 1 to 3 letters or digits, for example SF.')
        .refine((value) => value !== CREDIT_NOTE_PREFIX, `Credit notes use ${CREDIT_NOTE_PREFIX}. Please enter another prefix.`),
      pan: z
        .string()
        .transform((value) => value.replace(/\s/g, '').toUpperCase())
        .refine((value) => value === '' || PAN.test(value), 'Enter the 10-character PAN, or leave it blank.')
        .default(''),
      signatory: optionalLine('the signatory’s name', 80),
      note: optionalLine('the note', 200),
    })
    .default({ prefix: store.orderPrefix, pan: '', signatory: '', note: '' }),
  /** Printed on every packing slip, above how to return the items; empty for none, as in documents saved before it was asked for. */
  packingNote: optionalLine('the note', 200),
  /** GST on clothing (src/lib/gst.ts): the rates now, and the next change once it is entered ahead. */
  clothingGst: z.object({ ...clothingRates, next: z.object(clothingRates).nullable() }).default(STARTING_CLOTHING_GST),
})

/** A toll-free telephone number does not stand in for the WhatsApp number: the shop's chats open with a number its owner has entered for them. */
export const contactSettingsSchema = contactFields.superRefine((value, ctx) => {
  if (value.whatsapp.on && !value.whatsapp.phone && tollFree(value.clientServices.phone)) {
    ctx.addIssue({ code: 'custom', path: ['whatsapp', 'phone'], message: 'The telephone number is toll-free. Please enter the number you use for WhatsApp.' })
  }
  if (value.invoice.pan && value.invoice.pan !== value.gstin.slice(2, 12)) {
    ctx.addIssue({ code: 'custom', path: ['invoice', 'pan'], message: `The PAN must match characters 3 to 12 of the GSTIN, ${value.gstin.slice(2, 12)}.` })
  }
  if (value.maker.name && !value.maker.address) ctx.addIssue({ code: 'custom', path: ['maker', 'address'], message: 'Enter the manufacturer’s address, or clear the name.' })
  if (value.maker.address && !value.maker.name) ctx.addIssue({ code: 'custom', path: ['maker', 'name'], message: 'Enter the manufacturer’s name, or clear the address.' })
  const { next } = value.clothingGst
  for (const [rates, path] of [[value.clothingGst, ['clothingGst']], [next, ['clothingGst', 'next']]] as const) {
    if (rates && rates.highRate < rates.lowRate) ctx.addIssue({ code: 'custom', path: [...path, 'highRate'], message: 'Enter a rate no lower than the rate up to the limit.' })
  }
  if (next && next.from <= value.clothingGst.from) ctx.addIssue({ code: 'custom', path: ['clothingGst', 'next', 'from'], message: 'Enter a date after the current rates began.' })
})
export type ContactSettings = z.output<typeof contactSettingsSchema>

/** The number a WhatsApp chat opens with: its own, or the telephone number. */
export function whatsappNumber(contact: Pick<ContactSettings, 'whatsapp' | 'clientServices'>): string {
  return contact.whatsapp.phone || contact.clientServices.phone
}

/**
 * Whether the shop offers WhatsApp (Settings, Contact and legal). While it does not, no link,
 * sentence or choice in the shop mentions it: components read `derivedSettings(settings).whatsappHref`,
 * which is then null, and stored words lose theirs in the shop's reads (./whatsapp.ts).
 */
export function offersWhatsapp(settings: Pick<SiteSettings, 'contact'>): boolean {
  return settings.contact.whatsapp.on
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

const NAMES_A_DAY = /^(mon|tues?|wed(nes)?|thu(rs)?|fri|sat(ur)?|sun)(day)?s?\b/i

/**
 * Words as they read in the middle of a sentence, after "available", "We reply" or a comma, even when
 * they were typed as one of their own: "every day, 9 am to 8 pm IST" for "Every day, 9 am to 8 pm IST.". A day of
 * the week keeps its capital ("Monday to Saturday, 10 am to 7 pm IST").
 */
export function midSentence(words: string): string {
  const inside = words.replace(/(?<!\b[ap]\.m)\.$/i, '')
  return /^\p{Lu}\p{Ll}/u.test(inside) && !NAMES_A_DAY.test(inside) ? inside.charAt(0).toLowerCase() + inside.slice(1) : inside
}

/** A line that customers always read in the middle of a sentence. */
const phrase = (what: string, max: number) => line(what, max).transform(midSentence)

/** The refund times, each with what the office calls it. */
const REFUND_TIMES = { refundWindow: 'the refund time to cards and banks', fastRefundWindow: 'the refund time to UPI' } as const

/** A time in working days, ending with its longest number: "5 to 7 working days", "1 working day". Sentences say "within" before it. */
const refundTime = (name: keyof typeof REFUND_TIMES, example: string) =>
  line(REFUND_TIMES[name], 40)
    .refine((value) => /(\d+) working days?$/.test(value), `End ${REFUND_TIMES[name]} with a number of working days, for example ${example}.`)
    .transform((value) => midSentence(value).replace(/^(within|in|up to) /, '').replace(/days?$/, windowRange(value).join() === '1' ? 'day' : 'days'))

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
  refundWindow: refundTime('refundWindow', '5 to 7 working days'),
  /** "3 working days" */
  fastRefundWindow: refundTime('fastRefundWindow', '3 working days'),
  /** "within the hour during opening times" */
  whatsappReply: phrase('the WhatsApp reply time', 80),
  /** "between 10 am and 6 pm" */
  pickupHours: phrase('the pickup hours', 60),
  /** "within one working day" */
  emailReply: phrase('the email reply time', 60),
  /** The most repaid of a courier's charge when the customer sends the return, in paise (₹0: none of it). All of it is repaid when the fault is ours. */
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
  codCheck: 'none',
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
  reviewsOn: true,
  returnFee: 0,
  returnsBy: 'pickup',
  firstPickupDay: 1,
  packing: STARTING_PACKING,
  exchangesOn: true,
  exchangeHandover: 'pickup',
  saleReturns: 'policy',
  percentOffShown: false,
  returnReasons: STARTING_RETURN_REASONS,
  customerCancelOn: false,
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

/** How a return reaches the shop: the courier collects it at the customer's door, or the customer sends the parcel by a courier of their own. */
export const RETURN_WAYS = ['pickup', 'customer'] as const
export type ReturnWay = (typeof RETURN_WAYS)[number]

/** How the new size of an exchange reaches the customer. */
export const EXCHANGE_HANDOVERS = ['pickup', 'after'] as const
export type ExchangeHandover = (typeof EXCHANGE_HANDOVERS)[number]

/** Which cash on delivery orders are confirmed with the customer before packing: none, a customer's first, or all. */
export const COD_CHECKS = ['none', 'first', 'all'] as const

/** How Sale items can be returned. */
export const SALE_RETURNS = ['policy', 'exchange', 'none'] as const

const onOff = (what: string) => z.boolean({ error: `Choose whether ${what}.` })

export const policiesSettingsSchema = z.preprocess(
  (value) => withMissing(value, POLICIES_ADDED_LATER),
  z.object({
    returnDays: count('the days to return', 7, 365),
    /** Taken from the refund of a return (₹0: returns are free); never for an exchange, nor when the fault is ours, as the law asks. */
    returnFee: paise('the return fee', 1_000),
    /** How the items of an order placed from now on come back (an order keeps what it was promised: `promisedReturns`, src/lib/return-terms.ts). Staff can choose either way for one return. */
    returnsBy: z.enum(RETURN_WAYS, { error: 'Choose how items are returned.' }),
    /** The first pickup customers can choose, in working days after the request (Settings, Delivery): three days are offered from it. Staff may choose an earlier one. */
    firstPickupDay: count('the first pickup day', 1, 7),
    /** How to pack a return, on the return form, in its message and on the help page (`packingFor`, src/lib/return-terms.ts); empty for none. */
    packing: z
      .string({ error: 'Enter the packing instructions, or leave the field blank.' })
      .trim()
      .max(300, 'Keep the packing instructions to 300 characters.')
      .refine((value) => !/[\r\n]/.test(value), 'Keep the packing instructions in one paragraph.')
      // Messages and the return form show the words as they are: a detail is filled in on pages only.
      .refine((value) => !value.includes('{{'), 'Remove the curly brackets and the words in them. Details from Settings cannot be inserted in this field.'),
    /** An item can be exchanged for another size, free of charge. */
    exchangesOn: onOff('exchanges are offered'),
    /** The courier hands over the new size when collecting the old item, or it is sent once that has been collected or received. */
    exchangeHandover: z.enum(EXCHANGE_HANDOVERS, { error: 'Choose how the new size is delivered.' }),
    /** Items with a Sale price: returned like any other, exchanged only, or not returned (unless the fault is ours). */
    saleReturns: z.enum(SALE_RETURNS, { error: 'Choose how Sale items can be returned.' }),
    /** "14% off" beside a Sale price and its was price (src/ui/Price). */
    percentOffShown: onOff('the percentage off is shown'),
    /** The reasons customers choose from, in order (src/lib/return-terms.ts). */
    returnReasons: z
      .array(z.object({ words: line('the reason', 60), on: z.boolean(), fault: z.boolean() }))
      .max(12, 'Enter up to 12 reasons.')
      .refine((reasons) => new Set(reasons.map((r) => r.words.toLowerCase())).size === reasons.length, 'Each reason must be different.')
      .refine((reasons) => reasons.some((r) => r.on && r.fault), 'Offer at least one reason marked Our fault. The law requires a shop to take back a faulty or incorrect item.'),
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
    /** Which orders paid in cash on delivery wait on hold until staff have confirmed them with the customer. */
    codCheck: z.enum(COD_CHECKS, { error: 'Choose which orders are confirmed before packing.' }),
    /** Added to an order paid in cash on delivery. */
    codFee: paise('the cash on delivery fee', 1_000),
    /** How long an order waiting for its payment keeps its items. */
    holdMinutes: count('the time to reserve items', 10, 60),
    /** The smallest order: the goods before any discount (₹0: any order). */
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
    /** Ratings and reviews in the shop, and Write a review on a delivered order; the office keeps every review. */
    reviewsOn: onOff('customer reviews are shown'),
    customerCancelOn: onOff('customers can cancel an order online'),
    promises: promisesSchema,
  })
  .superRefine((value, ctx) => {
    if (value.saleReturns === 'exchange' && !value.exchangesOn) {
      ctx.addIssue({ code: 'custom', path: ['saleReturns'], message: 'Exchanges are not offered. Offer them, or choose another option for returns of Sale items.' })
    }
    if (value.remoteFee === 0) ctx.addIssue({ code: 'custom', path: ['remoteFee'], message: 'Enter a fee of ₹1 or more, or leave the field blank to charge the standard fee.' })
    if (value.remoteFee && (value.standardFee === 0 || value.freeDeliveryFrom === 0)) {
      ctx.addIssue({ code: 'custom', path: ['remoteFee'], message: 'Standard delivery is now free on every order. Leave this blank, or enter a standard delivery fee and an order value for free delivery first.' })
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

/**
 * Policies that contradict themselves or each other in what customers read, by the field to change: a refund
 * time of no days, or one that does not run from the shorter time to the longer; a return
 * checked after its refund is promised to have arrived (both are counted from the day the item is
 * received); and a minimum order above the most a payment method on offer takes. The office refuses
 * them when the document is saved or restored (src/server/admin/site/documents.ts). They are not part
 * of the schema, which the shop reads with, so a shop that has already stored one keeps its settings.
 */
export function policiesProblems(policies: PoliciesSettings): Record<string, string> {
  const problems: Record<string, string> = {}
  const { returnCheckDays, refundWindow, fastRefundWindow } = policies.promises
  for (const name of ['refundWindow', 'fastRefundWindow'] as const) {
    const days = windowRange(policies.promises[name])
    if (days.includes(0)) problems[`promises.${name}`] = `Enter at least 1 working day for ${REFUND_TIMES[name]}.`
    else if (days.length > 1 && days[0]! >= days[1]!) problems[`promises.${name}`] = `Enter ${REFUND_TIMES[name]} from the shorter time to the longer, for example 5 to 7 working days.`
  }
  const [to, soonest] = windowDays(fastRefundWindow) <= windowDays(refundWindow) ? ['UPI', fastRefundWindow] : ['cards and banks', refundWindow]
  const longest = windowDays(soonest)
  if (returnCheckDays > longest && !Object.keys(problems).length) {
    problems['promises.returnCheckDays'] =
      `Refunds to ${to} are promised within ${soonest} of receiving the item, and this includes checking it. Enter ${longest === 1 ? '1' : `${longest} or fewer`}, or increase the refund time.`
  }
  const limits = methodLimits(policies)
  const outOfReach = offeredMethods(policies).find((method) => (limits[method] ?? Infinity) < policies.minOrder)
  if (outOfReach) {
    const limit = formatINR(limits[outOfReach]!)
    problems.minOrder = `${PAY_METHOD_LABELS[outOfReach]} is offered on orders up to ${limit}, less than this minimum. Enter ${limit} or less, increase its maximum, or turn it off.`
  }
  return problems
}

/* ───────────────────────── Delivery ───────────────────────── */

const prefixes = (what: string, min: number) =>
  z
    .array(z.string().trim().regex(/^\d{2,6}$/, 'Enter only the first 2 to 6 digits of each PIN code.'))
    .min(min, `Enter the first digits of at least one PIN code for ${what}.`)
    .max(80, `Enter up to 80 entries for ${what}.`)
    .refine((values) => new Set(values).size === values.length, 'Each entry must be different.')

/** The couriers a shop starts with after its own: the ones the office always offered. */
const OTHER_COURIERS = ['Blue Dart', 'Delhivery', 'DTDC', 'India Post']

/**
 * The starting list: the usual courier first, as it is spelled, then the others, without tracking
 * addresses. A shop whose courier was its own delivery starts with the others: its own is always offered.
 */
export function startingCouriers(usual: string): Courier[] {
  const same = (name: string) => name.toLowerCase() === usual.toLowerCase()
  const names = !usual || same(OWN_DELIVERY) ? OTHER_COURIERS : [usual, ...OTHER_COURIERS.filter((name) => !same(name))]
  return names.map((name) => ({ name, trackingUrl: '', on: true }))
}

const courierSchema = z.object({
  name: line('the courier’s name', 40).refine((name) => name.toLowerCase() !== OWN_DELIVERY.toLowerCase(), 'Own delivery is always offered when an order is dispatched. Enter a courier’s name.'),
  trackingUrl: z
    .string()
    .trim()
    .max(300, 'Keep the tracking address to 300 characters.')
    .refine((url) => !url || linkKind(url.replaceAll(TRACKING_PLACE, '1')) === 'https', `Enter a full address that starts with https://, with ${TRACKING_PLACE} where the tracking number goes, or leave the field blank.`),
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
    if (!isDay(holiday.to)) ctx.addIssue({ code: 'custom', path: ['to'], message: 'Enter the last day, or leave the field blank.' })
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
      .refine((couriers) => couriers.some((c) => c.on), 'Offer at least one courier to staff.')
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

/**
 * What the delivery settings say against each other, by field: a PIN code with express delivery inside a
 * remote area, or the other way round, a tracking address without its {number}, which would show every
 * customer the same parcel, and a holiday whose year was not typed in full ("0027"). The office refuses them when they are saved (`documentRefusal`,
 * src/server/admin/site/documents.ts), apart from the schema, which the shop reads with, so a shop that has
 * already stored one keeps its settings.
 */
export function deliveryProblems({ expressPrefixes, remotePrefixes, couriers, holidays }: DeliverySettings): Record<string, string> {
  const problems: Record<string, string> = {}
  const both = expressPrefixes.flatMap((express) =>
    remotePrefixes.filter((remote) => express.startsWith(remote) || remote.startsWith(express)).map((remote) => (express.length > remote.length ? express : remote)),
  )
  if (both.length) problems.remotePrefixes = `${[...new Set(both)].join(', ')} cannot be both express and remote.`
  couriers.forEach(({ trackingUrl }, i) => {
    if (trackingUrl && !trackingUrl.includes(TRACKING_PLACE)) problems[`couriers.${i}.trackingUrl`] = `Replace the tracking number in this address with ${TRACKING_PLACE}, so that each customer sees their own parcel.`
  })
  holidays.forEach(({ from, to }, i) => {
    if (from < '2000') problems[`holidays.${i}.from`] = 'Enter the year in full, for example 2027.'
    // The same day as the first when it was left blank.
    if (to < '2000' && to !== from) problems[`holidays.${i}.to`] = 'Enter the year in full, for example 2027.'
  })
  return problems
}

/* ───────────────────────── Shop status ───────────────────────── */

/**
 * Whether the shop is open, not taking orders or closed (src/lib/site/shop-status.ts), with the
 * message customers read, the closed page's heading, and the moments it begins and opens by itself. A
 * time already past is kept: it has begun, or the shop has opened. The office refuses one when it is saved
 * (src/server/admin/site/documents.ts). The heading and the time to begin were added later: a status
 * stored without them reads as it did.
 */
export const statusSettingsSchema = z.object({
  mode: z.enum(SHOP_MODES, { error: 'Choose whether the shop is open.' }),
  heading: line('the heading', 60).default(STANDARD_HEADING),
  message: prose('the message', 300, { min: 10 }).refine((v) => !/[\r\n]/.test(v), 'Keep the message in one paragraph.'),
  startsAt: z.iso.datetime({ error: 'Enter the date and time, or leave the field blank.' }).nullable().default(null),
  opensAt: z.iso.datetime({ error: 'Enter the date and time, or leave the field blank.' }).nullable(),
}).refine((status) => !status.startsAt || !status.opensAt || Date.parse(status.opensAt) > Date.parse(status.startsAt), {
  path: ['opensAt'],
  message: 'Enter a date and time later than the one in From.',
})

/* ───────────────────────── Announcement ───────────────────────── */

/** The words of an announcement: for computers, for phones, and the link that goes with them. */
const announcementWords = {
  /** From 768 px, with the link after it. */
  text: whileShown(optionalLine('the full text', 140)),
  /** Phones: one line, which is itself the link. Empty: the full text. */
  shortText: whileShown(optionalLine('the short text for phones', 60)),
  /** Both parts, or neither: then the line has no link. */
  link: whileShown(z.object({ label: optionalLine('the link text', 32), href: optionalLine('the link address', 300).transform(tidyHref) })).default({ label: '', href: '' }),
}
export type AnnouncementWords = z.output<z.ZodObject<typeof announcementWords>>

const NO_WORDS = { text: '', shortText: '', link: { label: '', href: '' } }
const DAY_PROBLEM = { error: 'Enter the date as a day, month and year.' }

/**
 * A stored announcement as it is now. One stored while the announcement had a single line, with a
 * first or last day, becomes the announcement for certain days, and the usual one, which it had no
 * words for, is hidden: the shop shows what it showed.
 */
function announcementNow(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.hasOwn(value, 'days')) return value
  const { on, text, shortText, link, from, until, ...rest } = value as Record<string, unknown>
  if (!from && !until) return value
  return { ...rest, ...NO_WORDS, on: false, days: { on, text, shortText, link, from: from || null, until: until || null } }
}

export const announcementSettingsSchema = z.preprocess(
  (value) => {
    const now = announcementNow(value)
    return withHidden(now, (now as { on?: unknown } | null)?.on === false ? Object.keys(announcementWords) : [])
  },
  z
    .object({
      /** The usual announcement, shown above the header on every page; off hides it, and its words are not checked. */
      on: z.boolean({ error: 'Choose whether the announcement is shown.' }),
      ...announcementWords,
      /** Shown above the header of checkout too, without its link: whichever of the two is on the shop. */
      checkout: z.boolean().default(false),
      /** The announcement for certain days: it takes the place of the usual one from its first day to the end of its last (Indian time). */
      days: whileShown(
        z.object({
          on: z.boolean({ error: 'Choose whether there is an announcement for certain days.' }),
          ...announcementWords,
          /** Null: from now. */
          from: z.union([z.literal('').transform(() => null), isoDateSchema], DAY_PROBLEM).nullish().transform((value) => value ?? null),
          /** Needed to save one. One stored before it was has only its first day (null here), and is shown from then on. */
          until: z.union([z.literal(''), isoDateSchema], DAY_PROBLEM).nullish(),
        }),
      ).default({ on: false, ...NO_WORDS, from: null, until: null }),
    })
    .superRefine((value, ctx) => {
      const problem = (path: string[], message: string) => ctx.addIssue({ code: 'custom', path, message })
      const { days } = value
      const parts: [on: boolean, words: AnnouncementWords, at: string[]][] = [
        [value.on, value, []],
        [days.on, days, ['days']],
      ]
      for (const [on, { text, link }, at] of parts) {
        if (!on) continue
        if (!text) problem([...at, 'text'], 'Enter the full text.')
        if (link.href && !link.label) problem([...at, 'link', 'label'], 'Enter the link text, or remove the link address.')
        if (link.label && !link.href) problem([...at, 'link', 'href'], 'Enter the link address, or remove the link text.')
        if (link.href && !hrefShapeAllowed(link.href)) problem([...at, 'link', 'href'], HREF_PROBLEM)
      }
      if (!days.on) return
      if (days.until === '' || (!days.until && !days.from)) problem(['days', 'until'], 'Enter the last day.')
      if (days.from && days.until && days.until < days.from) problem(['days', 'until'], 'Choose a last day on or after the first day.')
    })
    .transform((value) => ({ ...value, days: { ...value.days, until: value.days.until || null } })),
)
export type AnnouncementSettings = z.output<typeof announcementSettingsSchema>

/* ───────────────────────── Menus and footer ───────────────────────── */

/** Where a link of the menu or the footer shows: everywhere (also when left out), on one kind of screen, or nowhere (kept for later). */
export const LINK_SHOWS = ['all', 'computers', 'phones', 'hidden'] as const
export type LinkShows = (typeof LINK_SHOWS)[number]
const showsSchema = z.enum(LINK_SHOWS, { error: 'Choose where the link is shown.' }).optional()

/** A link in a menu: the nav row's items are short (32 characters); the phone menu's and the footer's links may be longer. */
const menuLink = (labelMax: number) => z.object({ label: line('the link text', labelMax), href: hrefSchema, show: showsSchema })
export type SiteMenuLink = z.output<ReturnType<typeof menuLink>>

/**
 * The panel that opens under a link of the menu on computers: the shop's categories and fabrics,
 * with a product or a photograph beside them.
 */
export const menuPanelSchema = z.discriminatedUnion(
  'kind',
  [
    z.object({ kind: z.literal('none') }),
    /** The first product of the link's category, or the newest product. */
    z.object({ kind: z.literal('auto') }),
    z.object({ kind: z.literal('product'), slug: productSlugSchema }),
    z.object({
      kind: z.literal('photo'),
      photo: z.object({ src: photoSrcSchema, width: pixels.optional(), height: pixels.optional(), alt: altSchema, position: cropSchema }),
      text: line('the text beside the photograph', 60),
      link: z.object({ label: line('the link text', 32), href: hrefSchema }),
    }),
  ],
  { error: 'Choose what the panel shows.' },
)
export type MenuPanel = z.output<typeof menuPanelSchema>

export const navItemSchema = whileShown(
  z.preprocess(
    // The panel opens on computers only.
    (item) => withHidden(item, (item as { show?: unknown } | null)?.show === 'phones' ? ['panel'] : []),
    menuLink(32)
      .extend({
        /** The Sale item, in the sale colour. */
        emphasis: z.literal('sale').optional(),
        /** Left out: a link to a category opens the automatic panel, any other link none. */
        panel: whileShown(menuPanelSchema).optional(),
      })
      // The phone menu always left the journal out of its first list before links could say where they show.
      .transform((item) => (item.show === undefined && item.href === '/journal' ? { ...item, show: 'computers' as const } : item)),
  ),
)
export type SiteNavItem = z.output<typeof navItemSchema>

const navList = <Link extends z.ZodType>(what: string, link: Link, max: number) =>
  z.array(link).min(1, `Add at least one link to ${what}.`).max(max, `Keep ${what} to ${max} links.`)

const SOCIAL_KEYS = Object.keys(SOCIAL_SERVICES) as [SocialService, ...SocialService[]]

const socialSchema = z
  // The name is asked for with another service only: one typed before a service was chosen from the list stops nothing.
  .preprocess((link) => {
    const { service } = (link ?? {}) as { service?: unknown }
    return service && service !== 'other' ? { ...(link as object), name: '' } : link
  }, z.object({
    service: z.enum(SOCIAL_KEYS, { error: 'Choose the service.' }),
    /** The service's name when it is none of the list ("Threads"). */
    name: z.string().trim().max(24, 'Keep the name to 24 characters.').default(''),
    href: z
      .string({ error: 'Enter the address of the page.' })
      .trim()
      .min(1, 'Enter the address of the page.')
      .max(200, 'Keep the address to 200 characters.')
      // An address copied without its start ("www.instagram.com/stitchford") is completed.
      .transform((value) => (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(value) ? `https://${value}` : value.replace(/^http:\/\//i, 'https://')))
      .refine((value) => linkKind(value) === 'https', 'Enter the full address of your page, for example https://www.instagram.com/yourstore.'),
  }))
  .superRefine((value, ctx) => {
    if (value.service === 'other' && !value.name) ctx.addIssue({ code: 'custom', path: ['name'], message: 'Enter the name of the service, for example Threads.' })
  })
export type SocialLink = z.output<typeof socialSchema>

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
    men: navList('the menu', navItemSchema, 12),
  }),
  /** The phone menu's links under the categories. */
  menuLinks: z.array(whileShown(menuLink(48))).max(10, 'Keep the phone menu to 10 links.'),
  /** The number of items beside each category in the menu's panels, the phone menu and search. */
  itemCounts: z.boolean({ error: 'Choose whether the number of items is shown.' }).default(true),
  /** Offered in the search dialog and when a search finds nothing. */
  popularSearches: z
    .array(z.object({ label: line('the label', 32), query: line('the search term', 40) }))
    .max(8, 'Add up to 8 popular searches.'),
  /** The store's pages on social media, in order: named icons in the footer and the phone menu, and `sameAs` for search engines. */
  social: z.array(socialSchema).max(6, 'Add up to 6 social media pages.').default([]),
  footer: z.object({
    newsletter: whileShown(
      z
        .object({
          /** Offered in the footer, at checkout and in accounts. Off keeps the words and the list of subscribers. */
          on: z.boolean({ error: 'Choose whether the newsletter is offered.' }).default(true),
          title: optionalLine('the newsletter heading', 48),
          text: optionalLine('the newsletter text', 120),
        })
        .superRefine((value, ctx) => {
          if (!value.on) return
          if (!value.title) ctx.addIssue({ code: 'custom', path: ['title'], message: 'Enter the newsletter heading.' })
          if (!value.text) ctx.addIssue({ code: 'custom', path: ['text'], message: 'Enter the newsletter text.' })
        }),
    ),
    columns: z
      .array(z.object({ title: line('the column heading', 32), links: navList('a footer column', whileShown(menuLink(48)), 10) }))
      .min(1, 'Add at least one footer column.')
      .max(FOOTER_COLUMNS_MAX, `Add up to ${FOOTER_COLUMNS_MAX} footer columns.`),
    /** The payment marks, in order: UPI, RuPay, Visa, Mastercard, Amex, Net banking. */
    acceptedPayments: z.array(line('the payment method', 20)).max(10, 'Add up to 10 payment methods.'),
    /** The same as a sentence, for phones and screen readers; empty leaves it out. */
    acceptedPaymentsSentence: optionalLine('the payment methods text', 160),
    /** "We deliver across India. Prices are in ₹ and include GST."; empty leaves it out. */
    regionLine: optionalLine('the region text', 100),
  }),
})
export type MenusSettings = z.output<typeof menusSettingsSchema>

/** What a customer reads if a sign-up reaches the shop while the newsletter is turned off. */
export const NEWSLETTER_OFF = 'Our newsletter is currently unavailable.'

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
  'button',
  'inv-text',
  'inv-body',
  'inv-muted',
  'inv-small',
  'inv-line',
  'inv-hairline',
] as const
export type NamedColour = (typeof NAMED_COLOURS)[number]

export const appearanceSettingsSchema = z.object({
  /** Each named colour as #rrggbb. A colour left out keeps tokens.css's value; the buttons' (`button`) then follow the ink. */
  colours: z.partialRecord(z.enum(NAMED_COLOURS), hexSchema),
  /** The house typeface, a key of HOUSE_FACES in src/theme/faces.ts. */
  houseFace: z.enum(HOUSE_FACE_KEYS, { error: 'Choose a heading font.' }),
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
  words: wordingSettingsSchema,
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
  /** The store's own logo for light grounds, or null for the wordmark. */
  logo: StoreLogo | null
  /** The same for dark grounds. */
  logoDark: StoreLogo | null
}

export function brandOf(settings: Pick<SiteSettings, 'store'>): Brand {
  const { name, wordmark, logo, logoDark } = settings.store
  return { name, wordmark, logo, logoDark }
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
  const { hours } = contact.clientServices
  return {
    phoneHref: telHref(contact.clientServices.phone),
    /** Customer care's opening hours inside a sentence, and on a line of their own. */
    hours: midSentence(hours),
    hoursAlone: hours.charAt(0).toUpperCase() + hours.slice(1),
    /** The address of a WhatsApp chat with customer care, or null while WhatsApp is not offered. */
    whatsappHref: contact.whatsapp.on ? whatsappHref(whatsappNumber(contact)) : null,
    sellerStateCode: sellerStateCode(contact.gstin),
  }
}

export { hexSchema, linkSchema }

/**
 * The announcement from its office form's fields (`on`, `text`, `shortText`, `link.label`,
 * `link` for its address, which is chosen or typed, `checkout`; the same after `days.` for the one
 * for certain days, with `days.from` and `days.until`), ready for its schema. A switch sends "on" or nothing.
 */
export function announcementFromForm(form: Record<string, unknown>): unknown {
  const text = (name: string) => (typeof form[name] === 'string' ? (form[name] as string) : undefined)
  const on = (name: string) => form[name] === 'on' || form[name] === 'true'
  const part = (at: string) => ({ on: on(`${at}on`), text: text(`${at}text`), shortText: text(`${at}shortText`), link: { label: text(`${at}link.label`), href: text(`${at}link`) } })
  return { ...part(''), checkout: on('checkout'), days: { ...part('days.'), from: text('days.from'), until: text('days.until') } }
}
