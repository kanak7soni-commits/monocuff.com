/**
 * Small pure rules for how a product reads on cards and in the buy box: the woven label, the
 * colour summary, the stock lines and the image `sizes` for a grid. Kept here, apart from the
 * components, so the wording is tested once and every page says the same thing.
 */

import { inSentence } from '@/ui/ShopTheLook/words'
import { store } from '@/theme/store'
import { formatINR } from './money'
import { offeredMethods, type PayPolicies } from './pay-methods'
import type { PoliciesSettings, SiteSettings } from './site/settings'
import { ONE_SIZE } from './sizes'

/**
 * When customers read that stock is low (Settings, Policies): this many or fewer left in a size ("Only
 * 2 left"), and in a whole product across its sizes. 0 when they are not told.
 */
export interface LowStock {
  size: number
  product: number
}

export function lowStockOf(policies: Pick<PoliciesSettings, 'lowStockShown' | 'lowStockSize' | 'lowStockProduct'>): LowStock {
  return policies.lowStockShown ? { size: policies.lowStockSize, product: policies.lowStockProduct } : { size: 0, product: 0 }
}

/** What a shop starts with: the styleguide's and the tests' numbers; the shop reads its settings. */
export const STARTING_LOW_STOCK: LowStock = { size: 2, product: 3 }

/* ───────────────────────── Woven label ───────────────────────── */

export interface CardLabel {
  text: string
  /** Sale is set in red; every other label in ink. */
  tone: 'default' | 'sale'
}

/**
 * The one woven label a card may carry. The catalogue already picks it (Low stock, then Sale,
 * then the product's own label); this only normalises it and sets the tone. Blank labels and
 * anything that is not a short fact are dropped rather than printed.
 */
export function cardLabel(label: string | null | undefined): CardLabel | null {
  const text = label?.trim()
  if (!text || text.length > 24) return null
  return { text, tone: text.toLowerCase() === 'sale' ? 'sale' : 'default' }
}

/* ───────────────────────── Colours ───────────────────────── */

export interface ColourSummary {
  /** Up to four chips, the photographed colour first. */
  chips: { name: string; hex: string }[]
  /** "3 colours", or the colour's name when there is only one ("Brown check"). */
  text: string
}

const MAX_CHIPS = 4

export function colourSummary(colours: readonly { name: string; hex: string }[]): ColourSummary | null {
  if (colours.length === 0) return null
  const chips = colours.slice(0, MAX_CHIPS).map(({ name, hex }) => ({ name, hex }))
  const text = colours.length === 1 ? colours[0]!.name : `${colours.length} colours`
  return { chips, text }
}

/** "The Oxford Shirt in Pink": a product named with the colour that is meant, when it comes in more than one. */
export function nameInColour(name: string, colour: string | null | undefined, colours: number): string {
  return colour && colours > 1 ? `${name} in ${colour}` : name
}

/** "The Oxford Shirt in Oxford cotton", as a page's title or a caption has it; "The Denim Shirt" alone, whose name says its fabric already. */
export function nameWithFabric(name: string, fabricLine: string): string {
  const fabric = fabricLine.trim().replace(/^in\s+/i, '')
  const said = ` ${name} `.toLowerCase().includes(` ${fabric.toLowerCase()} `)
  return !fabric || said ? name : `${name} ${fabricLine.trim()}`
}

/* ───────────────────────── Stock ───────────────────────── */

export interface SizeStock {
  size: string
  stock: number
}

/** Adds up the stock of each size across colours, keeping the sizes in the order given. */
export function stockBySize(rows: readonly SizeStock[]): SizeStock[] {
  const totals = new Map<string, number>()
  for (const { size, stock } of rows) totals.set(size, (totals.get(size) ?? 0) + Math.max(0, stock))
  return [...totals].map(([size, stock]) => ({ size, stock }))
}

/** The note under a size button: "Only 2 left", "Sold out", or nothing. */
export function sizeStockNote(stock: number, low: LowStock): 'Sold out' | `Only ${number} left` | null {
  if (stock <= 0) return 'Sold out'
  if (stock <= low.size) return `Only ${stock} left`
  return null
}

/** "Only 2 left in M"; an item in one size has none to name: "Only 2 left". */
export function onlyLeft(stock: number, size: string): string {
  return `Only ${stock} left${size === ONE_SIZE ? '' : ` in ${size}`}`
}

/** "Size M is sold out.", or "This item is sold out." of an item in one size. */
export function sizeSoldOut(size: string): string {
  return size === ONE_SIZE ? 'This item is sold out.' : `Size ${size} is sold out.`
}

/** What Add to bag answers when the size chosen is sold out, with the choice there still is: another size, another colour, or neither. */
export function soldOutAnswer({ sizes, otherColour }: { sizes: readonly { stock: number }[]; otherColour: boolean }): string {
  if (sizes.some((size) => size.stock > 0)) return 'Sold out. Please choose another size.'
  if (!otherColour) return 'This item is sold out.'
  return `This colour is sold out${sizes.length > 1 ? ' in all sizes' : ''}. Please choose another colour.`
}

/** What is said under a line of the bag that holds more than is left, with what to do about it; null while it can be ordered. */
export function bagStockNote(line: { size: string; stock: number; quantity: number }): string | null {
  if (line.stock <= 0) return `${sizeSoldOut(line.size)} Please remove this item to continue.`
  if (line.stock < line.quantity) return `${onlyLeft(line.stock, line.size)}. Please reduce the quantity.`
  return null
}

/**
 * What an order is refused with when an item in it has sold out, or fewer are left than are wanted, or null: said in
 * place of the checkout buttons while the bag holds such an item, and by the order itself when the last ones are bought
 * by others meanwhile. The item is named with its colour (`title`): another colour of it may be in the bag too.
 */
export function stockRefusal(lines: readonly { name: string; title: string; size: string; sizeLabel: string; stock: number; quantity: number }[]): string | null {
  const line = lines.find((l) => l.stock < l.quantity)
  if (!line) return null
  // "Size M (40)" reads in lower case inside the sentence; an item in one size needs none.
  const size = line.size === ONE_SIZE ? null : line.sizeLabel.replace(/^Size /, 'size ')
  // "The Oxford Shirt in size M (40) is", and with a colour "The Oxford Shirt in Sky, size M (40), is". While
  // another size of it is in the bag its title has the size already.
  const named = !size || line.title.endsWith(` in ${size}`)
  const inColour = !named && line.title !== line.name
  const item = named ? line.title : inColour ? `${line.title}, ${size}` : `${line.name} in ${size}`
  return line.stock <= 0
    ? `${item}${inColour ? ',' : ''} is now sold out. Please remove it from your bag.`
    : `Only ${line.stock} left of ${inSentence(item)}. Please reduce the quantity in your bag.`
}

/** "S", "S and M", "XS, S and M" */
function listSizes(sizes: readonly string[]): string {
  if (sizes.length < 2) return sizes.join('')
  return `${sizes.slice(0, -1).join(', ')} and ${sizes.at(-1)}`
}

/**
 * The stock line under a card, in words, only when stock is genuinely low:
 *
 * - For a size the shopper has filtered by: "Only 1 left in S" (nothing when there are more).
 * - Otherwise, when the whole product is nearly gone: "Only 1 left in S", or "Only 3 left, in
 *   S and M" when the last few are spread over sizes.
 * - "Sold out" when nothing is left in any size.
 * - An item in one size drops the size: "Only 2 left".
 */
export function stockLine(
  rows: readonly SizeStock[],
  low: LowStock,
  options: { size?: string | null; oneSize?: boolean } = {},
): string | null {
  const sizes = stockBySize(rows)
  if (sizes.length === 0) return null
  const total = sizes.reduce((sum, s) => sum + s.stock, 0)
  if (total === 0) return 'Sold out'

  if (options.size) {
    const chosen = sizes.find((s) => s.size === options.size)
    if (!chosen || chosen.stock === 0 || chosen.stock > low.size) return null
    return onlyLeft(chosen.stock, chosen.size)
  }

  if (total > low.product) return null
  if (options.oneSize) return `Only ${total} left`
  const inStock = sizes.filter((s) => s.stock > 0)
  if (inStock.length === 1) return onlyLeft(total, inStock[0]!.size)
  return `Only ${total} left, in ${listSizes(inStock.map((s) => s.size))}`
}

/* ───────────────────────── Images ───────────────────────── */

export interface GridColumns {
  phone: 1 | 2
  /** 1 or 2 where a short rail's cards share the row with its heading block (spec/SIDES.md §7.1, §11.3). */
  tablet: 1 | 2 | 3
  /** 5 where a grid of four cards shares its row with a column as wide as a card (Read next in a story); 6 for New in across the home page; 1 or 2 in a short rail's form. */
  desktop: 1 | 2 | 3 | 4 | 5 | 6
}

export const DEFAULT_GRID_COLUMNS: GridColumns = { phone: 2, tablet: 3, desktop: 3 }

/**
 * The `sizes` attribute for a card image in a product grid with these columns. The page is at
 * most 1440 px wide with 64 px margins and 24 px gaps from 768 px (16 px margins and a 12 px gap
 * on phones), so above 1440 px the width is fixed.
 */
export function cardImageSizes(columns: GridColumns = DEFAULT_GRID_COLUMNS): string {
  const fixed = Math.ceil((1440 - 2 * 64 - (columns.desktop - 1) * 24) / columns.desktop)
  const desktopVw = Math.ceil(91 / columns.desktop)
  const tabletVw = Math.ceil(92 / columns.tablet)
  const phoneVw = Math.ceil(92 / columns.phone)
  return `(min-width: 1440px) ${fixed}px, (min-width: 1080px) ${desktopVw}vw, (min-width: 768px) ${tabletVw}vw, ${phoneVw}vw`
}

/* ───────────────────────── Delivery promise ───────────────────────── */

/** "Arrives Thursday 29 October." What it costs is the next line's, or the bag's (free from the threshold). */
export function standardDeliveryLine(arrives: string): string {
  return `Arrives ${arrives}.`
}

/** What the product page's delivery check says of delivery before and after a PIN code (src/ui/PinCheck). */
export interface PinCheckDelivery {
  /** Standard delivery is free from this much in goods, and costs `standardFee` below it, or `remoteFee` in remote areas (paise). */
  freeDeliveryFrom: number
  standardFee: number
  remoteFee: number | null
  /** Express delivery while it is switched on; null while it is off, when nothing promises it. */
  express: {
    /** "Mumbai, Delhi NCR and Bengaluru" */
    cities: string
    /** Express orders placed before this hour (IST) are dispatched the same day: 13 for 1 pm. */
    cutoffHour: number
    /** Free from this much in goods (paise); null never. */
    freeFrom: number | null
  } | null
}

/** The delivery check's rules from the store's settings (Settings, Policies and Delivery). */
export function pinCheckDelivery(settings: Pick<SiteSettings, 'policies' | 'delivery'>): PinCheckDelivery {
  const { policies } = settings
  return {
    freeDeliveryFrom: policies.freeDeliveryFrom,
    standardFee: policies.standardFee,
    remoteFee: policies.remoteFee,
    express: policies.expressOn ? { cities: settings.delivery.expressCities, freeFrom: policies.expressFreeFrom, cutoffHour: policies.expressCutoffHour } : null,
  }
}

/** The two settings the free-delivery rule is made of (Settings, Policies), in paise. */
type DeliveryRule = { freeDeliveryFrom: number; standardFee: number; remoteFee?: number | null }

/** Standard delivery costs nothing on any order: no fee, or free from ₹0 (STITCHFORD.md §5). */
export function deliveryCostsNothing(rules: DeliveryRule): boolean {
  return rules.freeDeliveryFrom <= 0 || rules.standardFee <= 0
}

/**
 * The free-delivery promise at the start of a sentence: "Free delivery on orders of ₹999 or more",
 * or "Free delivery across India" while standard delivery costs nothing at all. The
 * {{freeDeliveryPromise}} fact (the announcement, the home's delivery row), so the words follow the
 * settings even at ₹0, where "orders of ₹0 or more" would read oddly.
 */
export function freeDeliveryPhrase(rules: DeliveryRule): string {
  return deliveryCostsNothing(rules) ? 'Free delivery across India' : `Free delivery on orders of ${formatINR(rules.freeDeliveryFrom)} or more`
}

/**
 * What standard delivery costs, for "Standard delivery is …": "free on orders of ₹999 or more, and
 * ₹79 below that", with "(₹149 in remote areas)" when they have a fee of their own, or "free on
 * every order" while it costs nothing at all. The {{deliveryCharges}} fact (the help pages and the
 * terms), never "and ₹0 below that".
 */
export function deliveryChargesPhrase(rules: DeliveryRule): string {
  if (deliveryCostsNothing(rules)) return 'free on every order'
  const remote = rules.remoteFee != null && rules.remoteFee !== rules.standardFee ? ` (${formatINR(rules.remoteFee)} in remote areas)` : ''
  return `free on orders of ${formatINR(rules.freeDeliveryFrom)} or more, and ${formatINR(rules.standardFee)} below that${remote}`
}

interface ExpressCharge {
  expressFee: number
  expressFreeFrom: number | null
}

/** Free for every order: no fee, or free from an order value of ₹0. */
export const expressIsFree = (rules: ExpressCharge): boolean => rules.expressFee === 0 || rules.expressFreeFrom === 0

/** What express costs, where a price is read: "₹149", or "₹149 (free on orders of ₹2,999 or more)". The {{expressFee}} fact. */
export function expressChargePhrase(rules: ExpressCharge): string {
  if (expressIsFree(rules)) return formatINR(0)
  const fee = formatINR(rules.expressFee)
  return rules.expressFreeFrom === null ? fee : `${fee} (free on orders of ${formatINR(rules.expressFreeFrom)} or more)`
}

/** The same after the places it reaches, in a sentence: "for ₹149", or "free of charge" while it costs nothing. */
export function expressChargeClause(rules: ExpressCharge): string {
  return expressIsFree(rules) ? 'free of charge' : `for ${expressChargePhrase(rules)}`
}

/** The delivery check's line at a remote PIN code with a fee of its own: "Delivery to this PIN code is ₹149, or free on orders of ₹999 or more." */
export function remoteDeliveryLine(rules: DeliveryRule & { remoteFee: number }): string {
  return `Delivery to this PIN code is ${formatINR(rules.remoteFee)}, or free on orders of ${formatINR(rules.freeDeliveryFrom)} or more.`
}

type CodPolicies = PayPolicies & Pick<PoliciesSettings, 'codMinOrder' | 'codFee' | 'codExcludedPins'>

/**
 * Cash on delivery as the help pages state it, reading right whatever its settings
 * (the {{cashOnDelivery}} fact, to start a sentence): "Cash on delivery is available on orders up to
 * ₹3,000, for a fee of ₹49"; "…, free of charge" while its fee is ₹0,
 * never "a fee of ₹0"; "on orders from ₹500 to ₹3,000" once it has a smallest order; "in most PIN
 * codes" while some are without it; and "Cash on delivery is currently unavailable" while it is off.
 */
export function cashOnDeliveryPhrase(policies: CodPolicies): string {
  return offeredMethods(policies).includes('cod') ? `Cash on delivery is available ${codTerms(policies)}` : 'Cash on delivery is currently unavailable'
}

/** The same as one of a list of payment methods, as in the terms of sale: "Cash on delivery, on orders up to ₹3,000, for a fee of ₹49". */
export function cashOnDeliveryListed(policies: CodPolicies): string {
  return `Cash on delivery, ${offeredMethods(policies).includes('cod') ? codTerms(policies, ', ') : 'currently unavailable'}`
}

/** "in most PIN codes on orders up to ₹3,000, for a fee of ₹49"; in a list, `after` sets the PIN codes apart with a comma too. */
function codTerms(policies: CodPolicies, after = ' '): string {
  const [least, most] = [policies.codMinOrder, policies.codMaxOrder]
  const value = least === most ? `of ${formatINR(most)}` : least > 0 ? `from ${formatINR(least)} to ${formatINR(most)}` : `up to ${formatINR(most)}`
  const orders = `${policies.codExcludedPins.length ? `in most PIN codes${after}` : ''}on orders ${value}`
  return policies.codFee > 0 ? `${orders}, for a fee of ${formatINR(policies.codFee)}` : `${orders}, free of charge`
}

/**
 * The free-delivery rule as the delivery check states it (STITCHFORD.md §8): "Free delivery on orders
 * of ₹999 or more.", or "Free delivery across India." while standard delivery costs nothing at all.
 * One line of the buy box on a 390 px phone, like the express line it stands in for while express
 * is off.
 */
export function freeDeliveryLine(rules: DeliveryRule): string {
  return `${freeDeliveryPhrase(rules)}.`
}

/**
 * The express line under the delivery promise, from the PIN check's express option:
 * "Next-day delivery for ₹149 if you order by 1 pm." when it would arrive tomorrow; "Monday
 * delivery for ₹149 if you order by 1 pm." when the next working day is further off (a Saturday
 * order: the day alone, two days away); "Delivery by Wednesday 28 October for ₹149." once the
 * cut-off has passed; and a plain sentence where express is not offered. `fee` is the formatted
 * amount, or null while it costs nothing ("Free next-day delivery if you order by 1 pm."); `cutoff`
 * the time ("1 pm"); `arrives` "Monday 2 November".
 *
 * Each sentence fits one line of the buy box on a 390 px phone whatever the day and hour (321 px;
 * the longest, "Express delivery is unavailable for this PIN code.", sets at 315 px), so the promise
 * is as tall as its placeholder in the static shell, which cannot know the time (src/ui/PinCheck,
 * `.loading`). Check a new wording against EXPRESS_LINE_SAMPLES at 390 px (tests/e2e/product.spec.ts).
 */
export function expressDeliveryLine(
  express: { arrives: string; fee: string | null } | null | undefined,
  options: { tomorrow: string; beforeCutoff: boolean; cutoff: string },
): string {
  if (!express) return 'Express delivery is unavailable for this PIN code.'
  const { arrives, fee } = express
  if (!options.beforeCutoff) return fee === null ? `Free delivery by ${arrives}.` : `Delivery by ${arrives} for ${fee}.`
  const nextDay = arrives === options.tomorrow
  const day = nextDay ? 'Next-day' : arrives.split(' ')[0]
  return `${fee === null ? `Free ${nextDay ? 'next-day' : day} delivery` : `${day} delivery for ${fee}`} if you order by ${options.cutoff}.`
}

/**
 * Every form the promise's last line takes with the starting fees and cut-off, at its longest (the
 * longest weekday and month it can name): the express line while express is on, the free-delivery
 * line while it is off. tests/e2e/product.spec.ts sets each in the promise at 390 px to prove it
 * keeps its placeholder's height at any hour. Before the cut-off the day is named only on a
 * Saturday, so it is always Monday with the starting working days (src/lib/working-days.ts).
 */
const STARTING_EXPRESS_FEE = formatINR(store.policies.expressFee)
export const EXPRESS_LINE_SAMPLES: readonly string[] = [
  expressDeliveryLine({ arrives: 'Wednesday 30 September', fee: STARTING_EXPRESS_FEE }, { tomorrow: 'Wednesday 30 September', beforeCutoff: true, cutoff: '1 pm' }),
  expressDeliveryLine({ arrives: 'Wednesday 30 September', fee: STARTING_EXPRESS_FEE }, { tomorrow: 'Tuesday 29 September', beforeCutoff: false, cutoff: '1 pm' }),
  expressDeliveryLine({ arrives: 'Monday 30 September', fee: STARTING_EXPRESS_FEE }, { tomorrow: 'Sunday 29 September', beforeCutoff: true, cutoff: '1 pm' }),
  expressDeliveryLine(null, { tomorrow: 'Tuesday 29 September', beforeCutoff: true, cutoff: '1 pm' }),
  freeDeliveryLine(store.policies),
]
