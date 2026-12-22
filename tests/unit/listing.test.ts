/**
 * The collection rules: reading and writing the address, matching, facet counts that agree with
 * the grid, sorting, paging, the applied-filter chips and the words around them.
 */
import { STARTING_LOW_STOCK } from '@/lib/product-display'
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
  sizeOrder,
  slugify,
  sortItems,
  sortLabel,
  sortOptionsFor,
  withFacetValue,
  withoutFilters,
  type ListingItem,
  type ListingQuery,
  nameInSentence,
} from '@/lib/listing'

const q = (over: Partial<ListingQuery> = {}): ListingQuery => ({ ...EMPTY_QUERY, ...over })

function item(over: Partial<ListingItem> & { id: number }): ListingItem {
  return {
    slug: `p-${over.id}`,
    price: 999_00,
    priorPrice: null,
    isNew: false,
    sort: over.id,
    firstOffered: 0,
    sizeSystem: 'shirt',
    fabric: { slug: 'oxford-cotton', name: 'Oxford cotton' },
    colours: [{ slug: 'sky', name: 'Sky', hex: '#A9C1D9' }],
    variants: [
      { colour: 'sky', size: 'S', stock: 2 },
      { colour: 'sky', size: 'M', stock: 3 },
    ],
    ...over,
  }
}

// A small collection: a linen shirt in two colours, an Oxford, a poplin running low and a reduced chambray.
const linenShirt = item({
  id: 1,
  price: 1_199_00,
  isNew: true,
  firstOffered: 3,
  fabric: { slug: 'cotton-linen', name: 'Cotton-linen' },
  colours: [
    { slug: 'white', name: 'White', hex: '#F4F2EC' },
    { slug: 'olive', name: 'Olive', hex: '#6B6B45' },
  ],
  variants: [
    { colour: 'white', size: 'S', stock: 6 },
    { colour: 'white', size: 'L', stock: 0 },
    { colour: 'olive', size: 'S', stock: 0 },
    { colour: 'olive', size: 'L', stock: 1 },
  ],
})
const oxfordShirt = item({
  id: 2,
  price: 1_049_00,
  isNew: true,
  firstOffered: 2,
  variants: [{ colour: 'sky', size: 'M', stock: 4 }],
})
const poplinShirt = item({
  id: 3,
  price: 699_00,
  fabric: { slug: 'cotton-poplin', name: 'Cotton poplin' },
  colours: [{ slug: 'lilac', name: 'Lilac', hex: '#B9A9C9' }],
  variants: [
    { colour: 'lilac', size: 'S', stock: 1 },
    { colour: 'lilac', size: 'L', stock: 1 },
  ],
})
const reduced = item({
  id: 4,
  price: 749_00,
  priorPrice: 899_00,
  fabric: { slug: 'chambray', name: 'Chambray' },
  colours: [{ slug: 'white', name: 'White', hex: '#F4F2EC' }],
  variants: [{ colour: 'white', size: 'XL', stock: 2 }],
})
const items = [linenShirt, oxfordShirt, poplinShirt, reduced]

describe('the address', () => {
  it('reads repeated and comma-separated values, and ignores what it does not know', () => {
    const query = parseListingQuery({
      size: ['S', 'M,L', 'S'],
      colour: 'White',
      price: ['800-999', 'cheap'],
      sale: '1',
      sort: 'price-asc',
      page: '3',
      utm_source: 'mail',
    })
    expect(query).toEqual({
      sizes: ['S', 'M', 'L'],
      colours: ['white'],
      fabrics: [],
      prices: ['800-999'],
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
    expect(listingHref('/men/oxford-shirts', q({ sizes: ['S', 'M'], colours: ['blue-stripe'], sale: true, sort: 'new', page: 2 }))).toBe(
      '/men/oxford-shirts?size=S&size=M&colour=blue-stripe&sale=1&sort=new&page=2',
    )
  })

  it('round-trips through the address and a GET form', () => {
    const query = q({ sizes: ['S'], fabrics: ['oxford-cotton'], prices: ['from-1000'], sort: 'price-desc' })
    expect(parseListingQuery(new URLSearchParams(listingSearch(query).slice(1)))).toEqual(query)
    const form = new FormData()
    form.append('size', 'S')
    form.append('fabric', 'oxford-cotton')
    form.append('price', 'from-1000')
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
    expect(matchesQuery(linenShirt, q({ sizes: ['S'] }))).toBe(true)
    expect(matchesQuery(linenShirt, q({ sizes: ['L'] }))).toBe(true) // Olive L
    expect(matchesQuery(linenShirt, q({ sizes: ['L'], colours: ['white'] }))).toBe(false) // White L is sold out
    expect(matchesQuery(linenShirt, q({ sizes: ['S'], colours: ['olive'] }))).toBe(false)
    expect(matchesQuery(linenShirt, q({ colours: ['olive'] }))).toBe(true)
  })

  it('treats values in one filter as alternatives and different filters as narrowing', () => {
    expect(items.filter((i) => matchesQuery(i, q({ sizes: ['M', 'XL'] }))).map((i) => i.id)).toEqual([2, 4])
    expect(items.filter((i) => matchesQuery(i, q({ sizes: ['S'], prices: ['under-800'] }))).map((i) => i.id)).toEqual([3])
    expect(items.filter((i) => matchesQuery(i, q({ sale: true }))).map((i) => i.id)).toEqual([4])
  })

  it('files each price in exactly one band', () => {
    for (const paise of [599_00, 799_99, 800_00, 999_00, 999_99, 1_000_00, 1_199_00, 1_48_000_00]) {
      expect(PRICE_BANDS.filter((b) => b.matches(paise)), String(paise)).toHaveLength(1)
    }
  })
})

describe('facets', () => {
  it('counts each value with the other filters applied, so the numbers agree with the grid', () => {
    const facets = buildFacets(items, q({ sizes: ['S'], colours: ['white'] }), 'category')
    const sizes = Object.fromEntries(facets.sizes.map((o) => [o.value, o.count]))
    // Sizes in wearing order; each count is "this size, in White".
    expect(facets.sizes.map((o) => o.value)).toEqual(['S', 'M', 'L', 'XL'])
    expect(sizes).toEqual({ S: 1, M: 0, L: 0, XL: 1 })
    // Colours: "in stock in S, in this colour".
    expect(Object.fromEntries(facets.colours.map((o) => [o.value, o.count]))).toEqual({ white: 1, olive: 0, sky: 0, lilac: 1 })
    expect(facets.colours.find((o) => o.value === 'white')).toMatchObject({ selected: true, hex: '#F4F2EC' })
    expect(facets.sizes.find((o) => o.value === 'S')?.note).toBe('38-inch chest')
  })

  it('orders sizes and names their Indian sizes as the live shirt chart does', () => {
    const chart = [
      { size: 'S', chestIn: 38 },
      { size: 'L', chestIn: 42 },
      { size: 'M', chestIn: 39 },
      { size: 'XL', chestIn: 44 },
    ]
    const facets = buildFacets(items, EMPTY_QUERY, 'category', chart)
    expect(facets.sizes.map((o) => o.value)).toEqual(['S', 'L', 'M', 'XL'])
    expect(facets.sizes.find((o) => o.value === 'M')?.note).toBe('39-inch chest')
    // A size the chart does not have follows the chart's, in wearing order.
    expect(['4XL', 'XL', 'S', 'XXL'].sort(sizeOrder(chart))).toEqual(['S', 'XL', 'XXL', '4XL'])
  })

  it('offers Sale only when something is reduced, and never on the Sale collection itself', () => {
    expect(buildFacets(items, EMPTY_QUERY, 'category').sale).toEqual({ count: 1, selected: false })
    expect(buildFacets(items, EMPTY_QUERY, 'sale').sale).toBeNull()
    expect(buildFacets([linenShirt, oxfordShirt], EMPTY_QUERY, 'new-in').sale).toBeNull()
  })

  it('lists only the price bands the collection has', () => {
    expect(buildFacets(items, EMPTY_QUERY, 'category').prices.map((o) => o.value)).toEqual(['under-800', 'from-1000'])
  })
})

describe('running a view', () => {
  it('drops values the collection does not have, so chips and counts agree with the grid', () => {
    const result = runListing(items, q({ sizes: ['ZZ'], colours: ['white'] }), 'category')
    expect(result.query.sizes).toEqual([])
    expect(result.total).toBe(2)
  })

  it('sorts by the merchandiser’s order, newness and price', () => {
    expect(sortItems(items, 'recommended').map((i) => i.id)).toEqual([1, 2, 3, 4])
    expect(sortItems(items, 'price-asc').map((i) => i.id)).toEqual([3, 4, 2, 1])
    expect(sortItems(items, 'price-desc').map((i) => i.id)).toEqual([1, 2, 4, 3])
    expect(sortItems(items, 'new').map((i) => i.id)).toEqual([1, 2, 3, 4])
  })

  it('opens New in newest first, items first offered together in the merchandiser’s order', () => {
    const arrivals = [item({ id: 1, isNew: true, firstOffered: 1 }), item({ id: 2, isNew: true, firstOffered: 1 }), item({ id: 3, isNew: true, firstOffered: 9 })]
    const ids = (query: Partial<ListingQuery>, kind: 'new-in' | 'category') => runListing(arrivals, q(query), kind).shown.map((i) => i.id)
    expect(ids({}, 'new-in')).toEqual([3, 1, 2])
    expect(ids({}, 'category')).toEqual([1, 2, 3])
    // Its own order is not also offered as another; the address that asks for it is the plain view.
    expect(sortOptionsFor('new-in').map((o) => o.label)).toEqual(['Newest first', 'Price: low to high', 'Price: high to low'])
    expect(sortLabel('recommended', 'new-in')).toBe('Newest first')
    expect(sortLabel('recommended', 'category')).toBe('Recommended')
    expect(runListing(arrivals, q({ sort: 'new' }), 'new-in').query.sort).toBe('recommended')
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
    expect(PRICE_BANDS.map((b) => b.label)).toEqual(['Under ₹800', '₹800 to ₹999', '₹1,000 and above'])
  })

  it('labels the applied filters and their remove links', () => {
    const query = q({ sizes: ['S'], colours: ['white'], prices: ['under-800'], sale: true })
    const chips = appliedFilters(query, buildFacets(items, query, 'category'))
    expect(chips.map((c) => c.label)).toEqual(['Size: S', 'Colour: White', 'Price: Under ₹800', 'Sale'])
    expect(chips.map((c) => c.removeLabel)).toEqual([
      'Remove filter: size S',
      'Remove filter: colour white',
      'Remove filter: price under ₹800',
      'Remove filter: sale',
    ])
    expect(chips[0]!.query.sizes).toEqual([])
    expect(chips[0]!.query.colours).toEqual(['white'])
  })

  it('explains the chosen sizes under the size buttons', () => {
    const facets = buildFacets(items, q({ sizes: ['S'] }), 'category')
    expect(sizeConversionNote(facets.sizes)).toBe('S fits a 38-inch chest.')
    expect(sizeConversionNote(buildFacets(items, q({ sizes: ['S', 'XL'] }), 'category').sizes)).toBe('S fits a 38-inch chest. XL fits a 44-inch chest.')
    expect(sizeConversionNote(buildFacets(items, EMPTY_QUERY, 'category').sizes)).toBe('Sizes S to XL fit chests of 38 to 44 inches.')
    expect(sizeConversionNote([])).toBeNull()
  })

  it('files a product under its fabric, or the fabric its name gives', () => {
    expect(fabricOf({ slug: 'oxford-cotton', name: 'Oxford cotton' }, 'in striped Oxford cotton')).toEqual({ slug: 'oxford-cotton', name: 'Oxford cotton' })
    expect(fabricOf(null, 'in cotton poplin')).toEqual({ slug: 'cotton-poplin', name: 'Cotton poplin' })
    expect(fabricOf(null, 'in Oxford cotton')).toEqual({ slug: 'oxford-cotton', name: 'Oxford cotton' })
    expect(slugify('Blue stripe')).toBe('blue-stripe')
    expect(slugify('Cuban & band collars')).toBe('cuban-and-band-collars')
  })

  it('puts sizes in wearing order', () => {
    expect(['3XL', 'XL', 'S', 'XXL', 'm', 'L'].sort(compareSizes)).toEqual(['S', 'm', 'L', 'XL', 'XXL', '3XL'])
    expect(['XL', '7.5', 'S', '40', 'XS', '36', 'M', '7'].sort(compareSizes)).toEqual(['XS', 'S', 'M', 'XL', '7', '7.5', '36', '40'])
  })

  it('says how few are left in the size the shopper filtered by', () => {
    expect(cardStockLine(poplinShirt, q({ sizes: ['S'] }), STARTING_LOW_STOCK)).toBe('Only 1 left in S')
    expect(cardStockLine(oxfordShirt, q({ sizes: ['M'] }), STARTING_LOW_STOCK)).toBeNull()
    expect(cardStockLine(poplinShirt, EMPTY_QUERY, STARTING_LOW_STOCK)).toBe('Only 2 left, in S and L')
    // Filtered by colour too, the line counts that colour only: one left in L in Olive, five in White.
    const lShirt = item({
      id: 9,
      colours: linenShirt.colours,
      variants: [
        { colour: 'white', size: 'L', stock: 5 },
        { colour: 'olive', size: 'L', stock: 1 },
      ],
    })
    expect(cardStockLine(lShirt, q({ sizes: ['L'] }), STARTING_LOW_STOCK)).toBeNull()
    expect(cardStockLine(lShirt, q({ sizes: ['L'], colours: ['olive'] }), STARTING_LOW_STOCK)).toBe('Only 1 left in L')
    expect(cardStockLine(lShirt, q({ sizes: ['L'], colours: ['white', 'olive'] }), STARTING_LOW_STOCK)).toBeNull()
  })

  it('matches category names to a search, allowing plurals', () => {
    expect(matchesSearch('Oxford shirts', 'shirt')).toBe(true)
    expect(matchesSearch('Oxford shirts', 'shirts')).toBe(true)
    expect(matchesSearch('Cuban collar shirts', 'cuba')).toBe(true)
    expect(matchesSearch('Linen shirts', 'linens')).toBe(true)
    expect(matchesSearch('Linen shirts', 'denim')).toBe(false)
    expect(matchesSearch('Linen shirts', 'a')).toBe(false)
  })
})

describe('a name inside a sentence', () => {
  it('lowers the first letter, and keeps a place’s capital', () => {
    expect(nameInSentence('Linen shirts')).toBe('linen shirts')
    expect(nameInSentence('Formal shirts')).toBe('formal shirts')
    expect(nameInSentence('Cotton-linen')).toBe('cotton-linen')
    expect(nameInSentence('Oxford shirts')).toBe('Oxford shirts')
    expect(nameInSentence('Oxford cotton')).toBe('Oxford cotton')
    expect(nameInSentence('Cuban collar shirts')).toBe('Cuban collar shirts')
    expect(nameInSentence('T-shirts')).toBe('T-shirts')
    // Only the first letter changes.
    expect(nameInSentence('Shirts for Goa')).toBe('shirts for Goa')
  })
})
