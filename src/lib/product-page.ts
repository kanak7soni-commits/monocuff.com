/**
 * Pure rules for the product page and the wishlist: the woven "Made in" label, what a garment is
 * called, the breadcrumb trail, the care label's lines, which photographs to show for a colour,
 * the model's note on the first photograph, and the delivery and returns paragraphs. Kept apart
 * from the components so the wording is tested once.
 */

import type { CareInstruction, ProductDetails } from '@/server/db/schema'
import { fibreParts, fibresLine } from './composition'
import { hourLabel } from './dates'
import { nameInSentence } from './listing'
import { formatINR } from './money'
import { deliveryFeeFor } from './pricing'
import { listed, offeredMethods } from './pay-methods'
import { cashOnDeliveryPhrase, deliveryChargesPhrase, expressChargePhrase } from './product-display'
import { itemReturnsSentence, returnsSentence, returnTerms, sendingSentences, type ItemReturns } from './return-terms'
import { shopRules } from './shop-rules'
import { refundTimes, refundWithin } from './refunds'
import type { PoliciesSettings, SiteSettings } from './site/settings'
import { indianSize, type BodyCharts } from './size-chart'
import type { SizeSystem } from './sizes'
import { dispatchPhrase, workingDaysRange } from './working-days'
import { breadcrumbRoot, listedSide, MEN_ONLY, type ShopScope } from './sides'

/** The woven label on the buy box: "Made in India" (and "Made in the UK", "Made in the USA" with their article). */
export function madeInLabel(country: string): string {
  const name = country.trim()
  if (/^(united kingdom|uk|great britain)$/i.test(name)) return 'Made in the UK'
  if (/^united states/i.test(name)) return 'Made in the USA'
  return `Made in ${name}`
}

/**
 * What the garment is called in the size guide ("Shirt measurements, laid flat") and in policy
 * sentences: a product in a T-shirt category ("t-shirts") is a T-shirt; every other product sized
 * as a shirt, or in a shirt category ("linen-shirts", or a new "kurta-shirts"), is a shirt;
 * anything else the owner adds is a garment.
 */
export function garmentWord(categorySlug: string, sizeSystem: SizeSystem): string {
  if (/(^|-)t-?shirts?\b/.test(categorySlug)) return 'T-shirt'
  return sizeSystem === 'shirt' || /shirt/.test(categorySlug) ? 'Shirt' : 'Garment'
}

/** Whether a category's name bears out what customers read each item is while nobody has entered it: "Linen shirts" for Shirt and "T-shirts" for T-shirt, but not "Sweatshirts" or "Overshirts" for Shirt. */
export function nameSaysType(name: string, type: string): boolean {
  const tShirts = /\bt[ -]?shirts?\b/gi
  if (type === 'T-shirt') return name.search(tShirts) >= 0
  return type === 'Shirt' && /\bshirts?\b/i.test(name.replace(tShirts, ''))
}

/** What one item is called, for the size guide, delivery and Product details: the product's own word, else its category's, else what the category and the sizes say (`garmentWord`). */
export function itemWord(own: string | undefined, category: { slug: string; itemName: string | null }, sizeSystem: SizeSystem): string {
  return own || category.itemName || garmentWord(category.slug, sizeSystem)
}

/** Whether an item is a shirt by its `itemWord`: "Shirt" and "Linen shirt" are, "T-shirt" and "Kurta" are not. */
export function isShirt(word: string): boolean {
  return /(^|\s)shirt$/i.test(word.trim())
}

export interface Crumb {
  label: string
  href?: string
}

/**
 * The product page's breadcrumbs, as on the Product board, with the product last and unlinked:
 * "Home / Oxford shirts / The Oxford Shirt". The collection paths are /men/oxford-shirts and so on.
 * A category hidden in Catalogue, Categories (`shown: false`) has no collection on the shop, nor its
 * products, so its crumb is left out of the page staff look at before showing it ("Home / The Oxford
 * Shirt").
 */
export function productCrumbs(
  product: {
    name: string
    side: 'women' | 'men' | 'unisex'
    category: { slug: string; name: string; shown?: boolean }
  },
  scope: ShopScope = MEN_ONLY,
): Crumb[] {
  const side = listedSide(product.side, scope)
  return [
    breadcrumbRoot(),
    ...(product.category.shown === false ? [] : [{ label: product.category.name, href: `/${side}/${product.category.slug}` }]),
    { label: product.name, href: undefined },
  ]
}

/** The care line in "Fabric & care": "Dry clean only", else the first instruction. */
export function careSummary(care: readonly CareInstruction[]): string | null {
  const dry = care.find((c) => c.symbol === 'dry-clean')
  return (dry ?? care.find((c) => c.symbol === 'hand-wash') ?? care[0])?.label ?? null
}

/**
 * The fibre lines on the satin care label: every fibre Composition declares ("55% linen, 45% cotton";
 * its first words when it gives no percentages), and a lining's as "Lining 100% cotton".
 */
export function careLabelLines(details: { composition: string; lining?: string }): string[] {
  const outer = fibresLine(fibreParts(details.composition)) || details.composition.replace(/^Outer:\s*/i, '').split(/[,.]/)[0]?.trim()
  const lines = outer ? [outer] : []
  if (details.lining && /^\d/.test(details.lining)) lines.push(`Lining ${details.lining}`)
  return lines
}

/** A photograph and the colour it shows (null when it is not tied to one). */
export interface ColouredImage {
  src: string
  role?: string | null
  colourId?: number | null
}

export interface ColourGallery<T> {
  images: T[]
  /** The colour the photographs show, when it is not the colour chosen. */
  shownColourId: number | null
}

/**
 * The photographs for a colour: its own (with any not tied to a colour, such as the drawing), or,
 * when it has none, those of the first colour that has. `shownColourId` then names the colour
 * photographed, so the page can say "Shown in Ink."
 */
export function galleryForColour<T extends ColouredImage>(
  images: readonly T[],
  colourId: number,
  colourOrder: readonly number[],
): ColourGallery<T> {
  const tied = (id: number) => images.filter((image) => image.colourId === id)
  const shared = (image: T) => image.colourId == null
  if (tied(colourId).length) return { images: images.filter((i) => i.colourId === colourId || shared(i)), shownColourId: null }
  const fallback = colourOrder.find((id) => tied(id).length > 0)
  if (fallback === undefined) return { images: [...images], shownColourId: null }
  return { images: images.filter((i) => i.colourId === fallback || shared(i)), shownColourId: fallback }
}

/**
 * The photographs that stand for a product in one colour: on a card (no colour: the photographs for
 * every colour, else the first colour's) and on a bag line (the colour chosen, else as a card).
 * Product photographs belong to their colour (design/STITCHFORD.md §4.5), so a card never mixes a
 * main of one colour with the second view of another: the second view is the main's colour's, or
 * one for every colour. `images` in gallery order; `colourOrder` the product's colours in order.
 */
export function leadPhotographs<T extends ColouredImage>(
  images: readonly T[],
  colourOrder: readonly number[],
  colourId?: number | null,
): { main: T | null; alternate: T | null } {
  const of = (role: string, colour: number | null) => images.find((image) => image.role === role && (image.colourId ?? null) === colour)
  const main =
    (colourId != null ? of('main', colourId) : undefined) ??
    of('main', null) ??
    colourOrder.map((id) => of('main', id)).find(Boolean) ??
    images.find((image) => image.role === 'main') ??
    null
  if (!main) return { main: null, alternate: null }
  const colour = main.colourId ?? null
  return { main, alternate: of('alternate', colour) ?? (colour != null ? of('alternate', null) : undefined) ?? null }
}

/**
 * Adds the model's height and size to the first photograph's caption, as the Product board does
 * ("Front view. The model is 5 ft 10 in (177 cm) and wears size S.").
 */
export function withModelNote<T extends { role?: string | null; caption?: string | null }>(
  images: readonly T[],
  note: string | null,
): T[] {
  if (!note) return [...images]
  const first = images.findIndex((image) => image.role !== 'flat' && image.role !== 'detail')
  return images.map((image, index) =>
    index === first ? { ...image, caption: [image.caption?.trim(), note].filter(Boolean).join(' ') } : image,
  )
}

/**
 * Ends the caption of each colour's main photograph that is a generated stand-in with `note`
 * ("Image for illustration purposes only.", STITCHFORD.md §2.7), so the gallery says so under
 * the first frame of whichever colour is chosen; the other views of a colour are the same kind of
 * picture and are not captioned again. `isIllustration` tells a stand-in from a photograph.
 */
export function withIllustrationNotes<T extends { src: string; role?: string | null; caption?: string | null }>(
  images: readonly T[],
  isIllustration: (src: string) => boolean,
  note: string,
): T[] {
  return images.map((image) =>
    image.role === 'main' && isIllustration(image.src) ? { ...image, caption: [image.caption?.trim(), note].filter(Boolean).join(' ') } : image,
  )
}

/** The net quantity for "Product details", as the Legal Metrology rules write a count: "1 N" (one number). */
export function netQuantity(pieces = 1): string {
  return `${pieces} N`
}

/**
 * Who made, packed or imported a product and who sells it, for Product details (Legal Metrology:
 * goods made in India name their manufacturer, imported goods their importer). A product may name
 * its own; if it does not, the manufacturer of the shop's clothing is read (Settings, Contact and
 * legal), which imported goods leave out; without either, the store itself is both.
 */
export function makerRows(
  details: Pick<ProductDetails, 'maker' | 'manufactureMonth' | 'importMonth'>,
  contact: Pick<SiteSettings['contact'], 'legalName' | 'registeredOffice' | 'maker'>,
): { term: string; text: string }[] {
  const imported = Boolean(details.importMonth && !details.manufactureMonth)
  const store = `${contact.legalName}, ${contact.registeredOffice}`
  const maker = details.maker ?? (!imported && contact.maker.name ? contact.maker : null)
  if (!maker) return [{ term: imported ? 'Imported and marketed by' : 'Manufactured and marketed by', text: store }]
  return [
    { term: imported ? 'Imported by' : 'Manufactured or packed by', text: `${maker.name}, ${maker.address}` },
    { term: 'Marketed by', text: store },
  ]
}

/**
 * The common or generic name of the goods, which "Product details" declares under the Legal
 * Metrology rules beside the product's own name (a name such as "The Striped Oxford" does not say
 * what it is): "Men’s shirt" or "Men’s T-shirt" for a men's piece, the garment word otherwise.
 */
export function genericName(side: 'women' | 'men' | 'unisex', garment: string): string {
  return side === 'men' ? `Men’s ${nameInSentence(garment)}` : garment
}

/**
 * The sizes a product is sold in, for "Product details" (the Legal Metrology rules count a garment's
 * size among its declarations): "S (38), M (40), L (42), XL (44), XXL (46) and 3XL (48). The number in
 * brackets is the chest size in inches.", each with the Indian size where the live chart has one; "One
 * size" when there is nothing to choose.
 */
export function sizesDeclaration(system: SizeSystem, sizes: readonly string[], charts: BodyCharts): string {
  if (system === 'one-size' || sizes.length === 0) return 'One size'
  const numbers = sizes.map((size) => indianSize(system, size, charts))
  const named = sizes.map((size, index) => (numbers[index] ? `${size} (${numbers[index]})` : size))
  const list = named.length === 1 ? named[0]! : `${named.slice(0, -1).join(', ')} and ${named.at(-1)}`
  return numbers.some(Boolean) ? `${list}. The number in brackets is the chest size in inches.` : list
}

/** When the refund arrives, for each payment method offered: "Refunds are made to your original payment method after we receive the shirt: within 3 working days for UPI, and within 5 to 7 working days for cards and net banking." */
function refundSentence(policies: PoliciesSettings, piece: string): string {
  const offered = offeredMethods(policies)
  const online = offered.flatMap((m) => (m === 'card' ? ['cards'] : m === 'netbanking' ? ['net banking'] : []))
  // Cash on delivery is refunded to a UPI ID or a bank account.
  const banks = listed(online, 'and') || (offered.includes('cod') ? 'bank accounts' : '')
  const times = !offered.includes('upi') ? [refundWithin('slow', policies.promises)] : banks ? refundTimes(policies.promises, banks) : [refundWithin('fast', policies.promises)]
  return `Refunds are made to your original payment method ${times.length > 1 ? `after we receive ${piece}: ${times.join(', and ')}` : `${times[0]} after we receive ${piece}`}.`
}

/**
 * "Delivery & returns", as on the Product board: what delivery costs (free from the threshold, the
 * standard fee below it) and how long it takes, express while it is offered, the return promise (with
 * who pays the courier, when customers send the parcel) and the refund window, and whether cash on delivery is offered at this price, with its fee. The delivery
 * charge and cash on delivery are worded as the help pages word them (src/lib/product-display.ts).
 * Every figure is the store's live settings (Settings, Policies and Delivery); whether one piece can
 * be paid in cash follows what its delivery costs (`deliveryFeeFor`), as at checkout.
 */
export function deliveryParagraphs(price: number, garment: string, settings: Pick<SiteSettings, 'policies' | 'delivery' | 'contact'>, item: ItemReturns = {}): string[] {
  const { policies, delivery } = settings
  const days = delivery.standardDays
  const piece = garment === 'Garment' ? 'the item' : `the ${nameInSentence(garment)}`
  const terms = returnTerms(policies)
  const deliveryFee = deliveryFeeFor('standard', price, shopRules(settings))
  const express = policies.expressOn
    ? ` Express next-day delivery is available in ${delivery.expressCities} for ${expressChargePhrase(policies)} when you order by ${hourLabel(policies.expressCutoffHour)}.`
    : ''
  const tooMuch = price + deliveryFee > policies.codMaxOrder
  // Nothing about cash on delivery while it is not offered.
  const cash = !offeredMethods(policies).includes('cod') ? [] : [tooMuch ? `Cash on delivery is not available on orders above ${formatINR(policies.codMaxOrder)}.` : `${cashOnDeliveryPhrase(policies)}.`]
  return [
    `Standard delivery is ${deliveryChargesPhrase(policies)}. Orders are dispatched ${dispatchPhrase(delivery)}. Delivery to most PIN codes takes ${workingDaysRange([days.metro, days.sameState, days.rest])} from dispatch.${express}`,
    `${itemReturnsSentence(item) ?? [returnsSentence(terms), sendingSentences(terms)].filter(Boolean).join(' ')} ${refundSentence(policies, piece)}`,
    ...cash,
  ]
}
