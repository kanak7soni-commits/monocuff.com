/**
 * The collection rules: reading and writing the address, matching, facet counts that agree with
 * the grid, sorting, paging, the applied-filter chips and the words around them.
 */
import { STARTING_LOW_STOCK } from '@/lib/product-display'
import { matchesSearch, searchedWords, searchWords, typedSearch, withTShirts } from '@/lib/search-words'
import { conversionLine, sizeRangeLine, STARTING_BODY_CHARTS } from '@/lib/size-chart'
import { describe, expect, it } from 'vitest'
import {
  appliedFilters,
  buildFacets,
  cardStockLine,
  compareSizes,
  EMPTY_QUERY,
  fabricOf,
  filterColour,
  filterCount,
  isRefinedView,
  isSoldOut,
  itemCount,
  listingHref,
  listingSearch,
  matchesQuery,
  PAGE_SIZE,
  parseListingQuery,
  filtersOffered,
  priceBand,
  priceBands,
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
  colourShown,
  type ListingItem,
  type ListingQuery,
  nameInSentence,
} from '@/lib/listing'

const q = (over: Partial<ListingQuery> = {}): ListingQuery => ({ ...EMPTY_QUERY, ...over })

type Row = Omit<ListingItem['variants'][number], 'shade'> & { shade?: number }

/** A product with a colour of its own for each the filter lists, numbered from 1, unless `shades` says otherwise. */
function item({ variants, ...over }: Partial<Omit<ListingItem, 'variants'>> & { id: number; variants?: Row[] }): ListingItem {
  const made = {
    slug: `p-${over.id}`,
    category: { slug: 'oxford-shirts', name: 'Oxford shirts', sort: 0 },
    price: 999_00,
    priorPrice: null,
    isNew: false,
    sort: over.id,
    firstOffered: 0,
    sizeSystem: 'shirt',
    fabric: { slug: 'oxford-cotton', name: 'Oxford cotton' },
    colours: [{ slug: 'sky', name: 'Sky', hex: '#A9C1D9' }],
    ...over,
  } satisfies Omit<ListingItem, 'shades' | 'variants'>
  const shades = over.shades ?? made.colours.map((colour, index) => ({ id: index + 1, colour: colour.slug }))
  const rows = variants ?? [
    { colour: 'sky', size: 'S', stock: 2 },
    { colour: 'sky', size: 'M', stock: 3 },
  ]
  return { ...made, shades, variants: rows.map((row) => ({ shade: shades.find((shade) => shade.colour === row.colour)!.id, ...row })) }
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
      categories: [],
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

  it('works price bands out from the prices: two to four, at round amounts, each price in exactly one and none empty', () => {
    const R = (rupees: number) => rupees * 100
    const labels = (rupees: number[]) => priceBands(rupees.map(R)).map((b) => b.label)
    expect(labels([699, 799, 899, 999, 1_199])).toEqual(['Under ₹800', '₹800 to ₹999', '₹1,000 and above'])
    expect(labels([999, 1_299])).toEqual(['Under ₹1,200', '₹1,200 and above'])
    expect(labels([2_499, 3_999, 5_499, 7_999])).toEqual(['Under ₹4,000', '₹4,000 to ₹5,999', '₹6,000 and above'])
    expect(labels([500, 600, 700, 10_000])).toEqual(['Under ₹10,000', '₹10,000 and above'])
    // One price, prices no round amount falls between, and none.
    expect(labels([999, 999])).toEqual([])
    expect(labels([1_010, 1_050])).toEqual([])
    expect(priceBands([])).toEqual([])
    for (const prices of [[599, 799, 800, 999, 1_000, 1_199], [450, 1_48_000], [899, 949, 1_099, 1_249, 1_599, 2_999]]) {
      const bands = priceBands(prices.map(R))
      expect(bands.length).toBeGreaterThanOrEqual(2)
      expect(bands.length).toBeLessThanOrEqual(4)
      for (const price of prices) expect(bands.filter((b) => b.matches(R(price))), String(price)).toHaveLength(1)
      for (const band of bands) expect(prices.some((price) => band.matches(R(price))), band.id).toBe(true)
    }
  })

  it('reads any well-formed band in an address, so an old link still narrows the view, and lists it while it is chosen', () => {
    expect(priceBand('800-999')?.matches(999_99)).toBe(true)
    expect(priceBand('999-800')).toBeUndefined()
    expect(priceBand('cheap')).toBeUndefined()
    const { query, facets, matches } = runListing(items, q({ prices: ['under-5000'] }), { kind: 'category' })
    expect(query.prices).toEqual(['under-5000'])
    expect(facets.prices.at(-1)).toMatchObject({ value: 'under-5000', label: 'Under ₹5,000', selected: true })
    expect(matches).toHaveLength(items.length)
  })

  it('offers a filter only when it has more than one choice and the owner has not left it out', () => {
    const facets = buildFacets(items, q({}), 'category')
    expect(filtersOffered(facets)).toEqual({ facets: ['sizes', 'colours', 'fabrics', 'prices'], sale: true })
    expect(filtersOffered(facets, ['fabrics', 'sale'])).toEqual({ facets: ['sizes', 'colours', 'prices'], sale: false })
    // One item: one fabric and one price, so neither filter; its colours and sizes are still choices.
    expect(filtersOffered(buildFacets(items.slice(0, 1), q({}), 'category'))).toEqual({ facets: ['sizes', 'colours'], sale: false })
  })

  it('opens in the order the owner chose, which is not offered twice', () => {
    const collection = { kind: 'sale', opensWith: 'price-asc' } as const
    expect(sortOptionsFor(collection).map((o) => [o.value, o.label])).toEqual([
      ['recommended', 'Price: low to high'],
      ['new', 'New in'],
      ['price-desc', 'Price: high to low'],
    ])
    const prices = runListing(items, q({}), collection).matches.map((i) => i.price)
    expect(prices).toEqual([...prices].sort((a, b) => a - b))
    // An old link that asks for the same order reads as the opening one.
    expect(runListing(items, q({ sort: 'price-asc' }), collection).query.sort).toBe('recommended')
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
      { size: 'S', chestIn: 38, fitsChestCm: [93, 97] },
      { size: 'L', chestIn: 42, fitsChestCm: [103, 107] },
      { size: 'M', chestIn: 39, fitsChestCm: [98, 100] },
      { size: 'XL', chestIn: 44, fitsChestCm: [108, 112] },
    ] as const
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
    expect(buildFacets(items, EMPTY_QUERY, 'category').prices.map((o) => o.value)).toEqual(['under-1000', 'from-1000'])
  })
})

describe('running a view', () => {
  it('drops values the collection does not have, so chips and counts agree with the grid', () => {
    const result = runListing(items, q({ sizes: ['ZZ'], colours: ['white'] }), { kind: 'category' })
    expect(result.query.sizes).toEqual([])
    expect(result.total).toBe(2)
  })

  it('reads a size typed by hand as the collection writes it, whatever its capitals', () => {
    const socks = item({ id: 9, sizeSystem: 'one-size', variants: [{ colour: 'sky', size: 'One size', stock: 3 }] })
    const view = (query: string) => runListing([...items, socks], parseListingQuery(new URLSearchParams(query)), { kind: 'all' })
    expect(view('size=xl&size=m')).toEqual(view('size=XL&size=M'))
    expect(view('size=xl').matches.map((i) => i.id)).toEqual([4])
    expect(view('size=ONE+SIZE').query.sizes).toEqual(['One size'])
    // Typed both ways, it is one filter with one chip.
    const both = view('size=xl,XL')
    expect(appliedFilters(both.query, both.facets).map((chip) => chip.label)).toEqual(['Size: XL'])
    expect(view('size=xs').query.sizes).toEqual([])
    // Two sizes that differ by their capitals alone are each their own.
    const small = item({ id: 10, variants: [{ colour: 'sky', size: 'm', stock: 3 }] })
    expect(runListing([oxfordShirt, small], q({ sizes: ['m'] }), { kind: 'all' }).matches.map((i) => i.id)).toEqual([10])
    expect(runListing([oxfordShirt, small], q({ sizes: ['M'] }), { kind: 'all' }).matches.map((i) => i.id)).toEqual([2])
  })

  it('sorts by the merchandiser’s order, newness and price', () => {
    expect(sortItems(items, 'recommended').map((i) => i.id)).toEqual([1, 2, 3, 4])
    expect(sortItems(items, 'price-asc').map((i) => i.id)).toEqual([3, 4, 2, 1])
    expect(sortItems(items, 'price-desc').map((i) => i.id)).toEqual([1, 2, 4, 3])
    expect(sortItems(items, 'new').map((i) => i.id)).toEqual([1, 2, 3, 4])
  })

  it('opens New in newest first, items first offered together in the merchandiser’s order', () => {
    const arrivals = [item({ id: 1, isNew: true, firstOffered: 1 }), item({ id: 2, isNew: true, firstOffered: 1 }), item({ id: 3, isNew: true, firstOffered: 9 })]
    const ids = (query: Partial<ListingQuery>, kind: 'new-in' | 'category') => runListing(arrivals, q(query), { kind }).shown.map((i) => i.id)
    expect(ids({}, 'new-in')).toEqual([3, 1, 2])
    expect(ids({}, 'category')).toEqual([1, 2, 3])
    // Its own order is not also offered as another; the address that asks for it is the plain view.
    expect(sortOptionsFor({ kind: 'new-in' }).map((o) => o.label)).toEqual(['Newest first', 'Price: low to high', 'Price: high to low'])
    expect(sortLabel('recommended', { kind: 'new-in' })).toBe('Newest first')
    expect(sortLabel('recommended', { kind: 'category' })).toBe('Recommended')
    expect(runListing(arrivals, q({ sort: 'new' }), { kind: 'new-in' }).query.sort).toBe('recommended')
  })

  it('opens Sale with the largest reduction first, and either collection in the owner’s order once there is one', () => {
    const reduced = [item({ id: 1, price: 900_00, priorPrice: 1_000_00 }), item({ id: 2, price: 500_00, priorPrice: 1_000_00 }), item({ id: 3, price: 1_400_00, priorPrice: 2_000_00 })]
    const ids = (collection: { kind: 'sale' | 'new-in'; ownOrder?: boolean }) => runListing(reduced, EMPTY_QUERY, collection).shown.map((i) => i.id)
    expect(ids({ kind: 'sale' })).toEqual([2, 3, 1])
    expect(sortLabel('recommended', { kind: 'sale' })).toBe('Largest reduction')
    expect(ids({ kind: 'sale', ownOrder: true })).toEqual([1, 2, 3])
    expect(sortLabel('recommended', { kind: 'sale', ownOrder: true })).toBe('Recommended')
    expect(sortOptionsFor({ kind: 'new-in', ownOrder: true }).map((o) => o.value)).toEqual(['recommended', 'new', 'price-asc', 'price-desc'])
  })

  it('shows what is sold out last in every order, when the collection has it so, and in its place again with new stock', () => {
    const none = (id: number, over: Partial<ListingItem> = {}) => item({ id, variants: [{ colour: 'sky', size: 'S', stock: 0 }, { colour: 'sky', size: 'M', stock: 0 }], ...over })
    const range = [none(1, { price: 500_00, isNew: true, firstOffered: 9 }), item({ id: 2, price: 900_00 }), none(3, { price: 2_000_00 }), item({ id: 4, price: 700_00, isNew: true, firstOffered: 2 })]
    const ids = (query: Partial<ListingQuery> = {}, soldOutLast = true, from = range) => runListing(from, q(query), { kind: 'category', soldOutLast }).matches.map((i) => i.id)
    expect(ids()).toEqual([2, 4, 1, 3])
    expect(ids({ sort: 'price-asc' })).toEqual([4, 2, 1, 3])
    expect(ids({ sort: 'price-desc' })).toEqual([2, 4, 3, 1])
    expect(ids({ sort: 'new' })).toEqual([4, 2, 1, 3])
    expect(runListing(range, EMPTY_QUERY, { kind: 'category', soldOutLast: true, opensWith: 'price-asc' }).matches.map((i) => i.id)).toEqual([4, 2, 1, 3])
    expect(ids({}, true, [item({ id: 1 }), ...range.slice(1)])).toEqual([1, 2, 4, 3])
    // Turned off, the order says nothing of the stock.
    expect(ids({}, false)).toEqual([1, 2, 3, 4])
  })

  it('counts an item as sold out as its card does: every size at 0, in the colours chosen', () => {
    const shirt = item({ id: 1, colours: [{ slug: 'white', name: 'White', hex: '#F4F2EC' }, { slug: 'olive', name: 'Olive', hex: '#6B6B45' }], variants: [{ colour: 'white', size: 'S', stock: 0 }, { colour: 'olive', size: 'S', stock: 6 }] })
    for (const query of [q(), q({ colours: ['white'] }), q({ colours: ['olive'] })]) expect(isSoldOut(shirt, query)).toBe(cardStockLine(shirt, query, STARTING_LOW_STOCK) === 'Sold out')
    expect(isSoldOut(shirt, q({ colours: ['white'] }))).toBe(true)
    expect(isSoldOut(shirt)).toBe(false)
  })

  it('filters All products by category, in the categories’ order, and no other collection', () => {
    const mixed = [item({ id: 1, category: { slug: 'trousers', name: 'Trousers', sort: 2 } }), item({ id: 2 }), item({ id: 3 })]
    const view = runListing(mixed, parseListingQuery({ category: 'trousers' }), { kind: 'all' })
    expect(view.shown.map((i) => i.id)).toEqual([1])
    expect(view.facets.categories.map((o) => [o.label, o.count, o.selected])).toEqual([['Oxford shirts', 2, false], ['Trousers', 1, true]])
    expect(listingSearch(view.query)).toBe('?category=trousers')
    expect(appliedFilters(view.query, view.facets)[0]).toMatchObject({ label: 'Category: Trousers', removeLabel: 'Remove filter: category trousers' })
    // One category offers no choice, and a category's own page none either.
    expect(runListing([mixed[1]!, mixed[2]!], EMPTY_QUERY, { kind: 'all' }).facets.categories).toEqual([])
    expect(runListing(mixed, parseListingQuery({ category: 'trousers' }), { kind: 'category' }).total).toBe(3)
  })

  it('shows whole pages, and holds the page within range', () => {
    const many = Array.from({ length: 30 }, (_, i) => item({ id: i + 1 }))
    expect(runListing(many, EMPTY_QUERY, { kind: 'category' })).toMatchObject({ total: 30, pageCount: 3 })
    expect(runListing(many, EMPTY_QUERY, { kind: 'category' }).shown).toHaveLength(PAGE_SIZE)
    expect(runListing(many, q({ page: 2 }), { kind: 'category' }).shown).toHaveLength(PAGE_SIZE * 2)
    const last = runListing(many, q({ page: 9 }), { kind: 'category' })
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

  it('explains the chosen sizes under the size buttons, with the figures of the product page', () => {
    const note = (query: Partial<ListingQuery>) => sizeConversionNote(buildFacets(items, q(query), 'category', STARTING_BODY_CHARTS.shirts).sizes)
    expect(note({ sizes: ['S'] })).toBe('S fits a chest of 36½ to 38 in.')
    expect(note({ sizes: ['S', 'XL'] })).toBe('S fits a chest of 36½ to 38 in. XL fits a chest of 42½ to 44 in.')
    expect(note({})).toBe('Sizes S to XL fit a chest of 36½ to 44 in.')
    expect(sizeConversionNote([])).toBeNull()
    // The product page's own lines, which add the Indian sizes and the centimetres.
    const plain = (line: string | null) => line?.replace(/ \(\d+\)/g, '').replace(/ \([^)]*cm\)/, '')
    expect(plain(conversionLine('shirt', 'S'))).toBe(note({ sizes: ['S'] }))
    expect(plain(sizeRangeLine('shirt', ['S', 'M', 'L', 'XL']))).toBe(note({}))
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

  it('filters by a colour named in another script and by a fabric with a long name, each by its own', () => {
    const [pink, blue, brown] = ['गुलाबी', 'नीला', 'Bräunlich & sand'].map((name) => filterColour({ name, hex: '#B07A6E' }))
    expect([pink!.slug, blue!.slug, brown!.slug]).toEqual(['गुलाबी', 'नीला', 'braunlich-and-sand'])
    expect(filterColour({ name: '★', hex: '#B07A6E' }).slug).toBe('other')
    const woven = fabricOf(null, 'in hand-woven, naturally dyed organic cotton and Himalayan nettle from Uttarakhand')
    expect(woven.slug.length).toBeGreaterThan(40)
    // What a filter's form sends comes back as the same filter.
    const query = q({ colours: [pink!.slug, blue!.slug], fabrics: [woven.slug] })
    expect(parseListingQuery(new URLSearchParams(listingSearch(query)))).toEqual(query)
    const shirts = [item({ id: 1, colours: [pink!], fabric: woven, variants: [{ colour: pink!.slug, size: 'M', stock: 2 }] }), item({ id: 2, colours: [blue!], variants: [{ colour: blue!.slug, size: 'M', stock: 2 }] })]
    expect(shirts.filter((one) => matchesQuery(one, q({ colours: [pink!.slug] }))).map((one) => one.id)).toEqual([1])
    expect(shirts.filter((one) => matchesQuery(one, q({ fabrics: [woven.slug] }))).map((one) => one.id)).toEqual([1])
  })

  it('shows a product in the colour the view asks for, and says what is left of that one', () => {
    // White: S and M, none in L. Two blues under one filter: Sky is sold out in M, Navy has one M left. Olive has gone.
    const shirt = item({
      id: 9,
      colours: [{ slug: 'white', name: 'White', hex: '#F4F2EC' }, { slug: 'blue', name: 'Blue', hex: '#3E6A9E' }, { slug: 'olive', name: 'Olive', hex: '#6B6B45' }],
      shades: [{ id: 1, colour: 'white' }, { id: 2, colour: 'blue' }, { id: 3, colour: 'blue' }, { id: 4, colour: 'olive' }],
      variants: [
        { colour: 'white', shade: 1, size: 'S', stock: 9 },
        { colour: 'white', shade: 1, size: 'M', stock: 9 },
        { colour: 'white', shade: 1, size: 'L', stock: 0 },
        { colour: 'blue', shade: 2, size: 'S', stock: 9 },
        { colour: 'blue', shade: 2, size: 'M', stock: 0 },
        { colour: 'blue', shade: 3, size: 'M', stock: 1 },
        { colour: 'blue', shade: 3, size: 'L', stock: 9 },
        { colour: 'olive', shade: 4, size: 'M', stock: 0 },
      ],
    })
    const shown = (over: Partial<ListingQuery>) => colourShown(shirt, q(over))
    // Nothing asked of its colours or sizes: its first colour, as ever.
    expect(shown({})).toBe(1)
    expect(shown({ sale: true, prices: ['800-999'] })).toBe(1)
    expect(shown({ colours: ['blue'] })).toBe(2)
    expect(shown({ colours: ['blue', 'white'] })).toBe(1)
    // In the size asked for as well: the blue that has it.
    expect(shown({ colours: ['blue'], sizes: ['M'] })).toBe(3)
    expect(cardStockLine(shirt, q({ colours: ['blue'], sizes: ['M'] }), STARTING_LOW_STOCK)).toBe('Only 1 left in M')
    // A size alone: a colour that comes in it, not the first, which has none.
    expect(shown({ sizes: ['M'] })).toBe(1)
    expect(shown({ sizes: ['L'] })).toBe(3)
    // Sold out in the only colour asked for: shown in it all the same, and said so.
    expect(shown({ colours: ['olive'] })).toBe(4)
    expect(shown({ colours: ['olive'], sizes: ['M'] })).toBe(4)
    expect(cardStockLine(shirt, q({ colours: ['olive'] }), STARTING_LOW_STOCK)).toBe('Sold out')
    // Olive sold out and blue not: blue comes first.
    expect(shown({ colours: ['olive', 'blue'] })).toBe(2)
    expect(colourShown({ shades: [], variants: [] }, q({ colours: ['blue'] }))).toBeNull()
  })

  it('looks up what was typed in one line, without a sign the database refuses', () => {
    expect(typedSearch('  linen \n  shirt\0 ')).toBe('linen shirt')
    expect(typedSearch('x'.repeat(200))).toHaveLength(80)
    for (const nothing of ['', ' \0 ', undefined, null, 42, ['linen'], { q: 'linen' }]) expect(typedSearch(nothing)).toBe('')
  })

  it('matches category names to a search, allowing plurals', () => {
    expect(matchesSearch('Oxford shirts', 'shirt')).toBe(true)
    expect(matchesSearch('Oxford shirts', 'shirts')).toBe(true)
    expect(matchesSearch('Cuban collar shirts', 'cuba')).toBe(true)
    expect(matchesSearch('Linen shirts', 'linens')).toBe(true)
    expect(matchesSearch('Linen shirts', 'denim')).toBe(false)
    expect(matchesSearch('Linen shirts', 'a')).toBe(false)
  })

  it('reads a word with its accents or without them, in the search and in what it finds', () => {
    for (const [text, typed] of [['Pique polos', 'piqué'], ['Piqué polos', 'pique'], ['Piqué polos', 'PIQUÉ'], ['Pique\u0301 polos', 'piqu'], ['Cotton crêpe', 'crepe cotton']] as const) expect(matchesSearch(text, typed), `${text}: ${typed}`).toBe(true)
    expect(matchesSearch('Piqué polos', 'pica')).toBe(false)
  })

  it('finds the words of a search in a line of text, to mark them', () => {
    const marked = (text: string, query: string) => searchedWords(text, searchWords(query))
    expect(marked('in striped Oxford cotton', 'oxford stripe')).toEqual(['in ', 'stripe', 'd ', 'Oxford', ' cotton'])
    expect(marked('Ecru and Sage', 'écru')).toEqual(['', 'Ecru', ' and Sage'])
    // As the shop writes it, whatever was typed.
    for (const typed of ['ecru', 'Écru', 'e\u0301cru']) expect(marked('Sage and Écru', typed), typed).toEqual(['Sage and ', 'Écru', ''])
    // Words of one or two letters are too small to mark.
    for (const typed of ['in', '%%', '']) expect(marked('in linen', typed), typed).toEqual(['in linen'])
  })

  it('reads a T-shirt as one word, however it is written, which no shirt is', () => {
    for (const typed of ['T-shirt', 't shirt', 't-shirts', 'T–Shirts', 'tshirt', 'TSHIRTS', 'tee', 'Tees', 'tee shirt']) {
      expect(matchesSearch('T-shirts', typed), typed).toBe(true)
      expect(matchesSearch('Men’s t-shirts', typed), typed).toBe(true)
      expect(matchesSearch('Oxford shirts', typed), typed).toBe(false)
    }
    expect(matchesSearch('T-shirts', 'shirt')).toBe(false)
    for (const typed of ['print shirt', 'steel', 'committee', 'white shirt']) expect(withTShirts(typed), typed).toBe(typed)
    expect(withTShirts('mens tee')).toBe('mens T-shirt')
    expect(withTShirts('Black T–shirts in L')).toBe('Black T-shirts in L')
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
