/**
 * Collection pages: what the address says (filters, sort, page), how a collection is filtered,
 * sorted and counted, and how each filter reads. Pure functions with no request or database
 * access, so the server (src/server/listing.ts), the filter controls in the browser and the unit
 * tests all share one set of rules.
 *
 * The address is the state. Filters are repeated parameters, as a plain GET form writes them:
 *
 *   /women/coats-jackets?size=S&size=M&colour=ink&fabric=waxed-cotton&price=40000-60000&sale=1&sort=price-asc&page=2
 *
 * Within a filter the values are alternatives (S or M); different filters narrow each other.
 * `page=2` shows the first two pages, so "Load more" works as a plain link.
 */

import { formatINR, type Paise } from './money'
import { stockLine, type SizeStock } from './product-display'
import type { SizeSystem } from './sizes'

/** Items per page; a multiple of 2, 3 and 4 so only the last row of a collection can be short. */
export const PAGE_SIZE = 12

/** No collection shows more than this many pages at once. */
export const MAX_PAGE = 50

/** The two collections every side has besides its categories. */
export const SPECIAL_COLLECTIONS = ['new-in', 'sale'] as const
export type SpecialCollection = (typeof SPECIAL_COLLECTIONS)[number]
export type CollectionKind = 'category' | SpecialCollection

/* ───────────────────────── Sort ───────────────────────── */

export type ListingSort = 'recommended' | 'new' | 'price-asc' | 'price-desc'

export const SORT_OPTIONS: readonly { value: ListingSort; label: string }[] = [
  { value: 'recommended', label: 'Recommended' },
  { value: 'new', label: 'New in' },
  { value: 'price-asc', label: 'Price: low to high' },
  { value: 'price-desc', label: 'Price: high to low' },
]

export function sortLabel(sort: ListingSort): string {
  return SORT_OPTIONS.find((o) => o.value === sort)?.label ?? 'Recommended'
}

/* ───────────────────────── Price bands ───────────────────────── */

export interface PriceBand {
  id: string
  label: string
  matches: (price: Paise) => boolean
}

const R = (rupees: number): Paise => rupees * 100

/** Fixed bands across the shop, so a band means the same on every page. Prices include GST. */
export const PRICE_BANDS: readonly PriceBand[] = [
  { id: 'under-20000', label: `Under ${formatINR(R(20_000))}`, matches: (p) => p < R(20_000) },
  { id: '20000-40000', label: `${formatINR(R(20_000))} to ${formatINR(R(40_000))}`, matches: (p) => p >= R(20_000) && p < R(40_000) },
  { id: '40000-60000', label: `${formatINR(R(40_000))} to ${formatINR(R(60_000))}`, matches: (p) => p >= R(40_000) && p <= R(60_000) },
  { id: 'over-60000', label: `Above ${formatINR(R(60_000))}`, matches: (p) => p > R(60_000) },
]

export function priceBand(id: string): PriceBand | undefined {
  return PRICE_BANDS.find((b) => b.id === id)
}

/* ───────────────────────── The query in the address ───────────────────────── */

export interface ListingQuery {
  sizes: string[]
  /** Colour slugs ("brown-check"). */
  colours: string[]
  /** Fabric slugs ("double-faced-wool"). */
  fabrics: string[]
  /** Price band ids ("40000-60000"). */
  prices: string[]
  sale: boolean
  sort: ListingSort
  /** How many pages are shown, from 1. */
  page: number
}

export type FacetKey = 'sizes' | 'colours' | 'fabrics' | 'prices'

/** The parameter name for each filter: one value per parameter, repeated. */
export const FACET_PARAM: Record<FacetKey, string> = { sizes: 'size', colours: 'colour', fabrics: 'fabric', prices: 'price' }

export const FACET_TITLE: Record<FacetKey, string> = { sizes: 'Size', colours: 'Colour', fabrics: 'Fabric', prices: 'Price' }

export const FACET_KEYS: readonly FacetKey[] = ['sizes', 'colours', 'fabrics', 'prices']

export const EMPTY_QUERY: ListingQuery = { sizes: [], colours: [], fabrics: [], prices: [], sale: false, sort: 'recommended', page: 1 }

type RawParams = Record<string, string | string[] | undefined> | URLSearchParams

const MAX_VALUES = 24
const MAX_VALUE_LENGTH = 40

function all(params: RawParams, name: string): string[] {
  const raw = params instanceof URLSearchParams ? params.getAll(name) : ([] as string[]).concat(params[name] ?? [])
  const values: string[] = []
  for (const value of raw) {
    // A comma-separated list ("size=S,M") is accepted too, for links typed by hand.
    for (const part of value.split(',')) {
      const v = part.trim()
      if (v && v.length <= MAX_VALUE_LENGTH && !values.includes(v)) values.push(v)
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
  return query.sizes.length + query.colours.length + query.fabrics.length + query.prices.length + (query.sale ? 1 : 0)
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
  price: Paise
  compareAtPrice: Paise | null
  isNew: boolean
  /** The merchandiser's order ("Recommended"). */
  sort: number
  /** Milliseconds since 1970, for "New in". */
  createdAt: number
  sizeSystem: SizeSystem
  fabric: { slug: string; name: string }
  colours: { slug: string; name: string; hex: string }[]
  /** Every size in every colour, with its stock. */
  variants: { colour: string; size: string; stock: number }[]
}

export function isOnSale(item: Pick<ListingItem, 'price' | 'compareAtPrice'>): boolean {
  return item.compareAtPrice != null && item.compareAtPrice > item.price
}

/** "Brown check" → "brown-check". */
export function slugify(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/**
 * The fabric a product is filed under: its fabric from the fabric library when it has one,
 * otherwise the fabric its name line gives ("in waxed cotton" → "Waxed cotton").
 */
export function fabricOf(fabric: { slug: string; name: string } | null, fabricLine: string): { slug: string; name: string } {
  if (fabric) return fabric
  const words = fabricLine.trim().replace(/^in\s+/i, '')
  const name = words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Other'
  return { slug: slugify(name) || 'other', name }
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
  if (query.fabrics.length && !query.fabrics.includes(item.fabric.slug)) return false
  if (query.prices.length && !query.prices.some((id) => priceBand(id)?.matches(item.price))) return false
  if (query.sale && !isOnSale(item)) return false
  return true
}

export function sortItems(items: readonly ListingItem[], sort: ListingSort): ListingItem[] {
  const byOrder = (a: ListingItem, b: ListingItem) => a.sort - b.sort || a.id - b.id
  const sorted = [...items]
  switch (sort) {
    case 'price-asc':
      return sorted.sort((a, b) => a.price - b.price || byOrder(a, b))
    case 'price-desc':
      return sorted.sort((a, b) => b.price - a.price || byOrder(a, b))
    case 'new':
      return sorted.sort((a, b) => Number(b.isNew) - Number(a.isNew) || b.createdAt - a.createdAt || byOrder(a, b))
    default:
      return sorted.sort(byOrder)
  }
}

/* ───────────────────────── Facets ───────────────────────── */

export interface FacetOption {
  value: string
  label: string
  /** Items the view would show with this value instead of the others in its filter. */
  count: number
  selected: boolean
  /** A muted line beside the label: "UK 8, EU 36". */
  note?: string
  /** The colour's swatch. */
  hex?: string
}

export interface Facets {
  sizes: FacetOption[]
  colours: FacetOption[]
  fabrics: FacetOption[]
  prices: FacetOption[]
  /** Null when nothing in the collection is reduced (or it is the Sale collection itself). */
  sale: { count: number; selected: boolean } | null
}

const LETTER_SIZES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL']
const WOMEN_CONVERSION: Record<string, string> = {
  XS: 'UK 6, EU 34',
  S: 'UK 8, EU 36',
  M: 'UK 10, EU 38',
  L: 'UK 12, EU 40',
  XL: 'UK 14, EU 42',
}

/** Letter sizes in wearing order, then numeric sizes from smallest, then anything else. */
export function compareSizes(a: string, b: string): number {
  const la = LETTER_SIZES.indexOf(a)
  const lb = LETTER_SIZES.indexOf(b)
  if (la !== -1 || lb !== -1) return la === -1 ? 1 : lb === -1 ? -1 : la - lb
  const na = Number(a)
  const nb = Number(b)
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb
  if (Number.isFinite(na)) return -1
  if (Number.isFinite(nb)) return 1
  return a.localeCompare(b)
}

/** The line beside a size in the Size filter: "UK 8, EU 36" for women's sizes, "40 in chest" for men's coats. */
export function sizeNote(system: SizeSystem, size: string): string | undefined {
  if (system === 'women-letter') return WOMEN_CONVERSION[size]
  if (system === 'men-chest') return `${size} in chest`
  return undefined
}

/**
 * The line under the size buttons in the phone sheet: the conversion of the chosen sizes ("S is
 * UK 8 and EU 36."), or the range when none or several are chosen. Women's letter sizes only.
 */
export function sizeConversionNote(options: readonly FacetOption[]): string | null {
  const women = options.filter((o) => WOMEN_CONVERSION[o.value] && o.note === WOMEN_CONVERSION[o.value])
  if (!women.length) return null
  const picked = women.filter((o) => o.selected)
  if (picked.length > 0 && picked.length < 3) {
    return picked
      .map((o) => {
        const [uk, eu] = WOMEN_CONVERSION[o.value]!.split(', ')
        return `${o.value} is ${uk} and ${eu}.`
      })
      .join(' ')
  }
  const firstSize = women[0]!
  const lastSize = women[women.length - 1]!
  if (firstSize === lastSize) {
    const [uk, eu] = WOMEN_CONVERSION[firstSize.value]!.split(', ')
    return `${firstSize.value} is ${uk} and ${eu}.`
  }
  const [ukFrom, euFrom] = WOMEN_CONVERSION[firstSize.value]!.split(', ')
  const [ukTo, euTo] = WOMEN_CONVERSION[lastSize.value]!.split(', ')
  // Worded as the product page's line under the size buttons (sizeRangeLine).
  return `Sizes ${firstSize.value} to ${lastSize.value} are ${ukFrom} to ${ukTo!.replace('UK ', '')} and ${euFrom} to ${euTo!.replace('EU ', '')}.`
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
export function buildFacets(items: readonly ListingItem[], query: ListingQuery, kind: CollectionKind): Facets {
  const sizes = new Map<string, SizeSystem>()
  const colours = new Map<string, { name: string; hex: string }>()
  const fabrics = new Map<string, string>()
  const colourTotals = new Map<string, number>()
  const fabricTotals = new Map<string, number>()
  for (const item of items) {
    for (const v of item.variants) if (!sizes.has(v.size)) sizes.set(v.size, item.sizeSystem)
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
    .sort(compareSizes)
    .map((size) => option('sizes', size, size, { note: sizeNote(sizes.get(size)!, size) }))
  const colourOptions = [...colours]
    .map(([slug, c]) => option('colours', slug, c.name, { hex: c.hex }))
    .sort(byCollectionCount(colourTotals))
  const fabricOptions = [...fabrics]
    .map(([slug, name]) => option('fabrics', slug, name))
    .sort(byCollectionCount(fabricTotals))
  const priceOptions = PRICE_BANDS.filter((band) => items.some((item) => band.matches(item.price))).map((band) =>
    option('prices', band.id, band.label),
  )

  const anyOnSale = items.some(isOnSale)
  return {
    sizes: sizeOptions,
    colours: colourOptions,
    fabrics: fabricOptions,
    prices: priceOptions,
    sale: kind !== 'sale' && anyOnSale ? { count: countWith(items, { ...query, sale: true }), selected: query.sale } : null,
  }
}

/** Drops chosen values the collection does not have (an old or hand-typed link), so chips and counts agree with the grid. */
export function knownValues(query: ListingQuery, facets: Facets): ListingQuery {
  const keep = (key: FacetKey) => query[key].filter((v) => facets[key].some((o) => o.value === v))
  return {
    ...query,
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

/** Filters, counts, sorts and pages a collection. */
export function runListing(items: readonly ListingItem[], rawQuery: ListingQuery, kind: CollectionKind): ListingResult {
  const firstPass = buildFacets(items, rawQuery, kind)
  const known = knownValues(rawQuery, firstPass)
  const facets = known === rawQuery || sameFilters(known, rawQuery) ? firstPass : buildFacets(items, known, kind)
  const matches = sortItems(
    items.filter((item) => matchesQuery(item, known)),
    known.sort,
  )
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
 * The low-stock line under a card, for the size the shopper filtered by when there is exactly one,
 * counting only the colours chosen when the view is filtered by colour (as the filters do).
 */
export function cardStockLine(item: ListingItem, query: ListingQuery): string | null {
  const inColour = query.colours.length ? item.variants.filter((v) => query.colours.includes(v.colour)) : item.variants
  const rows: SizeStock[] = inColour.map((v) => ({ size: v.size, stock: v.stock }))
  return stockLine(rows, {
    size: query.sizes.length === 1 ? query.sizes[0] : null,
    oneSize: item.sizeSystem === 'one-size',
  })
}

/* ───────────────────────── Search words ───────────────────────── */

/** The words of a search worth matching: two letters or more, lower case. */
export function searchWords(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 2)
}

/**
 * True when every word of the search starts a word of the text, allowing a plural: "coat" and
 * "coats" both match "Women’s coats & jackets"; "knit" matches "Knitwear".
 */
export function matchesSearch(text: string, query: string): boolean {
  const words = searchWords(query)
  if (!words.length) return false
  const targets = text.toLowerCase().split(/[^\p{L}\p{N}]+/u)
  return words.every((word) => {
    const stem = word.length > 3 ? word.replace(/e?s$/, '') : word
    return targets.some((target) => target.startsWith(stem))
  })
}
