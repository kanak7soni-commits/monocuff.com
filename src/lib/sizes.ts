/** Size systems, the starting Indian sizes and heights. How a size reads in the bag and on orders is `sizeLabel` in ./size-chart.ts, which reads the live chart. */

/**
 * How a product is sized: 'shirt' and 't-shirt', letter sizes charted in Catalogue, Size guide (the
 * chest each fits, and the Indian size, the chest in inches a size is named for: M is a 40), each
 * with its own chart because the two are cut differently; or 'one-size', with nothing to choose. The
 * chart's sizes are where a new product starts; each product keeps its own list. A chart the owner
 * adds there ("Kurta sizes") is a system of its own, by its key: "chart:4f0c91ab".
 */
export type SizeSystem = 'shirt' | 't-shirt' | 'one-size' | AddedChartKey

/** The key of a size chart added in the office, which never changes, whatever its name becomes. */
export type AddedChartKey = `chart:${string}`

const ADDED_CHART = /^chart:[a-z0-9]{4,16}$/
export const isAddedChart = (value: string): value is AddedChartKey => ADDED_CHART.test(value)

/** Whether a value names a size system. A chart's key may be of a chart since removed: the server checks it. */
export const isSizeSystem = (value: string): value is SizeSystem => value === 'shirt' || value === 't-shirt' || value === 'one-size' || isAddedChart(value)

/** A size as it is written on the size buttons: "M", "3XL", "40", "One size". */
export const SIZE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ./½-]*$/

/** The most characters of a size's name: what a size button holds. */
export const LONGEST_SIZE = 12

/** The size of a product that comes in one. */
export const ONE_SIZE = 'One size'

/**
 * An item that is exchanged: the size sent for it, and how many (one when it is left out). Every page, message and
 * office sentence names what is sent with the words below, so an item that comes in one size, which is exchanged for
 * the same again, is never said to have a new size: it has a replacement.
 */
export interface Exchanged {
  size: string
  quantity?: number
}

const pieces = (items: readonly Exchanged[]) => items.reduce((sum, item) => sum + (item.quantity ?? 1), 0)
const inOneSize = (items: readonly Exchanged[]) => items.filter((item) => item.size === ONE_SIZE)

/** What an exchange sends, for the middle of a sentence: "size M", however many; "a replacement", "replacements". */
export function newSizeInWords(item: Exchanged): string {
  if (item.size !== ONE_SIZE) return `size ${item.size}`
  return pieces([item]) > 1 ? 'replacements' : 'a replacement'
}

/** The same with the item's own name: "the Oxford Shirt in size M", "a replacement for the Denim Shirt". */
export const newSizeOf = (named: string, item: Exchanged) => (item.size === ONE_SIZE ? `${newSizeInWords(item)} for ${named}` : `${named} in ${newSizeInWords(item)}`)

/** What is sent for all of them, without an article: "new size", or "new sizes" when every item has one; "replacement", "replacements"; "new items" of both. */
export function newSizesNoun(items: readonly Exchanged[]): string {
  const replaced = inOneSize(items)
  if (!replaced.length) return items.length > 1 ? 'new sizes' : 'new size'
  if (replaced.length < items.length) return 'new items'
  return pieces(replaced) > 1 ? 'replacements' : 'replacement'
}

/** For the middle of a sentence to the customer: of one item "size M", "a replacement"; of several "your new sizes", "replacements", "your new items". */
export function newSizesInWords(items: readonly Exchanged[]): string {
  if (items.length === 1) return newSizeInWords(items[0]!)
  return inOneSize(items).length === items.length ? 'replacements' : `your ${newSizesNoun(items)}`
}

/** "new size has", "replacements have", for a sentence that begins with "The" or "Your". */
export function newSizesHave(items: readonly Exchanged[]): string {
  const noun = newSizesNoun(items)
  return `${noun} ${noun.endsWith('s') ? 'have' : 'has'}`
}

/** For a list staff read: each size once, then the items in one size together: "size M", "size L", "replacements". */
export function eachNewSize(items: readonly Exchanged[]): string[] {
  const replaced = pieces(inOneSize(items))
  const sizes = items.filter((item) => item.size !== ONE_SIZE).map(newSizeInWords)
  return [...new Set(sizes), ...(replaced ? [newSizeInWords({ size: ONE_SIZE, quantity: replaced })] : [])]
}

/** Written straight after "Exchange" or "Exchanged": " for size M"; an item that comes in one size has none to name. */
export function forNewSize(size: string): string {
  return size === ONE_SIZE ? '' : ` for size ${size}`
}

/** A size's words after the colour, in lower case: "White, size M (40)", "White, pack of 3". */
export function sizeAfterColour(label: string): string {
  return label.charAt(0).toLowerCase() + label.slice(1)
}

/** The size a product is shown with: the only one of a product in one size, so the customer is not asked to choose; otherwise none yet. */
export function startingSize(sizes: readonly { size: string }[], system?: SizeSystem): string | null {
  const [only] = sizes
  return only && (system === 'one-size' || (sizes.length === 1 && only.size === ONE_SIZE)) ? only.size : null
}

/**
 * A size system as stored: the systems of the shop this one was built from (women's letter sizes,
 * men's chest sizes and letter sizes, gloves) read as shirts, so a row written before the change
 * still shows its sizes; T-shirts, a chart the owner added and one size are kept as they are. One size is only for a product
 * with a single size: with several (`sizeCount`), which the office refuses but an older row may
 * hold, the size a customer chooses must be named wherever it is written, so it reads as shirts too.
 */
export function asSizeSystem(value: string, sizeCount = 1): SizeSystem {
  if (value === 't-shirt' || isAddedChart(value)) return value
  return value === 'one-size' && sizeCount <= 1 ? value : 'shirt'
}

/**
 * The Indian size of each starting size, shirts and T-shirts alike, the chest in inches it is named
 * for: S is a 38, 3XL a 48. Only what the starting size charts are made from
 * (src/content/size-charts.ts) and a filter without a chart reads: the shop reads the live chart (`indianSize` in ./size-chart.ts).
 */
export const SHIRT_INDIAN_SIZES: Readonly<Record<string, number>> = { S: 38, M: 40, L: 42, XL: 44, XXL: 46, '3XL': 48 }

/** Feet and inches first, centimetres in brackets: 177 → "5 ft 10 in (177 cm)", 183 → "6 ft (183 cm)". */
export function heightLabel(cm: number): string {
  const totalInches = Math.round(cm / 2.54)
  const feet = Math.floor(totalInches / 12)
  const inches = totalInches % 12
  return `${feet} ft${inches ? ` ${inches} in` : ''} (${cm} cm)`
}

/** To the nearest half inch, as a tape measure reads: 58 cm → 23, 84 cm → 33. */
export function cmToHalfInch(cm: number): number {
  return Math.round((cm / 2.54) * 2) / 2
}

/** 23 → "23", 7.5 → "7½", 0.5 → "½" */
export function formatInches(inches: number): string {
  const whole = Math.floor(inches)
  const half = inches - whole >= 0.5
  return `${whole > 0 || !half ? whole : ''}${half ? '½' : ''}`
}

/** A body measurement in inches to the nearest half, as a tape measure reads: 103 → "40½". */
export const halfInches = (cm: number) => formatInches(cmToHalfInch(cm))

export function cmToIn(cm: number): number {
  return Math.round((cm / 2.54) * 10) / 10
}
