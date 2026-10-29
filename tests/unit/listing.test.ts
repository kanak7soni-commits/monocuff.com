/**
 * The collection rules: reading and writing the address, matching, facet counts that agree with
 * the grid, sorting, paging, the applied-filter chips and the words around them.
 */
import { describe, expect, it } from 'vitest'
import {
  appliedFilters,
  buildFacets,
  cardStockLine,
  compareSizes,
  EMPTY_QUERY,
  fabricOf,
  filterCount,
  isRefinedView,
  itemCount,
  listingHref,
  listingSearch,
  matchesQuery,
  matchesSearch,
  PAGE_SIZE,
  parseListingQuery,
  PRICE_BANDS,
  queryFromForm,
  runListing,
  showingLabel,
  showItemsLabel,
  sizeConversionNote,
  slugify,
  sortItems,
  withFacetValue,
  withoutFilters,
  type ListingItem,
  type ListingQuery,
} from '@/lib/listing'

const q = (over: Partial<ListingQuery> = {}): ListingQuery => ({ ...EMPTY_QUERY, ...over })

function item(over: Partial<ListingItem> & { id: number }): ListingItem {
  return {
    slug: `p-${over.id}`,
    price: 40_000_00,
    compareAtPrice: null,
    isNew: false,
    sort: over.id,
    createdAt: 0,
    sizeSystem: 'women-letter',
    fabric: { slug: 'waxed-cotton', name: 'Waxed cotton' },
    colours: [{ slug: 'ink', name: 'Ink', hex: '#22273A' }],
    variants: [
      { colour: 'ink', size: 'S', stock: 2 },
      { colour: 'ink', size: 'M', stock: 3 },
    ],
    ...over,
  }
}

// A small collection: the Ink Coat (three colours), two trenches and a reduced overcoat.
const inkCoat = item({
  id: 1,
  price: 68_500_00,
  isNew: true,
  createdAt: 3,
  fabric: { slug: 'double-faced-wool', name: 'Double-faced wool' },
  colours: [
    { slug: 'ink', name: 'Ink', hex: '#22273A' },
    { slug: 'loden', name: 'Loden', hex: '#5B5E45' },
  ],
  variants: [
    { colour: 'ink', size: 'S', stock: 6 },
    { colour: 'ink', size: 'L', stock: 0 },
    { colour: 'loden', size: 'S', stock: 0 },
    { colour: 'loden', size: 'L', stock: 1 },
  ],
})
const fieldTrench = item({
  id: 2,
  price: 42_500_00,
  isNew: true,
  createdAt: 2,
  colours: [{ slug: 'sand', name: 'Sand', hex: '#B9A27E' }],
  variants: [{ colour: 'sand', size: 'M', stock: 4 }],
})
const ecruTrench = item({
  id: 3,
  price: 44_000_00,
  fabric: { slug: 'undyed-cotton', name: 'Undyed cotton' },
  colours: [{ slug: 'ecru', name: 'Ecru', hex: '#E3DACB' }],
  variants: [
    { colour: 'ecru', size: 'XS', stock: 1 },
    { colour: 'ecru', size: 'S', stock: 1 },
  ],
})
const reduced = item({
  id: 4,
  price: 18_000_00,
  compareAtPrice: 24_000_00,
  colours: [{ slug: 'ink', name: 'Ink', hex: '#22273A' }],
  variants: [{ colour: 'ink', size: 'XL', stock: 2 }],
})
const items = [inkCoat, fieldTrench, ecruTrench, reduced]

describe('the address', () => {
  it('reads repeated and comma-separated values, and ignores what it does not know', () => {
    const query = parseListingQuery({
      size: ['S', 'M,L', 'S'],
      colour: 'Ink',
      price: ['40000-60000', 'cheap'],
      sale: '1',
      sort: 'price-asc',
      page: '3',
      utm_source: 'mail',
    })
    expect(query).toEqual({
      sizes: ['S', 'M', 'L'],
      colours: ['ink'],
      fabrics: [],
      prices: ['40000-60000'],
      sale: true,
      sort: 'price-asc',
      page: 3,
    })
    expect(parseListingQuery({ sort: 'cheapest', page: '-4' })).toEqual(EMPTY_QUERY)
    expect(parseListingQuery({ page: '9999' }).page).toBe(50)
    expect(parseListingQuery(new URLSearchParams('size=S&size=M&sale=1')).sizes).toEqual(['S', 'M'])
  })

  it('writes the plain collection with no query, and drops the defaults', () => {
    expect(listingSearch(EMPTY_QUERY)).toBe('')
    expect(listingHref('/women/coats-jackets', q({ sizes: ['S', 'M'], colours: ['brown-check'], sale: true, sort: 'new', page: 2 }))).toBe(
      '/women/coats-jackets?size=S&size=M&colour=brown-check&sale=1&sort=new&page=2',
    )
  })

  it('round-trips through the address and a GET form', () => {
    const query = q({ sizes: ['S'], fabrics: ['waxed-cotton'], prices: ['over-60000'], sort: 'price-desc' })
    expect(parseListingQuery(new URLSearchParams(listingSearch(query).slice(1)))).toEqual(query)
    const form = new FormData()
    form.append('size', 'S')
    form.append('fabric', 'waxed-cotton')
    form.append('price', 'over-60000')
    form.append('sort', 'price-desc')
    expect(queryFromForm(form)).toEqual(query)
  })

  it('goes back to the first page when a filter changes, and keeps the sort when filters are cleared', () => {
    const query = q({ sizes: ['S'], sort: 'new', page: 3 })
    expect(withFacetValue(query, 'sizes', 'M', true)).toMatchObject({ sizes: ['S', 'M'], page: 1 })
    expect(withFacetValue(query, 'sizes', 'S', false).sizes).toEqual([])
    expect(withoutFilters(query)).toEqual(q({ sort: 'new' }))
  })

  it('counts filters for "Filter and sort (n)" and keeps refined views out of search results', () => {
    expect(filterCount(q({ sizes: ['S', 'M'], sale: true }))).toBe(3)
    expect(filterCount(q({ sort: 'new' }))).toBe(0)
    expect(isRefinedView(EMPTY_QUERY)).toBe(false)
    expect(isRefinedView(q({ sort: 'new' }))).toBe(true)
    expect(isRefinedView(q({ page: 2 }))).toBe(true)
  })
})

describe('matching', () => {
  it('counts a size only while it is in stock, in a chosen colour when colours are chosen', () => {
    expect(matchesQuery(inkCoat, q({ sizes: ['S'] }))).toBe(true)
    expect(matchesQuery(inkCoat, q({ sizes: ['L'] }))).toBe(true) // Loden L
    expect(matchesQuery(inkCoat, q({ sizes: ['L'], colours: ['ink'] }))).toBe(false) // Ink L is sold out
    expect(matchesQuery(inkCoat, q({ sizes: ['S'], colours: ['loden'] }))).toBe(false)
    expect(matchesQuery(inkCoat, q({ colours: ['loden'] }))).toBe(true)
  })

  it('treats values in one filter as alternatives and different filters as narrowing', () => {
    expect(items.filter((i) => matchesQuery(i, q({ sizes: ['M', 'XL'] }))).map((i) => i.id)).toEqual([2, 4])
    expect(items.filter((i) => matchesQuery(i, q({ sizes: ['S'], prices: ['40000-60000'] }))).map((i) => i.id)).toEqual([3])
    expect(items.filter((i) => matchesQuery(i, q({ sale: true }))).map((i) => i.id)).toEqual([4])
  })

  it('files each price in exactly one band', () => {
    for (const rupees of [8_900, 19_999, 20_000, 39_999, 40_000, 60_000, 60_001, 1_48_000]) {
      expect(PRICE_BANDS.filter((b) => b.matches(rupees * 100)), String(rupees)).toHaveLength(1)
    }
  })
})

describe('facets', () => {
  it('counts each value with the other filters applied, so the numbers agree with the grid', () => {
    const facets = buildFacets(items, q({ sizes: ['S'], colours: ['ink'] }), 'category')
    const sizes = Object.fromEntries(facets.sizes.map((o) => [o.value, o.count]))
    // Sizes in wearing order; each count is "this size, in Ink".
    expect(facets.sizes.map((o) => o.value)).toEqual(['XS', 'S', 'M', 'L', 'XL'])
    expect(sizes).toEqual({ XS: 0, S: 1, M: 0, L: 0, XL: 1 })
    // Colours: "in stock in S, in this colour".
    expect(Object.fromEntries(facets.colours.map((o) => [o.value, o.count]))).toEqual({ ink: 1, loden: 0, sand: 0, ecru: 1 })
    expect(facets.colours.find((o) => o.value === 'ink')).toMatchObject({ selected: true, hex: '#22273A' })
    expect(facets.sizes.find((o) => o.value === 'S')?.note).toBe('UK 8, EU 36')
  })

  it('offers Sale only when something is reduced, and never on the Sale collection itself', () => {
    expect(buildFacets(items, EMPTY_QUERY, 'category').sale).toEqual({ count: 1, selected: false })
    expect(buildFacets(items, EMPTY_QUERY, 'sale').sale).toBeNull()
    expect(buildFacets([inkCoat, fieldTrench], EMPTY_QUERY, 'new-in').sale).toBeNull()
  })

  it('lists only the price bands the collection has', () => {
    expect(buildFacets(items, EMPTY_QUERY, 'category').prices.map((o) => o.value)).toEqual(['under-20000', '40000-60000', 'over-60000'])
  })
})

describe('running a view', () => {
  it('drops values the collection does not have, so chips and counts agree with the grid', () => {
    const result = runListing(items, q({ sizes: ['ZZ'], colours: ['ink'] }), 'category')
    expect(result.query.sizes).toEqual([])
    expect(result.total).toBe(2)
  })

  it('sorts by the merchandiser’s order, newness and price', () => {
    expect(sortItems(items, 'recommended').map((i) => i.id)).toEqual([1, 2, 3, 4])
    expect(sortItems(items, 'price-asc').map((i) => i.id)).toEqual([4, 2, 3, 1])
    expect(sortItems(items, 'price-desc').map((i) => i.id)).toEqual([1, 3, 2, 4])
    expect(sortItems(items, 'new').map((i) => i.id)).toEqual([1, 2, 3, 4])
  })

  it('shows whole pages, and holds the page within range', () => {
    const many = Array.from({ length: 30 }, (_, i) => item({ id: i + 1 }))
    expect(runListing(many, EMPTY_QUERY, 'category')).toMatchObject({ total: 30, pageCount: 3 })
    expect(runListing(many, EMPTY_QUERY, 'category').shown).toHaveLength(PAGE_SIZE)
    expect(runListing(many, q({ page: 2 }), 'category').shown).toHaveLength(PAGE_SIZE * 2)
    const last = runListing(many, q({ page: 9 }), 'category')
    expect(last.query.page).toBe(3)
    expect(last.shown).toHaveLength(30)
  })
})

describe('words', () => {
  it('names counts and progress as the boards do', () => {
    expect(itemCount(1)).toBe('1 item')
    expect(itemCount(18)).toBe('18 items')
    expect(showingLabel(6, 18)).toBe('Showing 6 of 18 items')
    expect(showItemsLabel(1)).toBe('Show 1 item')
    expect(PRICE_BANDS.map((b) => b.label)).toEqual(['Under ₹20,000', '₹20,000 to ₹40,000', '₹40,000 to ₹60,000', 'Above ₹60,000'])
  })

  it('labels the applied filters and their remove links', () => {
    const query = q({ sizes: ['S'], colours: ['ink'], prices: ['under-20000'], sale: true })
    const chips = appliedFilters(query, buildFacets(items, query, 'category'))
    expect(chips.map((c) => c.label)).toEqual(['Size: S', 'Colour: Ink', 'Price: Under ₹20,000', 'Sale'])
    expect(chips.map((c) => c.removeLabel)).toEqual([
      'Remove filter: size S',
      'Remove filter: colour ink',
      'Remove filter: price under ₹20,000',
      'Remove filter: sale',
    ])
    expect(chips[0]!.query.sizes).toEqual([])
    expect(chips[0]!.query.colours).toEqual(['ink'])
  })

  it('explains the chosen sizes under the size buttons', () => {
    const facets = buildFacets(items, q({ sizes: ['S'] }), 'category')
    expect(sizeConversionNote(facets.sizes)).toBe('S is UK 8 and EU 36.')
    expect(sizeConversionNote(buildFacets(items, EMPTY_QUERY, 'category').sizes)).toBe('Sizes XS to XL are UK 6 to 14 and EU 34 to 42.')
    expect(sizeConversionNote([])).toBeNull()
  })

  it('files a product under its fabric, or the fabric its name gives', () => {
    expect(fabricOf({ slug: 'loden', name: 'Loden' }, 'in loden wool')).toEqual({ slug: 'loden', name: 'Loden' })
    expect(fabricOf(null, 'in waxed cotton')).toEqual({ slug: 'waxed-cotton', name: 'Waxed cotton' })
    expect(fabricOf(null, 'in Shetland check')).toEqual({ slug: 'shetland-check', name: 'Shetland check' })
    expect(slugify('Brown check')).toBe('brown-check')
    expect(slugify('Coats & jackets')).toBe('coats-and-jackets')
  })

  it('puts sizes in wearing order', () => {
    expect(['XL', '7.5', 'S', '40', 'XS', '36', 'M', '7'].sort(compareSizes)).toEqual(['XS', 'S', 'M', 'XL', '7', '7.5', '36', '40'])
  })

  it('says how few are left in the size the shopper filtered by', () => {
    expect(cardStockLine(ecruTrench, q({ sizes: ['S'] }))).toBe('Only 1 left in S')
    expect(cardStockLine(fieldTrench, q({ sizes: ['M'] }))).toBeNull()
    expect(cardStockLine(ecruTrench, EMPTY_QUERY)).toBe('Only 2 left, in XS and S')
    // Filtered by colour too, the line counts that colour only: one left in L in Loden, none in Ink.
    const lCoat = item({
      id: 9,
      colours: inkCoat.colours,
      variants: [
        { colour: 'ink', size: 'L', stock: 5 },
        { colour: 'loden', size: 'L', stock: 1 },
      ],
    })
    expect(cardStockLine(lCoat, q({ sizes: ['L'] }))).toBeNull()
    expect(cardStockLine(lCoat, q({ sizes: ['L'], colours: ['loden'] }))).toBe('Only 1 left in L')
    expect(cardStockLine(lCoat, q({ sizes: ['L'], colours: ['ink', 'loden'] }))).toBeNull()
  })

  it('matches category names to a search, allowing plurals', () => {
    expect(matchesSearch('Women’s coats & jackets', 'coat')).toBe(true)
    expect(matchesSearch('Women’s coats & jackets', 'coats')).toBe(true)
    expect(matchesSearch('Men’s knitwear', 'knit')).toBe(true)
    expect(matchesSearch('Women’s dresses', 'dress')).toBe(true)
    expect(matchesSearch('Women’s dresses', 'trench')).toBe(false)
    expect(matchesSearch('Women’s dresses', 'a')).toBe(false)
  })
})
