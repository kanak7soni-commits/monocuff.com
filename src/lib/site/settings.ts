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
import { altSchema, count, cropSchema, hexSchema, HREF_PROBLEM, hrefSchema, hrefShapeAllowed, isoDateSchema, isPhotoAddress, line, linkKind, linkSchema, paise, photoSrcSchema, productSlugSchema } from './fields'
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

/*
 * Stitchford has no atelier to visit (STITCHFORD.md §8): the atelier's name and addresses are gone, and
 * a contact document stored with them still parses (a plain object drops the keys it no longer has)
 * and is saved again without them. Returns sent by courier go to the registered office.
 */
const contactFields = z.object({
  legalName: line('the legal name', 120),
  registeredOffice: line('the registered office', 200),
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
})

/** A toll-free telephone number does not stand in for the WhatsApp number: the shop's chats open with a number its owner has entered for them. */
export const contactSettingsSchema = contactFields.superRefine((value, ctx) => {
  if (value.whatsapp.on && !value.whatsapp.phone && tollFree(value.clientServices.phone)) {
    ctx.addIssue({ code: 'custom', path: ['whatsapp', 'phone'], message: 'The telephone number is toll-free. Please enter the number you use for WhatsApp.' })
  }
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
 * free-delivery threshold and the express switch came after the first stored documents, so a
 * document saved before them reads them as their starting values (src/theme/store.ts) and is saved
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
} as const

/** A stored Policies document with the keys added after it was saved, at their starting values. */
function withKeysAddedLater(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const missing = Object.entries(POLICIES_ADDED_LATER).filter(([key]) => !Object.hasOwn(value, key))
  return missing.length ? { ...Object.fromEntries(missing), ...value } : value
}

export const policiesSettingsSchema = z.preprocess(
  withKeysAddedLater,
  z.object({
    returnDays: count('the days to return', 7, 365),
    /** Standard delivery is free when the goods, after any discount, come to this or more (₹0: always free). */
    freeDeliveryFrom: paise('the order value for free delivery', 1_00_000),
    /** Standard delivery below that amount. */
    standardFee: paise('the standard delivery fee', 1_000),
    /** Next-day express delivery is offered (to the PIN codes of Settings, Delivery) only while this is on. */
    expressOn: z.boolean({ error: 'Choose whether express delivery is offered.' }),
    expressFee: paise('the express delivery fee', 10_000),
    /** Express orders placed before this hour (24-hour clock, IST) go out the same day. */
    expressCutoffHour: count('the express cut-off time', 8, 20),
    upiMaxPerTransaction: paise('the maximum UPI payment', 5_00_000),
    /** Cash on delivery for orders up to this: the goods after any discount and the delivery, not its own fee. */
    codMaxOrder: paise('the maximum cash on delivery order', 5_00_000),
    /** Added to an order paid in cash on delivery. */
    codFee: paise('the cash on delivery fee', 1_000),
    promises: promisesSchema,
  }),
)
export type PoliciesSettings = z.output<typeof policiesSettingsSchema>

/* ───────────────────────── Delivery ───────────────────────── */

const prefixes = (what: string, min: number) =>
  z
    .array(z.string().trim().regex(/^\d{2,6}$/, 'Enter only the first 2 to 6 digits of each PIN code.'))
    .min(min, `Enter the first digits of at least one PIN code for ${what}.`)
    .max(80, `Enter up to 80 entries for ${what}.`)
    .refine((values) => new Set(values).size === values.length, 'Each entry must be different.')

export const deliverySettingsSchema = z
  .object({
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
    carrier: line('the courier', 40),
  })
  .superRefine((value, ctx) => {
    const both = value.expressPrefixes.filter((p) => value.remotePrefixes.includes(p))
    if (both.length) ctx.addIssue({ code: 'custom', path: ['remotePrefixes'], message: `${both.join(', ')} cannot be both express and remote.` })
  })
export type DeliverySettings = z.output<typeof deliverySettingsSchema>

/* ───────────────────────── Announcement ───────────────────────── */

/** One line of text up to `max` characters, empty when left out; `what` names it in messages. */
const optionalLine = (what: string, max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep ${what} to ${max} characters.`)
    .refine((value) => !/[\r\n]/.test(value), `Keep ${what} on one line.`)
    .default('')

/** A day that may be left empty ("2026-11-14"). */
const optionalDay = z
  .union([z.literal('').transform(() => null), isoDateSchema], { error: 'Enter the date as a day, month and year.' })
  .nullish()
  .transform((value) => value ?? null)

export const announcementSettingsSchema = z
  .object({
    /** Shown above the header on every page; off hides the bar, and its words are not checked. */
    on: z.boolean({ error: 'Choose whether the announcement is shown.' }),
    /** From 768 px, with the link after it. */
    text: optionalLine('the full text', 140),
    /** Phones: one line, which is itself the link. Empty: the full text. */
    shortText: optionalLine('the short text for phones', 60),
    /** Both parts, or neither: then the line has no link. */
    link: z.object({ label: optionalLine('the link text', 32), href: optionalLine('the link address', 300) }).default({ label: '', href: '' }),
    /** The first and last day it is shown (Indian time); null: from now, until it is changed. */
    from: optionalDay,
    until: optionalDay,
    /** Shown above the header of checkout too, without its link. */
    checkout: z.boolean().default(false),
  })
  .superRefine((value, ctx) => {
    if (!value.on) return
    const problem = (path: string[], message: string) => ctx.addIssue({ code: 'custom', path, message })
    if (!value.text) problem(['text'], 'Enter the full text.')
    if (value.link.href && !value.link.label) problem(['link', 'label'], 'Enter the link text, or remove the link address.')
    if (value.link.label && !value.link.href) problem(['link', 'href'], 'Enter the link address, or remove the link text.')
    if (value.link.href && !hrefShapeAllowed(value.link.href)) problem(['link', 'href'], HREF_PROBLEM)
    if (value.from && value.until && value.until < value.from) problem(['until'], 'Choose a last day on or after the first day.')
  })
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

export const navItemSchema = menuLink(32)
  .extend({
    /** The Sale item, in the sale colour. */
    emphasis: z.literal('sale').optional(),
    /** Left out: a link to a category opens the automatic panel, any other link none. */
    panel: menuPanelSchema.optional(),
  })
  // The phone menu always left the journal out of its first list before links could say where they show.
  .transform((item) => (item.show === undefined && item.href === '/journal' ? { ...item, show: 'computers' as const } : item))
export type SiteNavItem = z.output<typeof navItemSchema>

const navList = <Link extends z.ZodType>(what: string, link: Link, max: number) =>
  z.array(link).min(1, `Add at least one link to ${what}.`).max(max, `Keep ${what} to ${max} links.`)

/** The services a social media address may be for, as the office lists them and as customers hear each link named. */
export const SOCIAL_SERVICES = { instagram: 'Instagram', facebook: 'Facebook', youtube: 'YouTube', x: 'X', pinterest: 'Pinterest', linkedin: 'LinkedIn', other: 'Other' } as const
export type SocialService = keyof typeof SOCIAL_SERVICES
const SOCIAL_KEYS = Object.keys(SOCIAL_SERVICES) as [SocialService, ...SocialService[]]

const socialSchema = z
  .object({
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
  })
  .superRefine((value, ctx) => {
    if (value.service === 'other' && !value.name) ctx.addIssue({ code: 'custom', path: ['name'], message: 'Enter the name of the service, for example Threads.' })
  })
  .transform((value) => ({ ...value, name: value.service === 'other' ? value.name : '' }))
export type SocialLink = z.output<typeof socialSchema>

/** What a social media link is called: "Instagram", or the name given for another service. */
export function socialName(link: Pick<SocialLink, 'service' | 'name'>): string {
  return link.service === 'other' ? link.name : SOCIAL_SERVICES[link.service]
}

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
  menuLinks: z.array(menuLink(48)).max(10, 'Keep the phone menu to 10 links.'),
  /** The number of items beside each category in the menu's panels, the phone menu and search. */
  itemCounts: z.boolean({ error: 'Choose whether the number of items is shown.' }).default(true),
  /** Offered in the search dialog and when a search finds nothing. */
  popularSearches: z
    .array(z.object({ label: line('the label', 32), query: line('the search term', 40) }))
    .max(8, 'Add up to 8 popular searches.'),
  /** The store's pages on social media, in order: named icons in the footer and the phone menu, and `sameAs` for search engines. */
  social: z.array(socialSchema).max(6, 'Add up to 6 social media pages.').default([]),
  footer: z.object({
    newsletter: z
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
    columns: z
      .array(z.object({ title: line('the column heading', 32), links: navList('a footer column', menuLink(48), 10) }))
      .min(1, 'Add at least one footer column.')
      .max(4, 'Add up to 4 footer columns.'),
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
  return {
    phoneHref: telHref(contact.clientServices.phone),
    /** The address of a WhatsApp chat with customer care, or null while WhatsApp is not offered. */
    whatsappHref: contact.whatsapp.on ? whatsappHref(whatsappNumber(contact)) : null,
    sellerStateCode: sellerStateCode(contact.gstin),
  }
}

export { hexSchema, linkSchema }

/**
 * The announcement from its office form's fields (`on`, `text`, `shortText`, `link.label`,
 * `link.href`, `from`, `until`, `checkout`), ready for its schema. A switch sends "on" or nothing.
 */
export function announcementFromForm(form: Record<string, unknown>): unknown {
  const text = (name: string) => (typeof form[name] === 'string' ? (form[name] as string) : undefined)
  return {
    on: form.on === 'on' || form.on === 'true',
    text: text('text'),
    shortText: text('shortText'),
    link: { label: text('link.label'), href: text('link.href') },
    from: text('from'),
    until: text('until'),
    checkout: form.checkout === 'on',
  }
}
