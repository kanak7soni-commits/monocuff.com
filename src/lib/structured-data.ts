/**
 * Structured data (schema.org JSON-LD) for search engines. Pure builders: give them catalogue or
 * content data and render the result with `<JsonLd data={…} />` from '@/ui/JsonLd'.
 *
 *   Root layout or home      siteJsonLd(settings)                  Organization + WebSite (with search)
 *   Product page             productJsonLd(product, settings, { stock })  Product, Offer, AggregateRating
 *   Any page with a trail    breadcrumbJsonLd(items)               BreadcrumbList (same items as <Breadcrumbs>)
 *   Journal story            articleJsonLd(story)                  Article
 *   FAQs                     faqJsonLd(items)                      FAQPage
 *
 * Every address is absolute, built from SITE_URL. Amounts go out as decimal strings in rupees
 * ("68500.00"), never formatted. Company details, policies and delivery times are the store's live
 * settings (src/server/site getSettings()), passed in, so a change made in the office reaches the
 * structured data too.
 */

import { store } from '@/theme/store'
import { daysByZone } from './delivery'
import { absoluteUrl, canonicalUrl } from './metadata'
import { assertPaise, type Paise } from './money'
import { deliveryFeeFor } from './pricing'
import { lowStockOf } from './product-display'
import { itemReturns, returnsSentence, returnTerms, sendingSentences, type ItemReturns } from './return-terms'
import { shopRules } from './shop-rules'
import type { SiteSettings } from './site/settings'

/** The settings the organisation and website nodes describe. */
export type OrganizationSettings = Pick<SiteSettings, 'store' | 'contact' | 'menus'>
/** The settings a product's offer follows: the name, the return window, and the delivery days, with the home state they are counted from. */
export type OfferSettings = Pick<SiteSettings, 'store' | 'contact' | 'policies' | 'delivery'>

/** Prices are in rupees throughout (fixed in code: src/server/site/README.md). */
const CURRENCY = store.currency

const SCHEMA = 'https://schema.org'

/** A JSON-LD node. Fields left `undefined` are dropped when serialised. */
export interface JsonLdNode {
  '@type': string | string[]
  '@id'?: string
  [key: string]: unknown
}

/** A top-level JSON-LD document: one node with a context, or a `@graph` of nodes. */
export type JsonLdDocument = (JsonLdNode & { '@context': typeof SCHEMA }) | { '@context': typeof SCHEMA; '@graph': JsonLdNode[] }

/* ───────────────────────── Serialising ───────────────────────── */

/**
 * JSON for a `<script type="application/ld+json">` element. `<`, `>` and `&` are written as
 * Unicode escapes so text from the catalogue can never close the script element or open a
 * comment, and U+2028/U+2029 are escaped for older JavaScript parsers. The result is still the
 * same JSON value.
 */
export function serializeJsonLd(data: JsonLdDocument | JsonLdDocument[]): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

/* ───────────────────────── Small helpers ───────────────────────── */

/** Paise as a decimal rupee string for structured data: 68_500_00 → "68500.00", 12_345_50 → "12345.50". */
export function paiseToDecimal(amount: Paise): string {
  assertPaise(amount)
  const abs = Math.abs(amount)
  return `${amount < 0 ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`
}

export type Availability = 'InStock' | 'LimitedAvailability' | 'OutOfStock'

/** Total units from a count or from `getStock()`'s map of variant id to units. */
export function stockUnits(stock: number | Readonly<Record<number, number>>): number {
  if (typeof stock === 'number') return Math.max(0, stock)
  return Object.values(stock).reduce((total, units) => total + Math.max(0, units), 0)
}

/** OutOfStock at 0 units, LimitedAvailability up to `lowStock` (what customers are told is low; 0 for never), otherwise InStock. */
export function availabilityFor(units: number, lowStock: number): Availability {
  if (units <= 0) return 'OutOfStock'
  if (units <= lowStock) return 'LimitedAvailability'
  return 'InStock'
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const

function to24h(hour: string, minutes: string | undefined, meridiem: string): string {
  let h = Number(hour) % 12
  if (meridiem.toLowerCase() !== 'am') h += 12
  return `${String(h).padStart(2, '0')}:${minutes ?? '00'}`
}

/**
 * Opening hours from the house-style sentence in the settings' customer care hours:
 * "Monday to Saturday, 10 am to 7 pm IST" → Monday…Saturday, 10:00 to 19:00 ("12 noon" is 12:00).
 * Returns null when the sentence is in another form, so the hours are simply left out.
 */
export function parseOpeningHours(text: string): { dayOfWeek: string[]; opens: string; closes: string } | null {
  const day = WEEKDAYS.join('|')
  const time = '(\\d{1,2})(?:[.:](\\d{2}))?\\s*(am|pm|noon)'
  const match = new RegExp(`^(${day}) to (${day}),?\\s+${time} to ${time}`, 'i').exec(text.trim())
  if (!match) return null
  const [, from, to, oh, om, omer, ch, cm, cmer] = match
  const start = WEEKDAYS.findIndex((d) => d.toLowerCase() === from!.toLowerCase())
  const end = WEEKDAYS.findIndex((d) => d.toLowerCase() === to!.toLowerCase())
  const days: string[] = []
  for (let i = start; ; i = (i + 1) % 7) {
    days.push(WEEKDAYS[i]!)
    if (i === end) break
  }
  return { dayOfWeek: days, opens: to24h(oh!, om, omer!), closes: to24h(ch!, cm, cmer!) }
}

/**
 * A PostalAddress from an Indian address line ending "City, State 400001":
 * "14 Rampart Row, Kala Ghoda, Mumbai, Maharashtra 400001". Other forms go in streetAddress whole.
 */
export function postalAddress(text: string, country = 'IN'): JsonLdNode {
  const match = /^(.+),\s*([^,]+),\s*([^,]+?)\s+(\d{6})$/.exec(text.trim())
  if (!match) return { '@type': 'PostalAddress', streetAddress: text.trim(), addressCountry: country }
  const [, street, locality, region, postalCode] = match
  return {
    '@type': 'PostalAddress',
    streetAddress: street!.trim(),
    addressLocality: locality!.trim(),
    addressRegion: region!.trim(),
    postalCode,
    addressCountry: country,
  }
}

/* ───────────────────────── Organisation and website ───────────────────────── */

/** Stable node ids, so other nodes can point at the organisation and website. */
export const organizationId = () => `${absoluteUrl('/')}#organization`
export const websiteId = () => `${absoluteUrl('/')}#website`

/** A short reference to the organisation, for `seller`, `publisher` and `brand`. */
function organizationRef(name: string): JsonLdNode {
  return { '@type': 'Organization', '@id': organizationId(), name }
}

/** The business: names, address, GSTIN, customer care and the Grievance Officer. */
export function organizationNode(settings: OrganizationSettings): JsonLdNode {
  const { contact } = settings
  const { social } = settings.menus
  const cs = contact.clientServices
  const go = contact.grievanceOfficer
  const hours = parseOpeningHours(cs.hours)
  return {
    '@type': 'Organization',
    '@id': organizationId(),
    name: settings.store.name,
    ...(settings.store.logo ? { logo: absoluteUrl(settings.store.logo.src) } : {}),
    legalName: contact.legalName,
    url: absoluteUrl('/'),
    ...(social.length > 0 ? { sameAs: social.map((link) => link.href) } : {}),
    email: cs.email,
    telephone: cs.phone,
    taxID: contact.gstin,
    address: postalAddress(contact.registeredOffice),
    areaServed: { '@type': 'Country', name: 'India' },
    contactPoint: [
      {
        '@type': 'ContactPoint',
        contactType: 'customer service',
        telephone: cs.phone,
        email: cs.email,
        areaServed: 'IN',
        availableLanguage: ['English'],
        hoursAvailable: hours ? { '@type': 'OpeningHoursSpecification', ...hours } : undefined,
      },
      {
        '@type': 'ContactPoint',
        contactType: 'grievance officer',
        name: go.name,
        telephone: go.phone,
        email: go.email,
        areaServed: 'IN',
      },
    ],
  }
}

/** The website, with the site search (/search?q=…) as a SearchAction. */
export function websiteNode(settings: Pick<SiteSettings, 'store'>): JsonLdNode {
  return {
    '@type': 'WebSite',
    '@id': websiteId(),
    url: absoluteUrl('/'),
    name: settings.store.name,
    inLanguage: 'en-IN',
    publisher: { '@id': organizationId() },
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: `${absoluteUrl('/search')}?q={search_term_string}` },
      'query-input': 'required name=search_term_string',
    },
  }
}

export function organizationJsonLd(settings: OrganizationSettings): JsonLdDocument {
  return { '@context': SCHEMA, ...organizationNode(settings) }
}

export function websiteJsonLd(settings: Pick<SiteSettings, 'store'>): JsonLdDocument {
  return { '@context': SCHEMA, ...websiteNode(settings) }
}

/** Organization and WebSite together, once per page (the root layout or the home pages). */
export function siteJsonLd(settings: OrganizationSettings): JsonLdDocument {
  return { '@context': SCHEMA, '@graph': [organizationNode(settings), websiteNode(settings)] }
}

/* ───────────────────────── Product ───────────────────────── */

/** The fields of a catalogue product that structured data uses (ProductData satisfies it). */
export interface ProductLdInput {
  slug: string
  name: string
  fabricLine: string
  summary: string
  side: 'women' | 'men' | 'unisex'
  price: Paise
  /** The "was" price of an announced reduction (src/lib/prior-price.ts). */
  priorPrice: Paise | null
  /** In tenths of a star: 48 is 4.8 out of 5. */
  rating: number | null
  reviewCount: number
  category: { name: string }
  fabric: { name: string } | null
  colours: readonly { name: string }[]
  details: { styleCode: string; countryOfOrigin: string } & ItemReturns
  images: readonly { src: string; role: string }[]
}

export interface ProductLdOptions {
  /**
   * Units in stock across every size and colour, or `getStock()`'s map. Stock is read at
   * request time, so render the product's JSON-LD inside the Suspense boundary that reads it.
   * Leave it out when unknown and availability is omitted.
   */
  stock?: number | Readonly<Record<number, number>>
  /** The product page's path; defaults to /products/<slug>. */
  path?: string
  /** The published reviews the page shows; left out of the data while there are none. */
  reviews?: readonly ReviewLdInput[]
}

/** The parts of a published review that structured data states, as the page shows them. */
export interface ReviewLdInput {
  rating: number
  title: string | null
  body: string
  /** "Meera I." */
  name: string
  writtenAt: Date
}

const GENDER = { women: 'female', men: 'male', unisex: 'unisex' } as const

/** Photographs only (no technical flats or SVGs), main image first, absolute URLs. */
function productImageUrls(images: ProductLdInput['images']): string[] {
  const photos = images.filter((i) => i.role !== 'flat' && !i.src.toLowerCase().endsWith('.svg'))
  const ordered = [...photos.filter((i) => i.role === 'main'), ...photos.filter((i) => i.role !== 'main')]
  return ordered.map((i) => absoluteUrl(i.src))
}

/**
 * Returns within the return window, always as a parcel (`ReturnByMail`, the vocabulary's only word for
 * it): collected by the courier, free or for the shop's fee, or sent by the customer, who then pays the
 * courier (what the shop repays of it is in the description) and any fee besides. A return through our
 * fault costs nothing either way. An item that can only be exchanged, or not at all, is described as not
 * returnable: there is no refund.
 */
export function returnPolicyNode(settings: Pick<SiteSettings, 'policies'>, item: ItemReturns = {}): JsonLdNode {
  if (item.noReturns || item.exchangeOnly) return { '@type': 'MerchantReturnPolicy', applicableCountry: 'IN', returnPolicyCategory: `${SCHEMA}/MerchantReturnNotPermitted` }
  const terms = returnTerms(settings.policies)
  const fee = { '@type': 'MonetaryAmount', value: paiseToDecimal(terms.fee), currency: CURRENCY }
  const free = `${SCHEMA}/FreeReturn`
  return {
    '@type': 'MerchantReturnPolicy',
    description: [returnsSentence(terms), sendingSentences(terms)].filter(Boolean).join(' '),
    applicableCountry: 'IN',
    returnPolicyCategory: `${SCHEMA}/MerchantReturnFiniteReturnWindow`,
    merchantReturnDays: terms.days,
    returnMethod: `${SCHEMA}/ReturnByMail`,
    ...(terms.by === 'customer'
      ? { returnFees: `${SCHEMA}/ReturnFeesCustomerResponsibility`, returnLabelSource: `${SCHEMA}/ReturnLabelCustomerResponsibility`, ...(terms.fee > 0 ? { restockingFee: fee } : {}), itemDefectReturnFees: free }
      : terms.fee > 0
        ? { returnFees: `${SCHEMA}/ReturnShippingFees`, returnShippingFeesAmount: fee, itemDefectReturnFees: free }
        : { returnFees: free }),
  }
}

/**
 * Standard delivery across India for one piece at this price: free from the free-delivery threshold,
 * the standard fee below it (src/lib/pricing.ts); dispatched after the days it takes to prepare an order,
 * then the standard transit times.
 */
export function shippingDetailsNode(settings: Pick<SiteSettings, 'contact' | 'delivery' | 'policies'>, price: Paise): JsonLdNode {
  const days = Object.values(daysByZone(shopRules(settings)))
  return {
    '@type': 'OfferShippingDetails',
    shippingRate: { '@type': 'MonetaryAmount', value: paiseToDecimal(deliveryFeeFor('standard', price, settings.policies)), currency: CURRENCY },
    shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'IN' },
    deliveryTime: {
      '@type': 'ShippingDeliveryTime',
      // Prepared in no time, an order placed after the cut-off still leaves the next working day.
      handlingTime: { '@type': 'QuantitativeValue', minValue: settings.delivery.prepareDays, maxValue: Math.max(1, settings.delivery.prepareDays), unitCode: 'DAY' },
      transitTime: { '@type': 'QuantitativeValue', minValue: Math.min(...days), maxValue: Math.max(...days), unitCode: 'DAY' },
    },
  }
}

export function productJsonLd(product: ProductLdInput, settings: OfferSettings, options: ProductLdOptions = {}): JsonLdDocument {
  const url = canonicalUrl(options.path ?? `/products/${product.slug}`)
  const onSale = product.priorPrice != null && product.priorPrice > product.price
  const priceSpecification: JsonLdNode[] = [
    {
      '@type': 'UnitPriceSpecification',
      price: paiseToDecimal(product.price),
      priceCurrency: CURRENCY,
      valueAddedTaxIncluded: true,
    },
  ]
  if (onSale) {
    priceSpecification.push({
      '@type': 'UnitPriceSpecification',
      priceType: `${SCHEMA}/StrikethroughPrice`,
      price: paiseToDecimal(product.priorPrice!),
      priceCurrency: CURRENCY,
      valueAddedTaxIncluded: true,
    })
  }

  const offer: JsonLdNode = {
    '@type': 'Offer',
    url,
    priceCurrency: CURRENCY,
    price: paiseToDecimal(product.price),
    priceSpecification,
    availability: options.stock === undefined ? undefined : `${SCHEMA}/${availabilityFor(stockUnits(options.stock), lowStockOf(settings.policies).product)}`,
    itemCondition: `${SCHEMA}/NewCondition`,
    seller: organizationRef(settings.store.name),
    hasMerchantReturnPolicy: returnPolicyNode(settings, itemReturns({ details: product.details, onSale: product.priorPrice !== null }, settings.policies)),
    shippingDetails: shippingDetailsNode(settings, product.price),
  }

  const rated = product.rating != null && product.rating > 0 && product.reviewCount > 0
  return {
    '@context': SCHEMA,
    '@type': 'Product',
    '@id': `${url}#product`,
    name: product.name,
    description: product.summary,
    url,
    sku: product.details.styleCode,
    image: productImageUrls(product.images),
    brand: { '@type': 'Brand', name: settings.store.name },
    category: product.category.name,
    material: product.fabric?.name,
    color: product.colours.length ? product.colours.map((c) => c.name).join(', ') : undefined,
    countryOfOrigin: product.details.countryOfOrigin ? { '@type': 'Country', name: product.details.countryOfOrigin } : undefined,
    audience: { '@type': 'PeopleAudience', suggestedGender: GENDER[product.side] },
    offers: offer,
    aggregateRating: rated
      ? {
          '@type': 'AggregateRating',
          ratingValue: (product.rating! / 10).toFixed(1),
          bestRating: '5',
          worstRating: '1',
          reviewCount: product.reviewCount,
        }
      : undefined,
    review:
      rated && options.reviews?.length
        ? options.reviews.map((review) => ({
            '@type': 'Review',
            reviewRating: { '@type': 'Rating', ratingValue: String(review.rating), bestRating: '5', worstRating: '1' },
            author: { '@type': 'Person', name: review.name },
            datePublished: new Date(review.writtenAt).toISOString(),
            name: review.title ?? undefined,
            reviewBody: review.body,
          }))
        : undefined,
  }
}

/* ───────────────────────── Breadcrumbs ───────────────────────── */

/** The same items as the <Breadcrumbs> component: "Home / Oxford shirts / The Oxford Shirt". */
export function breadcrumbJsonLd(items: readonly { label: string; href?: string }[]): JsonLdDocument {
  return {
    '@context': SCHEMA,
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.label,
      item: item.href ? canonicalUrl(item.href) : undefined,
    })),
  }
}

/* ───────────────────────── Journal ───────────────────────── */

/** The fields of a journal story that structured data uses (JournalStory satisfies it). */
export interface ArticleLdInput {
  href: string
  title: string
  description: string
  /** ISO date, "2026-10-16". */
  date: string
  /** ISO date of the last substantive change, when there was one. */
  updated?: string
  author: string
  category?: string
  hero: { src: string; alt?: string }
}

/** `publisher` is the store's name now (`getSettings().store.name`); left out, the starting content's. */
export function articleJsonLd(story: ArticleLdInput, publisher: string = store.name): JsonLdDocument {
  const url = canonicalUrl(story.href)
  return {
    '@context': SCHEMA,
    '@type': 'Article',
    '@id': `${url}#article`,
    headline: story.title.length > 110 ? `${story.title.slice(0, 109).trimEnd()}…` : story.title,
    description: story.description,
    url,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    image: [absoluteUrl(story.hero.src)],
    datePublished: story.date,
    dateModified: story.updated ?? story.date,
    author: [{ '@type': 'Person', name: story.author }],
    publisher: organizationRef(publisher),
    articleSection: story.category,
    inLanguage: 'en-IN',
  }
}

/* ───────────────────────── FAQs ───────────────────────── */

/** Questions and answers as plain text (pass answers through plainText() to drop link markup). */
export function faqJsonLd(items: readonly { question: string; answer: string }[]): JsonLdDocument {
  return {
    '@context': SCHEMA,
    '@type': 'FAQPage',
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })),
  }
}
