/**
 * Pure rules for the product page and the wishlist: the woven "Made in" label, what a garment is
 * called, the breadcrumb trail, the care label's lines, which photographs to show for a colour,
 * the model's note on the first photograph, and the delivery and returns paragraphs. Kept apart
 * from the components so the wording is tested once.
 */

import { hourLabel } from '@/content/facts'
import type { CareInstruction } from '@/server/db/schema'
import { formatINR } from './money'
import { totals } from './pricing'
import { shopRules } from './shop-rules'
import type { SiteSettings } from './site/settings'
import { SHIRT_INDIAN_SIZES, type SizeSystem } from './sizes'
import { breadcrumbRoot, listedSide, MEN_ONLY, type ShopScope } from './sides'

/** The woven label on the buy box: "Made in Portugal", "Made in the UK". */
export function madeInLabel(country: string): string {
  const name = country.trim()
  if (/^(united kingdom|uk|great britain)$/i.test(name)) return 'Made in the UK'
  if (/^united states/i.test(name)) return 'Made in the USA'
  return `Made in ${name}`
}

/**
 * What the garment is called in the size guide ("Shirt, laid flat") and in policy sentences: every
 * piece sized as a shirt is a shirt, whatever its category's address ("linen-shirts", or a new
 * "kurta-shirts"); others are named from the address.
 */
export function garmentWord(categorySlug: string, sizeSystem: SizeSystem): string {
  if (sizeSystem === 'shirt') return 'Shirt'
  if (/coat|jacket/.test(categorySlug)) return 'Coat'
  if (/knit/.test(categorySlug)) return 'Jumper'
  if (/dress/.test(categorySlug)) return 'Dress'
  if (/shirt|blouse/.test(categorySlug)) return 'Shirt'
  if (/trouser/.test(categorySlug)) return 'Trousers'
  return 'Garment'
}

export interface Crumb {
  label: string
  href?: string
}

/**
 * The product page's breadcrumbs, as on the Product board, with the product last and unlinked:
 * "Home / Oxford shirts / The Oxford Shirt". The collection paths are /men/oxford-shirts and so on.
 * A category hidden in Catalogue, Categories (`shown: false`) has no collection on the shop, so its
 * crumb is left out ("Home / The Oxford Shirt") rather than leading to "not found"; the piece stays
 * on sale.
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

/** The fibre lines on the satin care label: "100% virgin wool", "Lining 100% cupro". */
export function careLabelLines(details: { outer?: string; composition: string; lining?: string }): string[] {
  const outer = (details.outer ?? details.composition.replace(/^Outer:\s*/i, '')).split(/[,.]/)[0]?.trim()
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
 * photographed, so the page can say "Photographed in Ink."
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
 * Product photographs belong to their colour (design/MONOCUFF.md §4.5), so a card never mixes a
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
 * ("From the front. The model is 5 ft 10 in (177 cm) and wears size S.").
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
 * ("An illustration until photography is ready.", MONOCUFF.md §2.7), so the gallery says so under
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
export function netQuantity(): string {
  return '1 N'
}

/**
 * The common or generic name of the goods, which "Product details" declares under the Legal
 * Metrology rules beside the product's own name (a name such as "The Striped Oxford" does not say
 * what it is): "Men’s shirt" for a men's piece, the garment word otherwise.
 */
export function genericName(side: 'women' | 'men' | 'unisex', garment: string): string {
  return side === 'men' ? `Men’s ${garment.toLowerCase()}` : garment
}

/**
 * The sizes a product is sold in, for "Product details" (the Legal Metrology rules count a garment's
 * size among its declarations): "S (38), M (40), L (42), XL (44), XXL (46) and 3XL (48), named for the
 * chest in inches", each with the Indian size where the chart has one; "One size" when there is
 * nothing to choose.
 */
export function sizesDeclaration(system: SizeSystem, sizes: readonly string[]): string {
  if (system === 'one-size' || sizes.length === 0) return 'One size'
  const named = sizes.map((size) => (SHIRT_INDIAN_SIZES[size] ? `${size} (${SHIRT_INDIAN_SIZES[size]})` : size))
  const list = named.length === 1 ? named[0]! : `${named.slice(0, -1).join(', ')} and ${named.at(-1)}`
  return sizes.some((size) => SHIRT_INDIAN_SIZES[size]) ? `${list}, named for the chest in inches` : list
}

/**
 * "Delivery & returns", as on the Product board: what delivery costs (free from the threshold, the
 * standard fee below it) and how long it takes, express while it is offered, free returns with the
 * refund window, and whether cash on delivery is offered at this price, with its fee. Every figure is
 * the store's live settings (Settings, Policies and Delivery); whether one piece can be paid in cash
 * is worked out by totals(), as checkout does.
 */
export function deliveryParagraphs(price: number, garment: string, settings: Pick<SiteSettings, 'policies' | 'delivery' | 'contact'>): string[] {
  const { policies, delivery } = settings
  const days = delivery.standardDays
  const piece = garment === 'Garment' ? 'it' : `the ${garment.toLowerCase()}`
  const codMax = formatINR(policies.codMaxOrder)
  const one = totals([{ unitPrice: price, quantity: 1, gstRule: { kind: 'apparel' } }], shopRules(settings))
  const cost =
    policies.standardFee > 0 && policies.freeDeliveryFrom > 0
      ? `Free delivery on orders of ${formatINR(policies.freeDeliveryFrom)} or more, and ${formatINR(policies.standardFee)} on smaller orders.`
      : 'Free delivery across India.'
  const express = policies.expressOn
    ? ` Express next-day delivery is available in ${delivery.expressCities} for ${formatINR(policies.expressFee)} when you order by ${hourLabel(policies.expressCutoffHour)}.`
    : ''
  const fee = policies.codFee > 0 ? `, for a fee of ${formatINR(policies.codFee)}` : ''
  return [
    `${cost} We deliver in ${days.metro} to ${days.rest} working days from dispatch to most PIN codes.${express}`,
    `Free returns within ${policies.returnDays} days, with doorstep pickup. We refund to your original payment method within ${policies.promises.refundWindow} of receiving ${piece}.`,
    one.codAvailable ? `Cash on delivery is available on orders up to ${codMax}${fee}.` : `Cash on delivery is not available on orders above ${codMax}.`,
  ]
}
