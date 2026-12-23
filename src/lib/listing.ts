/**
 * Collection pages: what the address says (filters, sort, page), how a collection is filtered,
 * sorted and counted, and how each filter reads. Pure functions with no request or database
 * access, so the server (src/server/listing.ts), the filter controls in the browser and the unit
 * tests all share one set of rules.
 *
 * The address is the state. Filters are repeated parameters, as a plain GET form writes them:
 *
 *   /men/oxford-shirts?size=M&size=L&colour=sky&fabric=oxford-cotton&price=800-999&sale=1&sort=price-asc&page=2
 *
 * Within a filter the values are alternatives (S or M); different filters narrow each other.
 * `page=2` shows the first two pages, so "Load more" works as a plain link.
 */

import { COLOUR_FAMILIES } from './colours'
import { formatINR, type Paise } from './money'
import { stockLine, type LowStock, type SizeStock } from './product-display'
import { halfInches, SHIRT_INDIAN_SIZES, type SizeSystem } from './sizes'
import { addressWord, LONGEST_ADDRESS_WORD, slugify } from './slugify'

export { slugify }

/** Items per page; a multiple of 2, 3 and 4 so only the last row of a collection can be short. */
export const PAGE_SIZE = 12

/** No collection shows more than this many pages at once. */
export const MAX_PAGE = 50

/** The collections the shop has besides its categories. */
export const SPECIAL_COLLECTIONS = ['new-in', 'sale', 'all'] as const
export type SpecialCollection = (typeof SPECIAL_COLLECTIONS)[number]
export const isSpecialCollection = (slug: string): slug is SpecialCollection => (SPECIAL_COLLECTIONS as readonly string[]).includes(slug)
/** `picked`: hand-picked, holding the products the owner chose for it (Catalogue, Categories). */
export type CollectionKind = 'category' | 'picked' | SpecialCollection

/** What each of them is called and whether it is on the shop until the owner changes it (Catalogue, Categories). */
export const STANDING_COLLECTIONS: Record<SpecialCollection, { name: string; hidden: boolean }> = {
  'new-in': { name: 'New in', hidden: false },
  sale: { name: 'Sale', hidden: false },
  all: { name: 'All products', hidden: true },
}

/* ───────────────────────── Sort ───────────────────────── */

export type ListingSort = 'recommended' | 'new' | 'price-asc' | 'price-desc'

export const SORT_OPTIONS: readonly { value: ListingSort; label: string }[] = [
  { value: 'recommended', label: 'Recommended' },
  { value: 'new', label: 'New in' },
  { value: 'price-asc', label: 'Price: low to high' },
  { value: 'price-desc', label: 'Price: high to low' },
]

/** The orders the owner may have a collection open in, in place of its own (Site, Collections). */
export const OPENING_SORTS = ['new', 'price-asc', 'price-desc'] as const
export type OpeningSort = (typeof OPENING_SORTS)[number]

/** A collection as far as its order goes: `ownOrder` when the owner put New in's or Sale's products in order, `opensWith` when the owner chose the order it opens in, `soldOutLast` where sold-out items follow the others whatever the order. */
export interface OrderedCollection {
  kind: CollectionKind
  ownOrder?: boolean
  opensWith?: OpeningSort | null
  soldOutLast?: boolean
}

/**
 * The order a collection opens in: the one the owner chose, else the shop's own order (`shop`: each
 * item's `sort`), or, until the owner puts its products in order, New in newest first (`new`) and
 * Sale with the largest reduction first.
 */
export function openingOrder({ kind, ownOrder, opensWith }: OrderedCollection): 'shop' | 'reduction' | OpeningSort {
  if (opensWith) return opensWith
  if (ownOrder) return 'shop'
  return kind === 'new-in' ? 'new' : kind === 'sale' ? 'reduction' : 'shop'
}

/** What the first option is called: New in opens newest first, so "Recommended" and "New in" are one choice there. */
const OPENING_LABEL: Record<ReturnType<typeof openingOrder>, string> = {
  shop: 'Recommended',
  reduction: 'Largest reduction',
  new: 'Newest first',
  'price-asc': 'Price: low to high',
  'price-desc': 'Price: high to low',
}

/** The orders a collection offers; the first, `recommended`, is the one it opens in, which is not offered twice. */
export function sortOptionsFor(collection: OrderedCollection): readonly { value: ListingSort; label: string }[] {
  const opening = openingOrder(collection)
  return SORT_OPTIONS.filter((o) => o.value !== opening).map((o) => (o.value === 'recommended' ? { ...o, label: OPENING_LABEL[opening] } : o))
}

export function sortLabel(sort: ListingSort, collection: OrderedCollection): string {
  const options = sortOptionsFor(collection)
  return (options.find((o) => o.value === sort) ?? options[0]!).label
}

/* ───────────────────────── Price bands ───────────────────────── */

export interface PriceBand {
  id: string
  label: string
  matches: (price: Paise) => boolean
}

const R = (rupees: number): Paise => rupees * 100

/** The band an address names ("under-800", "800-999", "from-1000", in whole rupees): any well-formed one, so a link to a band the prices have since moved past still narrows the view. */
export function priceBand(id: string): PriceBand | undefined {
  const [, under] = /^under-(\d{1,7})$/.exec(id) ?? []
  if (under) return { id, label: `Under ${formatINR(R(Number(under)))}`, matches: (p) => p < R(Number(under)) }
  const [, from] = /^from-(\d{1,7})$/.exec(id) ?? []
  if (from) return { id, label: `${formatINR(R(Number(from)))} and above`, matches: (p) => p >= R(Number(from)) }
  const [, low, high] = /^(\d{1,7})-(\d{1,7})$/.exec(id) ?? []
  if (!low || !high || Number(low) >= Number(high)) return undefined
  return { id, label: `${formatINR(R(Number(low)))} to ${formatINR(R(Number(high)))}`, matches: (p) => p >= R(Number(low)) && p < R(Number(high) + 1) }
}

/** The round amounts, in rupees, that price bands may be cut at. */
const BAND_STEPS = [100, 200, 500, 1_000, 2_000, 5_000, 10_000, 20_000, 50_000, 100_000]

/**
 * A collection's price bands, worked out from its prices: two to four, cut at round amounts, each
 * holding an item. Shirts at ₹699 to ₹1,199 give "Under ₹800", "₹800 to ₹999" and "₹1,000 and
 * above"; prices too close for a round amount to fall between give none. Prices include GST.
 */
export function priceBands(prices: readonly Paise[]): PriceBand[] {
  if (!prices.length) return []
  const lowest = Math.min(...prices)
  const highest = Math.max(...prices)
  for (const step of BAND_STEPS) {
    // The round amounts above the lowest price, up to the highest.
    const cuts: number[] = []
    for (let at = (Math.floor(lowest / R(step)) + 1) * step; R(at) <= highest && cuts.length < 4; at += step) cuts.push(at)
    if (cuts.length > 3) continue
    // A band no item is in joins the one below it.
    const kept = cuts.filter((at, index) => prices.some((p) => p >= R(at) && p < R(cuts[index + 1] ?? Infinity)))
    if (!kept.length) return []
    const ids = [`under-${kept[0]}`, ...kept.map((at, index) => (kept[index + 1] ? `${at}-${kept[index + 1]! - 1}` : `from-${at}`))]
    return ids.map((id) => priceBand(id)!)
  }
  return []
}

/* ───────────────────────── The query in the address ───────────────────────── */

export interface ListingQuery {
  /** Category addresses ("oxford-shirts"), in All products and hand-picked collections. */
  categories: string[]
  sizes: string[]
  /** Colour slugs ("brown-check"). */
  colours: string[]
  /** Fabric slugs ("oxford-cotton"). */
  fabrics: string[]
  /** Price band ids ("800-999"). */
  prices: string[]
  sale: boolean
  sort: ListingSort
  /** How many pages are shown, from 1. */
  page: number
}

export type FacetKey = 'categories' | 'sizes' | 'colours' | 'fabrics' | 'prices'

/** The parameter name for each filter: one value per parameter, repeated. */
export const FACET_PARAM: Record<FacetKey, string> = { categories: 'category', sizes: 'size', colours: 'colour', fabrics: 'fabric', prices: 'price' }

export const FACET_TITLE: Record<FacetKey, string> = { categories: 'Category', sizes: 'Size', colours: 'Colour', fabrics: 'Fabric', prices: 'Price' }

export const FACET_KEYS: readonly FacetKey[] = ['categories', 'sizes', 'colours', 'fabrics', 'prices']

export const EMPTY_QUERY: ListingQuery = { categories: [], sizes: [], colours: [], fabrics: [], prices: [], sale: false, sort: 'recommended', page: 1 }

type RawParams = Record<string, string | string[] | undefined> | URLSearchParams

const MAX_VALUES = 24

function all(params: RawParams, name: string): string[] {
  const raw = params instanceof URLSearchParams ? params.getAll(name) : ([] as string[]).concat(params[name] ?? [])
  const values: string[] = []
  for (const value of raw) {
    // A comma-separated list ("size=S,M") is accepted too, for links typed by hand.
    for (const part of value.split(',')) {
      const v = part.trim()
      if (v && v.length <= LONGEST_ADDRESS_WORD && !values.includes(v)) values.push(v)
    }
  }
  return values.slice(0, MAX_VALUES)
}

function first(params: RawParams, name: string): string | undefined {
  return all(params, name)[0]
}

/** Reads the query from `searchParams` (a page's prop or `URLSearchParams`). Anything unknown is ignored. */
export function parseListingQuery(params: RawParams): ListingQuery {
  const sort = first(params, 'sort')
  const page = Number.parseInt(first(params, 'page') ?? '1', 10)
  const sale = first(params, 'sale')
  return {
    categories: all(params, 'category').map((v) => v.toLowerCase()),
    sizes: all(params, 'size'),
    colours: all(params, 'colour').map((v) => v.toLowerCase()),
    fabrics: all(params, 'fabric').map((v) => v.toLowerCase()),
    prices: all(params, 'price').filter((id) => priceBand(id)),
    sale: sale === '1' || sale === 'true' || sale === 'on',
    sort: SORT_OPTIONS.some((o) => o.value === sort) ? (sort as ListingSort) : 'recommended',
    page: Number.isFinite(page) ? Math.min(Math.max(page, 1), MAX_PAGE) : 1,
  }
}

/** The query string for a view, with a leading "?" (or "" for the plain collection). */
export function listingSearch(query: ListingQuery): string {
  const params = new URLSearchParams()
  for (const key of FACET_KEYS) for (const value of query[key]) params.append(FACET_PARAM[key], value)
  if (query.sale) params.set('sale', '1')
  if (query.sort !== 'recommended') params.set('sort', query.sort)
  if (query.page > 1) params.set('page', String(query.page))
  const text = params.toString()
  return text ? `?${text}` : ''
}

/** The address of a view of the collection at `path`. */
export function listingHref(path: string, query: ListingQuery): string {
  return `${path}${listingSearch(query)}`
}

/** A changed view goes back to the first page. */
export function withFacetValue(query: ListingQuery, key: FacetKey, value: string, on: boolean): ListingQuery {
  const values = query[key].filter((v) => v !== value)
  return { ...query, [key]: on ? [...values, value] : values, page: 1 }
}

export function withoutFacet(query: ListingQuery, key: FacetKey): ListingQuery {
  return { ...query, [key]: [], page: 1 }
}

export function withSale(query: ListingQuery, sale: boolean): ListingQuery {
  return { ...query, sale, page: 1 }
}

export function withSort(query: ListingQuery, sort: ListingSort): ListingQuery {
  return { ...query, sort, page: 1 }
}

/** Every filter off, keeping the sort. */
export function withoutFilters(query: ListingQuery): ListingQuery {
  return { ...EMPTY_QUERY, sort: query.sort }
}

/** How many filter values are on (the "(1)" in "Filter and sort (1)"); the sort is not a filter. */
export function filterCount(query: ListingQuery): number {
  return FACET_KEYS.reduce((count, key) => count + query[key].length, query.sale ? 1 : 0)
}

/** True when the address asks for anything but the plain collection, so the view is kept out of search results. */
export function isRefinedView(query: ListingQuery): boolean {
  return filterCount(query) > 0 || query.sort !== 'recommended' || query.page > 1
}

/** Reads a GET form of filters (the filter bar or the phone sheet) as a query. */
export function queryFromForm(data: FormData): ListingQuery {
  const params = new URLSearchParams()
  for (const [name, value] of data.entries()) if (typeof value === 'string') params.append(name, value)
  return parseListingQuery(params)
}

/* ───────────────────────── Items, matching and counts ───────────────────────── */

/** One product as the filters see it. Built on the server from the catalogue. */
export interface ListingItem {
  id: number
  slug: string
  /** `sort`: its place among the categories. */
  category: { slug: string; name: string; sort: number }
  price: Paise
  /** The "was" price of an announced reduction; null when the shirt shows its price alone. */
  priorPrice: Paise | null
  isNew: boolean
  /** Its place in the collection's own order ("Recommended"). */
  sort: number
  /** When it first went on sale, to the minute (`firstOffered` in src/server/catalog.ts), in milliseconds since 1970, for "New in". */
  firstOffered: number
  sizeSystem: SizeSystem
  fabric: { slug: string; name: string }
  /** As the filter lists them (`filterColour`): two blues of one product are one Blue. */
  colours: { slug: string; name: string; hex: string }[]
  /** The product's own colours in its order; `colour` is what the filter lists each under. */
  shades: { id: number; colour: string }[]
  /** Every size in every one of its own colours (`shade`), with its stock. */
  variants: { colour: string; shade: number; size: string; stock: number }[]
}

/** In Sale: the shop announces a reduction, so a "was" price shows beside the price (src/lib/prior-price.ts). */
export function isOnSale(item: Pick<ListingItem, 'price' | 'priorPrice'>): boolean {
  return item.priorPrice != null && item.priorPrice > item.price
}

/** Words that keep their capital inside a sentence: places, the fabrics and collars named after them, and T-shirts. */
const PROPER_WORDS = /^(Oxford|Cuban|Madras|Irish|Shetland|Harris|Scottish|Italian|Portuguese|Tyrolean|Indian|UK|US|EU|T-shirts?)\b/

/**
 * A name as it reads inside a sentence: "Linen shirts" → "linen shirts", while "Oxford shirts"
 * and "Cuban collar shirts" keep their capital (they are named after a place), as do "T-shirts".
 * Only the first letter changes, so a capital the owner typed later in a name stays.
 */
export function nameInSentence(name: string): string {
  return PROPER_WORDS.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1)
}

/** The name of a category, collection or fabric inside a sentence: as the owner wrote it ("In a sentence"), else worked out. */
export function sentenceName({ name, inSentence }: { name: string; inSentence?: string | null }): string {
  return inSentence?.trim() || nameInSentence(name)
}

/** What the colour filter lists a colour under: the family staff chose for it, else its own name. */
export function filterColour(colour: { name: string; hex: string; family?: string | null }): { slug: string; name: string; hex: string } {
  const family = COLOUR_FAMILIES.find((f) => f.name === colour.family)
  return family ? { slug: slugify(family.name), name: family.name, hex: family.hex } : { slug: addressWord(colour.name) || 'other', name: colour.name, hex: colour.hex }
}

/**
 * The fabric a product is filed under: its fabric from the fabric library when it has one,
 * otherwise the fabric its name line gives ("in waxed cotton" → "Waxed cotton").
 */
export function fabricOf(fabric: { slug: string; name: string } | null, fabricLine: string): { slug: string; name: string } {
  if (fabric) return fabric
  const words = fabricLine.trim().replace(/^in\s+/i, '')
  const name = words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Other'
  return { slug: addressWord(name) || 'other', name }
}

function matchesSizeAndColour(item: ListingItem, sizes: readonly string[], colours: readonly string[]): boolean {
  if (sizes.length === 0) return colours.length === 0 || item.colours.some((c) => colours.includes(c.slug))
  // A size counts only while it is in stock, and in a chosen colour when colours are chosen too.
  return item.variants.some(
    (v) => v.stock > 0 && sizes.includes(v.size) && (colours.length === 0 || colours.includes(v.colour)),
  )
}

/** True when the item is in the view the query describes (sort and page aside). */
export function matchesQuery(item: ListingItem, query: ListingQuery): boolean {
  if (!matchesSizeAndColour(item, query.sizes, query.colours)) return false
  if (query.categories.length && !query.categories.includes(item.category.slug)) return false
  if (query.fabrics.length && !query.fabrics.includes(item.fabric.slug)) return false
  if (query.prices.length && !query.prices.some((id) => priceBand(id)?.matches(item.price))) return false
  if (query.sale && !isOnSale(item)) return false
  return true
}

/** How much of its "was" price a reduction takes off, from 0 (none) to 1. */
const reductionOf = (item: Pick<ListingItem, 'price' | 'priorPrice'>) => (isOnSale(item) ? 1 - item.price / item.priorPrice! : 0)

/** What an item's place in any order is worked out from. */
export type SortedItem = Pick<ListingItem, 'id' | 'price' | 'priorPrice' | 'isNew' | 'sort' | 'firstOffered'>

/** The items in one of the orders customers choose, or with the largest reduction first (Sale's own opening order). */
export function sortItems<Item extends SortedItem>(items: readonly Item[], sort: ListingSort | 'reduction'): Item[] {
  const byOrder = (a: Item, b: Item) => a.sort - b.sort || a.id - b.id
  const sorted = [...items]
  switch (sort) {
    case 'price-asc':
      return sorted.sort((a, b) => a.price - b.price || byOrder(a, b))
    case 'price-desc':
      return sorted.sort((a, b) => b.price - a.price || byOrder(a, b))
    case 'new':
      return sorted.sort((a, b) => Number(b.isNew) - Number(a.isNew) || b.firstOffered - a.firstOffered || byOrder(a, b))
    case 'reduction':
      return sorted.sort((a, b) => reductionOf(b) - reductionOf(a) || byOrder(a, b))
    default:
      return sorted.sort(byOrder)
  }
}

/** The sizes a view counts: those in the colours chosen, or every one. */
const variantsIn = (item: Pick<ListingItem, 'variants'>, { colours }: Pick<ListingQuery, 'colours'>) => (colours.length ? item.variants.filter((v) => colours.includes(v.colour)) : item.variants)

/** Every size is at 0 (in the colours chosen, when the view is filtered by colour): the card says "Sold out" (`cardStockLine`). */
export function isSoldOut(item: Pick<ListingItem, 'variants'>, query: Pick<ListingQuery, 'colours'> = EMPTY_QUERY): boolean {
  const sizes = variantsIn(item, query)
  return sizes.length > 0 && sizes.every((v) => v.stock <= 0)
}

/**
 * The product's own colour a card shows it in. Where the view asks for a colour or a size, that is the first
 * of the colours asked for (of all, when none is) that can be bought in a size asked for; else the first of
 * them that can be bought; else the first of them. So a customer who chooses blue sees the blue shirt, and one
 * who chooses M sees it in a colour that has an M. Any other view shows its first colour.
 */
export function colourShown(item: Pick<ListingItem, 'shades' | 'variants'>, { colours, sizes }: Pick<ListingQuery, 'colours' | 'sizes'>): number | null {
  const asked = colours.length ? item.shades.filter((shade) => colours.includes(shade.colour)) : item.shades
  const inStock = (within: readonly string[]) => asked.find((shade) => item.variants.some((v) => v.shade === shade.id && v.stock > 0 && (!within.length || within.includes(v.size))))
  const shown = colours.length || sizes.length ? (inStock(sizes) ?? inStock([]) ?? asked[0]) : undefined
  return (shown ?? item.shades[0])?.id ?? null
}

/** What can be bought first, then what is sold out, each in the order it had: a restocked item is back in its place. */
export function soldOutAfter<Item>(items: readonly Item[], soldOut: (item: Item) => boolean): Item[] {
  return [...items.filter((item) => !soldOut(item)), ...items.filter(soldOut)]
}

/* ───────────────────────── Facets ───────────────────────── */

export interface FacetOption {
  value: string
  label: string
  /** Items the view would show with this value instead of the others in its filter. */
  count: number
  selected: boolean
  /** A muted line beside the label: "38". */
  note?: string
  /** The chest a shirt size fits, in centimetres, for the line under the size buttons on a phone. */
  chest?: readonly [number, number]
  /** The colour's swatch. */
  hex?: string
}

export interface Facets {
  /** The categories in All products or a hand-picked collection, when it holds more than one; none in any other. */
  categories: FacetOption[]
  sizes: FacetOption[]
  colours: FacetOption[]
  fabrics: FacetOption[]
  prices: FacetOption[]
  /** Null when nothing in the collection is reduced, or everything is (Sale itself). */
  sale: { count: number; selected: boolean } | null
}

/** Letter sizes in wearing order; 2XL is XXL and XXXL is 3XL, as labels write them either way. */
const LETTER_RANK: Record<string, number> = { XXS: 0, XS: 1, S: 2, M: 3, L: 4, XL: 5, XXL: 6, '2XL': 6, XXXL: 7, '3XL': 7, '4XL': 8, '5XL': 9 }

/** Letter sizes in wearing order, then numeric sizes from smallest, then anything else. */
export function compareSizes(a: string, b: string): number {
  const la = LETTER_RANK[a.toUpperCase()]
  const lb = LETTER_RANK[b.toUpperCase()]
  if (la !== undefined || lb !== undefined) return la === undefined ? 1 : lb === undefined ? -1 : la - lb || a.localeCompare(b)
  const na = Number(a)
  const nb = Number(b)
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb
  if (Number.isFinite(na)) return -1
  if (Number.isFinite(nb)) return 1
  return a.localeCompare(b)
}

/** The shirt chart's sizes as the Size filter reads them: their order, the Indian size (the chest in inches) of each and the chest it fits. */
export type ChartSizes = readonly { size: string; chestIn: number; fitsChestCm: readonly [number, number] }[]

/**
 * The order of the sizes in the Size filter: the live shirt chart's order (Catalogue, Size guide),
 * so a size the owner adds or moves there is offered in its place; sizes the chart does not have
 * follow, in wearing order.
 */
export function sizeOrder(chart: ChartSizes | undefined): (a: string, b: string) => number {
  const place = new Map((chart ?? []).map((row, index) => [row.size, index]))
  return (a, b) => {
    const pa = place.get(a)
    const pb = place.get(b)
    if (pa !== undefined || pb !== undefined) return pa === undefined ? 1 : pb === undefined ? -1 : pa - pb
    return compareSizes(a, b)
  }
}

/** The line beside a size in the Size filter: "40-inch chest", the Indian size of a shirt size from the chart (the starting one where none is given). */
export function sizeNote(system: SizeSystem, size: string, chart?: ChartSizes): string | undefined {
  if (system !== 'shirt') return undefined
  const chestIn = chart ? chart.find((row) => row.size === size)?.chestIn : SHIRT_INDIAN_SIZES[size]
  return chestIn ? `${chestIn}-inch chest` : undefined
}

/**
 * The line under the size buttons in the phone sheet, where the notes beside the sizes do not
 * show: the chest each chosen size fits ("M fits a chest of 38½ to 40 in."), or the range when none or
 * several are chosen. Shirt sizes the chart has only; the same figures as the product page's line under its
 * size buttons (conversionLine and sizeRangeLine in ./size-chart.ts).
 */
export function sizeConversionNote(options: readonly FacetOption[]): string | null {
  const shirts = options.flatMap((option) => (option.chest ? [{ option, from: halfInches(option.chest[0]), to: halfInches(option.chest[1]) }] : []))
  if (!shirts.length) return null
  const picked = shirts.filter((s) => s.option.selected)
  const one = (s: (typeof shirts)[number]) => `${s.option.value} fits a chest of ${s.from} to ${s.to} in.`
  if (picked.length > 0 && picked.length < 3) return picked.map(one).join(' ')
  const first = shirts[0]!
  const last = shirts[shirts.length - 1]!
  if (first === last) return one(first)
  return `Sizes ${first.option.value} to ${last.option.value} fit a chest of ${first.from} to ${last.to} in.`
}

function countWith(items: readonly ListingItem[], query: ListingQuery): number {
  let n = 0
  for (const item of items) if (matchesQuery(item, query)) n += 1
  return n
}

/** Orders options by how many items they have in the whole collection, then by name, so the order holds as filters change. */
function byCollectionCount(counts: Map<string, number>) {
  return (a: FacetOption, b: FacetOption) => (counts.get(b.value) ?? 0) - (counts.get(a.value) ?? 0) || a.label.localeCompare(b.label)
}

/**
 * Counts for every filter value. A value's count is what the view would show with that value in
 * place of the others chosen in its own filter, with every other filter as it is, so the numbers
 * never contradict the grid.
 */
export function buildFacets(items: readonly ListingItem[], query: ListingQuery, kind: CollectionKind, chart?: ChartSizes): Facets {
  const categories = new Map(kind === 'all' || kind === 'picked' ? items.map((item) => [item.category.slug, item.category]) : [])
  const sizes = new Map<string, SizeSystem>()
  const colours = new Map<string, { name: string; hex: string }>()
  const fabrics = new Map<string, string>()
  const colourTotals = new Map<string, number>()
  const fabricTotals = new Map<string, number>()
  for (const item of items) {
    // A size sold as shirts and as something else is noted as the shirt size it is.
    for (const v of item.variants) if (!sizes.has(v.size) || item.sizeSystem === 'shirt') sizes.set(v.size, item.sizeSystem)
    for (const c of item.colours) {
      if (!colours.has(c.slug)) colours.set(c.slug, { name: c.name, hex: c.hex })
      colourTotals.set(c.slug, (colourTotals.get(c.slug) ?? 0) + 1)
    }
    if (!fabrics.has(item.fabric.slug)) fabrics.set(item.fabric.slug, item.fabric.name)
    fabricTotals.set(item.fabric.slug, (fabricTotals.get(item.fabric.slug) ?? 0) + 1)
  }

  const option = (key: FacetKey, value: string, label: string, extra: Partial<FacetOption> = {}): FacetOption => ({
    value,
    label,
    count: countWith(items, { ...query, [key]: [value] }),
    selected: query[key].includes(value),
    ...extra,
  })

  const sizeOptions = [...sizes.keys()]
    .sort(sizeOrder(chart))
    .map((size) => option('sizes', size, size, { note: sizeNote(sizes.get(size)!, size, chart), chest: sizes.get(size) === 'shirt' ? chart?.find((row) => row.size === size)?.fitsChestCm : undefined }))
  const colourOptions = [...colours]
    .map(([slug, c]) => option('colours', slug, c.name, { hex: c.hex }))
    .sort(byCollectionCount(colourTotals))
  const fabricOptions = [...fabrics]
    .map(([slug, name]) => option('fabrics', slug, name))
    .sort(byCollectionCount(fabricTotals))
  const bands = priceBands(items.map((item) => item.price))
  // A band the address asks for that is no longer one of them is listed while it is chosen.
  const asked = query.prices.flatMap((id) => (bands.some((b) => b.id === id) ? [] : (priceBand(id) ?? []))).filter((band) => items.some((item) => band.matches(item.price)))
  const priceOptions = [...bands, ...asked].map((band) => option('prices', band.id, band.label))

  const reduced = items.filter(isOnSale).length
  return {
    categories: categories.size > 1 ? [...categories.values()].sort((a, b) => a.sort - b.sort).map((c) => option('categories', c.slug, c.name)) : [],
    sizes: sizeOptions,
    colours: colourOptions,
    fabrics: fabricOptions,
    prices: priceOptions,
    sale: kind !== 'sale' && reduced > 0 && reduced < items.length ? { count: countWith(items, { ...query, sale: true }), selected: query.sale } : null,
  }
}

/** A filter the owner can leave out of every collection (Site, Collections). */
export type FilterKey = FacetKey | 'sale'
export const FILTER_KEYS: readonly FilterKey[] = [...FACET_KEYS, 'sale']

/** The filters offered to customers: those with more than one choice, less the ones the owner left out. A link that already filters by another still works. */
export function filtersOffered(facets: Facets, leftOut: readonly FilterKey[] = []): { facets: FacetKey[]; sale: boolean } {
  return {
    facets: FACET_KEYS.filter((key) => facets[key].length > 1 && !leftOut.includes(key)),
    sale: facets.sale !== null && !leftOut.includes('sale'),
  }
}

/** Drops chosen values the collection does not have (an old or hand-typed link), so chips and counts agree with the grid. */
export function knownValues(query: ListingQuery, facets: Facets): ListingQuery {
  const keep = (key: FacetKey) => query[key].filter((v) => facets[key].some((o) => o.value === v))
  return {
    ...query,
    categories: keep('categories'),
    sizes: keep('sizes'),
    colours: keep('colours'),
    fabrics: keep('fabrics'),
    prices: keep('prices'),
    sale: facets.sale ? query.sale : false,
  }
}

export interface ListingResult {
  /** The query with unknown values dropped and the page held within range. */
  query: ListingQuery
  facets: Facets
  /** Every matching item, in order. */
  matches: ListingItem[]
  total: number
  /** The items on the pages shown. */
  shown: ListingItem[]
  pageCount: number
}

/** The sizes an address asks for as the collection writes them, whatever their capitals ("m" is M), each once. */
function sizesAsWritten(items: readonly ListingItem[], asked: readonly string[]): string[] {
  const sizes = new Set(items.flatMap((item) => item.variants.map((v) => v.size)))
  const written = new Map([...sizes].map((size) => [size.toLowerCase(), size]))
  return [...new Set(asked.map((size) => (sizes.has(size) ? size : (written.get(size.toLowerCase()) ?? size))))]
}

/** Filters, counts, sorts and pages a collection, sold-out items last where it has them so; `chart` orders and notes the sizes (sizeOrder). */
export function runListing(items: readonly ListingItem[], rawQuery: ListingQuery, collection: OrderedCollection, chart?: ChartSizes): ListingResult {
  const { kind } = collection
  const opening = openingOrder(collection)
  const asked = { ...rawQuery, sizes: sizesAsWritten(items, rawQuery.sizes) }
  const firstPass = buildFacets(items, asked, kind, chart)
  const found = knownValues(asked, firstPass)
  const known: ListingQuery = found.sort === opening ? { ...found, sort: 'recommended' } : found
  const facets = sameFilters(known, asked) ? firstPass : buildFacets(items, known, kind, chart)
  const sorted = sortItems(
    items.filter((item) => matchesQuery(item, known)),
    known.sort !== 'recommended' ? known.sort : opening === 'shop' ? 'recommended' : opening,
  )
  const matches = collection.soldOutLast ? soldOutAfter(sorted, (item) => isSoldOut(item, known)) : sorted
  const pageCount = Math.max(1, Math.ceil(matches.length / PAGE_SIZE))
  const page = Math.min(known.page, pageCount)
  const query = { ...known, page }
  return { query, facets, matches, total: matches.length, shown: matches.slice(0, page * PAGE_SIZE), pageCount }
}

function sameFilters(a: ListingQuery, b: ListingQuery): boolean {
  return FACET_KEYS.every((k) => a[k].length === b[k].length) && a.sale === b.sale
}

/* ───────────────────────── Words ───────────────────────── */

/** "1 item", "18 items" */
export function itemCount(n: number): string {
  return n === 1 ? '1 item' : `${n} items`
}

/** "Showing 12 of 18 items" (the tape measure's label). */
export function showingLabel(shown: number, total: number): string {
  return `Showing ${shown} of ${itemCount(total)}`
}

/** "Show 18 items", "Show 1 item". */
export function showItemsLabel(total: number): string {
  return `Show ${itemCount(total)}`
}

export interface AppliedFilter {
  key: FacetKey | 'sale'
  value: string
  /** "Size: S", "Colour: Brown check", "Sale". */
  label: string
  /** Spoken name of the remove control: "Remove filter: size S". */
  removeLabel: string
  /** The view without this value. */
  query: ListingQuery
}

/** The chips under the filter bar, in filter order. */
export function appliedFilters(query: ListingQuery, facets: Facets): AppliedFilter[] {
  const chips: AppliedFilter[] = []
  for (const key of FACET_KEYS) {
    for (const value of query[key]) {
      const label = facets[key].find((o) => o.value === value)?.label ?? value
      const title = FACET_TITLE[key]
      chips.push({
        key,
        value,
        label: `${title}: ${label}`,
        removeLabel: `Remove filter: ${title.toLowerCase()} ${key === 'sizes' ? label : label.toLowerCase()}`,
        query: withFacetValue(query, key, value, false),
      })
    }
  }
  if (query.sale) chips.push({ key: 'sale', value: '1', label: 'Sale', removeLabel: 'Remove filter: sale', query: withSale(query, false) })
  return chips
}

/**
 * The low-stock line under a card, for the size the shopper filtered by when there is exactly one. In a view
 * filtered by colour it counts the colour the card shows (`colourShown`), as the product's page then does.
 */
export function cardStockLine(item: ListingItem, query: ListingQuery, low: LowStock): string | null {
  const shown = query.colours.length ? colourShown(item, query) : null
  const rows: SizeStock[] = item.variants.filter((v) => shown === null || v.shade === shown).map((v) => ({ size: v.size, stock: v.stock }))
  return stockLine(rows, low, {
    size: query.sizes.length === 1 ? query.sizes[0] : null,
    oneSize: item.sizeSystem === 'one-size',
  })
}
