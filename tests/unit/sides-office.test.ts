import { describe, expect, it } from 'vitest'
import {
  categoriesOffLine,
  changedNotice,
  closedEntryLine,
  closedPreviewLine,
  hiddenFabricLine,
  historyLine,
  KEEP_ONE_SIDE,
  lastChangeLine,
  lastSideNote,
  notOnSaleLine,
  notOnShopLine,
  officeStateLine,
  offFacts,
  onFacts,
  previewBand,
  previewHref,
  productBanner,
  publishWhileOffLine,
  sidesConflictMessage,
  sidesFailure,
  turnOffWords,
  turnOnWords,
  unisexNote,
  waitingForLine,
  type Line,
  type SideImpact,
} from '@/lib/admin-sides'
import { categoryWordsOnlyOf, CLOSED_SIDE_WORDS, excerpt, wordsPattern, worthReadingAgain, type ScanItem } from '@/lib/sides-scan'

/*
 * The words of Catalogue, Women and Men (spec/SIDES.md §20): each side's row, the two dialogs with
 * the numbers they are given, the notices, the history, the marks on the rest of the office, and
 * "Worth reading again" (src/lib/sides-scan.ts).
 */

/** A line as the owner reads it. */
const read = (line: Line) => line.parts.map((p) => p.text).join('')
const strong = (line: Line) => line.parts.filter((p) => p.strong).map((p) => p.text)

// Saturday 31 October 2026, 4:40 pm in India.
const offAt = new Date('2026-10-31T11:10:00Z')

/** "Turn off Men?" with the starting catalogue's numbers (§20.3). */
const menImpact: SideImpact = {
  side: 'men',
  collections: 8,
  stories: 1,
  products: ['The Reading Coat', 'The Moss Crew', 'The Merino Crew'],
  unisex: ['The Driving Gloves'],
  fabrics: ['Loden', 'Lambswool'],
  thenSells: { own: 7, unisex: 1, categoriesWithItems: 4 },
  bags: 4,
  wishlists: 2,
  unpaid: { count: 1, until: new Date('2026-10-31T11:22:00Z') },
  openOrders: 6,
  returns: 1,
  notifyWaiting: 5,
  notifyToSend: 3,
  offSince: null,
}

describe('the rows (§20.2)', () => {
  const unisex = { names: ['The Driving Gloves'] }

  it('says what an open side holds', () => {
    const women = onFacts({ side: 'women', open: true, products: 7, categories: 6, stories: 1, ordersPlaced: 32, ordersOpen: 3, waiting: { bags: 0, wishlists: 0, notify: 0 }, offSince: null }, unisex)
    expect(women.line).toBe('7 women’s products and 1 for women and men, in 6 categories, with the women’s home page and 1 journal story.')
    expect(women.muted).toBe('32 orders placed, 3 still open.')
    const one = onFacts({ side: 'men', open: true, products: 1, categories: 1, stories: 0, ordersPlaced: 1, ordersOpen: 0, waiting: { bags: 0, wishlists: 0, notify: 0 }, offSince: null }, { names: [] })
    expect(one.line).toBe('1 men’s product, in 1 category, with the men’s home page.')
    expect(one.muted).toBe('1 order placed, none still open.')
    const none = onFacts({ side: 'men', open: true, products: 1, categories: 1, stories: 0, ordersPlaced: 0, ordersOpen: 0, waiting: { bags: 0, wishlists: 0, notify: 0 }, offSince: null }, { names: [] })
    expect(none.muted).toBe('No orders yet.')
  })

  it('says what a closed side keeps and what waits for it', () => {
    const men = offFacts({ side: 'men', open: false, products: 3, categories: 6, stories: 1, ordersPlaced: 9, ordersOpen: 6, waiting: { bags: 4, wishlists: 2, notify: 5 }, offSince: offAt })
    expect(men.line).toBe('Off since Saturday 31 October, 4:40 pm. Its 3 products, 6 categories, home page and 1 journal story are kept, ready to return.')
    expect(men.muted).toBe('Waiting for Men: 4 bags, 2 wishlists and 5 Notify me requests. 6 open orders carry on as usual.')
    const quiet = offFacts({ side: 'women', open: false, products: 7, categories: 6, stories: 0, ordersPlaced: 0, ordersOpen: 0, waiting: { bags: 1, wishlists: 0, notify: 0 }, offSince: null })
    expect(quiet.line).toBe('Its 7 products, 6 categories and home page are kept, ready to return.')
    expect(quiet.muted).toBe('Waiting for Women: 1 bag.')
  })

  it('keeps one side on, and names the pieces for both', () => {
    expect(lastSideNote('women')).toBe('One side stays on. Turn Men on before turning Women off.')
    expect(unisexNote(unisex)).toBe('The Driving Gloves are for women and men, so they stay on sale while either side is on. Journal stories written for both stay too.')
    expect(unisexNote({ names: ['The Scarf'] })).toBe('The Scarf is for women and men, so it stays on sale while either side is on. Journal stories written for both stay too.')
    expect(unisexNote({ names: ['The Driving Gloves', 'The Scarf', 'The Belt', 'The Hat', 'The Umbrella'] })).toBe(
      'The Driving Gloves, the Scarf, the Belt and 2 more are for women and men, so they stay on sale while either side is on. Journal stories written for both stay too.',
    )
  })

  it('says when the sides last changed, and lists the history with the notes', () => {
    expect(lastChangeLine(null)).toBe('Both sides have been on since the shop opened.')
    expect(lastChangeLine({ side: 'men', open: false, at: offAt, by: 'Priya Nair', note: null })).toBe('Men was turned off by Priya Nair on Saturday 31 October at 4:40 pm.')
    expect(lastChangeLine({ side: 'men', open: true, at: offAt, by: 'Priya Nair', note: null })).toBe('Men was turned on again by Priya Nair on Saturday 31 October at 4:40 pm.')
    expect(historyLine({ side: 'men', open: false, at: offAt, by: 'Priya Nair', note: 'Between seasons, until March' })).toEqual({ title: 'Men turned off by Priya Nair', note: '“Between seasons, until March”' })
    expect(historyLine({ side: 'women', open: true, at: offAt, by: 'Priya Nair', note: null })).toEqual({ title: 'Women turned on by Priya Nair', note: null })
  })
})

describe('“Turn off Men?” (§20.3)', () => {
  const words = turnOffWords(menImpact, [{ text: 'Wool that lasts: one photograph shows the Reading Coat, so it will not show.', href: '/admin/site/journal/3' }], previewHref('men', false))
  const section = (heading: string) => words.sections.find((s) => s.heading === heading)!

  it('opens with what the shop becomes and the preview', () => {
    expect(words.title).toBe('Turn off Men?')
    expect(read(words.intro)).toBe('The shop will show Women only, laid out as a shop for women: no Women and Men switch, and no men’s menus, pages or products. Nothing is deleted, and you can turn Men on again at any time.')
    expect(words.intro.link).toEqual({ label: 'Preview the shop with Men off', href: '/admin/preview/sides/women?off=men' })
    expect(words.confirmLabel).toBe('Turn off Men')
    expect(words.pendingLabel).toBe('Turning off Men')
    expect(words.noteHint).toBe('For example, why, and until when.')
    expect(words.notice).toBeNull()
  })

  it('gives the numbers on the shop', () => {
    const lines = section('On the shop').lines.map(read)
    expect(lines).toEqual([
      'The men’s home page, its 8 collection pages (6 categories, New in and Sale) and 1 journal story come off the shop. Their addresses show a page saying men’s clothing is not sold at present, and search engines are told to drop them.',
      '3 products are no longer sold: the Reading Coat, the Moss Crew and the Merino Crew. The Driving Gloves, for women and men, stay on sale.',
      '2 fabrics, Loden and Lambswool, leave the fabric pages: only men’s products use them.',
      'Links to men’s pages in your emails, advertisements and social posts will reach that page too.',
      'The shop will then sell 8 products: 7 women’s and the Driving Gloves, in 4 categories with items.',
    ])
    expect(strong(section('On the shop').lines[0]!)).toEqual(['8 collection pages', '1 journal story'])
    expect(strong(section('On the shop').lines[4]!)).toEqual(['8 products', '4 categories'])
  })

  it('gives the numbers for customers', () => {
    expect(section('For customers').lines.map(read)).toEqual([
      '4 bags and 2 wishlists hold these products. Customers see them as no longer available, and checkout leaves them out. Nothing is removed.',
      '1 order waiting for payment can still be paid until 4:52 pm.',
      'Orders already placed are not affected: 6 open orders and 1 return carry on as usual, exchanges included.',
      '5 Notify me requests wait until Men is on again.',
    ])
    expect(section('Worth reading again').lines.map(read)).toEqual(['Wool that lasts: one photograph shows the Reading Coat, so it will not show.'])
    expect(section('Worth reading again').lines[0]!.link).toEqual({ label: 'Open it', href: '/admin/site/journal/3' })
  })

  it('leaves out a line whose number is nought, and handles one and many', () => {
    const quiet = turnOffWords({ ...menImpact, stories: 0, fabrics: ['Loden'], bags: 1, wishlists: 0, unpaid: { count: 0, until: null }, openOrders: 1, returns: 0, notifyWaiting: 1 }, [], previewHref('men', false))
    const onShop = quiet.sections[0]!.lines.map(read)
    expect(onShop[0]).toBe('The men’s home page and its 8 collection pages (6 categories, New in and Sale) come off the shop. Their addresses show a page saying men’s clothing is not sold at present, and search engines are told to drop them.')
    expect(onShop[2]).toBe('1 fabric, Loden, leaves the fabric pages: only men’s products use it.')
    expect(quiet.sections[1]!.lines.map(read)).toEqual([
      '1 bag holds these products. Customers see them as no longer available, and checkout leaves them out. Nothing is removed.',
      'Orders already placed are not affected: 1 open order carries on as usual, exchanges included.',
      '1 Notify me request waits until Men is on again.',
    ])
    expect(quiet.sections.map((s) => s.heading)).toEqual(['On the shop', 'For customers'])
    const none = turnOffWords({ ...menImpact, bags: 0, wishlists: 0, unpaid: { count: 0, until: null }, openOrders: 0, returns: 0, notifyWaiting: 0 }, [], previewHref('men', false))
    expect(none.sections.map((s) => s.heading)).toEqual(['On the shop'])
  })

  it('names up to four products, and sends the owner to Products for more', () => {
    const many = turnOffWords({ ...menImpact, products: ['A', 'B', 'C', 'D', 'E', 'F', 'G'] }, [], '/x')
    const line = many.sections[0]!.lines[1]!
    expect(read(line)).toBe('7 products are no longer sold. The Driving Gloves, for women and men, stay on sale.')
    expect(line.link).toEqual({ label: 'See them in Products', href: '/admin/products?side=men' })
  })

  it('says so first when nothing would be left to sell', () => {
    const empty = turnOffWords({ ...menImpact, unisex: [], thenSells: { own: 0, unisex: 0, categoriesWithItems: 0 } }, [], '/x')
    expect(empty.notice).toBe('No women’s product is on sale, so the shop will have nothing to sell. Its pages stay open.')
    expect(empty.sections[0]!.lines.map(read).some((l) => l.startsWith('The shop will then sell'))).toBe(false)
  })

  it('reads the same with the women’s numbers', () => {
    const women = turnOffWords({ ...menImpact, side: 'women', products: ['The Ink Coat'], fabrics: [], thenSells: { own: 3, unisex: 1, categoriesWithItems: 3 } }, [], previewHref('women', false))
    expect(women.title).toBe('Turn off Women?')
    expect(women.intro.link?.href).toBe('/admin/preview/sides/men?off=women')
    expect(women.sections[0]!.lines.map(read).at(-1)).toBe('The shop will then sell 4 products: 3 men’s and the Driving Gloves, in 3 categories with items.')
  })
})

describe('“Turn on Men?” (§20.4)', () => {
  it('says what comes back, and how many customers are told', () => {
    const words = turnOnWords({ ...menImpact, offSince: offAt }, previewHref('men', true))
    expect(words.title).toBe('Turn on Men?')
    expect(read(words.intro)).toBe('The shop will show Women and Men again, with the switch in the header, as it was before Men was turned off on Saturday 31 October at 4:40 pm.')
    expect(words.intro.link).toEqual({ label: 'Preview the shop with Men on again', href: '/admin/preview/sides/men?on=men' })
    expect(words.sections[0]!.lines.map(read)).toEqual([
      'The men’s home page, its 8 collection pages (6 categories, New in and Sale) and 1 journal story return to the shop, its menus and the sitemap.',
      '3 products go back on sale, with the prices and stock they have now.',
      '4 bags and 2 wishlists show these products as available again.',
      '3 customers asked to hear when a size is back, and it is in stock now. Each is sent one message, as promised.',
    ])
    expect(words.noteHint).toBe('For example, why.')
    expect(words.confirmLabel).toBe('Turn on Men')
    const quiet = turnOnWords({ ...menImpact, bags: 0, wishlists: 0, notifyToSend: 1 }, '/x')
    expect(quiet.sections[0]!.lines.map(read).at(-1)).toBe('1 customer asked to hear when a size is back, and it is in stock now. They are sent one message, as promised.')
  })
})

describe('after the change, and across the office (§20.5, §20.7, §20.8)', () => {
  it('confirms the change and marks the office while a side is off', () => {
    expect(changedNotice('men', false)).toBe('Men is off. The shop now shows Women only.')
    expect(changedNotice('men', true)).toBe('Men is on again. The shop shows Women and Men.')
    expect(officeStateLine('men')).toEqual({ short: 'Men is off', long: 'Men is off. The shop shows Women only.' })
    expect(officeStateLine('women').long).toBe('Women is off. The shop shows Men only.')
    expect(sidesFailure('men', false)).toBe('Men could not be turned off. Nothing has changed. Please try again.')
    expect(KEEP_ONE_SIDE).toBe('Keep Women or Men open: the shop needs at least one.')
    expect(sidesConflictMessage('Priya Nair', new Date('2026-10-31T10:10:00Z'), new Date('2026-10-31T11:00:00Z'))).toMatch(/^Priya Nair changed this .+\. Open the latest version to see their change\.$/)
  })

  it('marks the closed side’s products, documents, fabrics and Notify me counts', () => {
    expect(notOnSaleLine('men')).toBe('Not on sale while Men is off')
    expect(productBanner('men')).toBe('Men is off, so this product is not on sale. Changes are saved and show when Men is on again.')
    expect(notOnShopLine('men')).toBe('Not on the shop while Men is off')
    expect(publishWhileOffLine('men')).toBe('It goes on sale when Men is turned on.')
    expect(closedEntryLine('men')).toBe('Not on the shop while Men is off. You can still edit and preview it.')
    expect(closedPreviewLine('men')).toBe('Men is off. Customers do not see this page.')
    expect(hiddenFabricLine('men')).toBe('Hidden: all its products are men’s, and Men is off.')
    expect(waitingForLine('men')).toBe('waiting for Men')
    expect(categoriesOffLine('men')).toEqual({ text: 'Men is off. Customers do not see these categories.', link: 'Women and Men' })
  })

  it('opens the preview of the home page the shop would show, with its bar', () => {
    expect(previewHref('men', false)).toBe('/admin/preview/sides/women?off=men')
    expect(previewHref('women', false)).toBe('/admin/preview/sides/men?off=women')
    expect(previewHref('men', true)).toBe('/admin/preview/sides/men?on=men')
    expect(previewBand('men', false)).toEqual({ lead: 'Preview for staff.', rest: 'The shop as it will look with Men off. Customers still see Women and Men.' })
    expect(previewBand('men', true)).toEqual({ lead: 'Preview for staff.', rest: 'The shop as it will look with Men on again. Customers still see Women only.' })
  })
})

describe('“Worth reading again” (§20.3, src/lib/sides-scan.ts)', () => {
  const context = {
    closed: 'men' as const,
    productNames: ['The Reading Coat', 'The Moss Crew', 'The Merino Crew'],
    fabricNames: ['Lambswool'],
    closedCategoryNames: ['Coats & jackets', 'Tailoring', 'Knitwear', 'Shirts', 'Trousers', 'Accessories'],
    openCategoryNames: ['Coats & jackets', 'Knitwear', 'Shirts & blouses', 'Dresses', 'Trousers & skirts', 'Accessories'],
    linkIsOpen: (href: string) => !href.startsWith('/men') && href !== '/products/the-reading-coat' && href !== '/journal/making-the-reading-coat',
    emptyCategories: ['Shirts & blouses', 'Trousers & skirts'],
    shownCategories: 6,
  }
  const item = (over: Partial<ScanItem>): ScanItem => ({ where: 'A page', href: '/admin/site/pages/1', texts: [], labels: [], links: [], ...over })

  it('finds the closed side’s words as whole words, with either apostrophe', () => {
    const men = wordsPattern([...CLOSED_SIDE_WORDS.men])!
    expect(men.test('Shirts for men')).toBe(true)
    expect(men.test("The men's coats")).toBe(true)
    expect(men.test('in his size')).toBe(true)
    expect(men.test('Our women’s coats')).toBe(false)
    expect(men.test('the measurements')).toBe(false)
    expect(men.test('Mumbai')).toBe(false)
    const women = wordsPattern([...CLOSED_SIDE_WORDS.women])!
    expect(women.test('a heel changes where the hem should end')).toBe(true)
    expect(women.test('Where we are here')).toBe(false)
    expect(wordsPattern([])).toBeNull()
  })

  it('scans the closed side’s category words in link labels only, never the craft in running text', () => {
    expect(categoryWordsOnlyOf(context.closedCategoryNames, context.openCategoryNames)).toEqual(['tailoring'])
    expect(categoryWordsOnlyOf(context.openCategoryNames, context.closedCategoryNames).sort()).toEqual(['blouses', 'dresses', 'skirts'])
    const careers = item({ where: 'Careers', texts: ['For tailoring roles, write to us with photographs of your work.'] })
    expect(worthReadingAgain([careers], { ...context, emptyCategories: [] })).toEqual([])
    const menu = item({ where: 'Menus and footer', labels: ['Tailoring'] })
    expect(worthReadingAgain([menu], { ...context, emptyCategories: [] }).map((w) => w.text)).toEqual(['Menus and footer: “Tailoring” reads oddly with Men off.'])
  })

  it('lists photographs and product sections of hidden pieces, Read next replaced and Shop the story left empty', () => {
    const stories = [
      item({ where: 'Wool that lasts', href: '/admin/site/journal/3', story: { hiddenPhotos: ['The Reading Coat'], hiddenProducts: [], readNextHidden: false, shopTheStoryEmpty: false } }),
      item({ where: 'Why we still cut one layer at a time', href: '/admin/site/journal/1', story: { hiddenPhotos: [], hiddenProducts: [], readNextHidden: true, shopTheStoryEmpty: false } }),
      item({ where: 'How to pack for a winter city break', href: '/admin/site/journal/2', story: { hiddenPhotos: [], hiddenProducts: ['The Moss Crew'], readNextHidden: true, shopTheStoryEmpty: true } }),
    ]
    expect(worthReadingAgain(stories, { ...context, emptyCategories: [] }).map((w) => w.text)).toEqual([
      'Wool that lasts: one photograph shows the Reading Coat, so it will not show.',
      'How to pack for a winter city break: a product section shows the Moss Crew, so it will not show.',
      'Why we still cut one layer at a time and How to pack for a winter city break: their Read next is a men’s story, so the newest other story shows instead.',
      'How to pack for a winter city break: no piece in Shop the story stays on sale, so the story ends with Read next.',
    ])
  })

  it('lists links to hidden addresses, the hidden names and the open side’s empty categories', () => {
    const page = item({
      where: 'About monocuff',
      texts: ['Our knitwear is made in Italy, and the Reading Coat is cut in Portugal.'],
      links: [
        { label: 'Notes from the cutting table', href: '/journal/making-the-reading-coat' },
        { label: 'Gift cards', href: '/gift-cards' },
        { label: 'WhatsApp', href: 'https://wa.me/1' },
      ],
    })
    const entries = worthReadingAgain([page], context)
    expect(entries.map((w) => w.text)).toEqual([
      'About monocuff: “Notes from the cutting table” links to a page that will be hidden, so it shows as words without a link, or is left out of a menu.',
      'About monocuff: “…knitwear is made in Italy, and the Reading Coat is cut in Portugal.” reads oddly with Men off.',
      'Shirts & blouses and Trousers & skirts have no items, so two of the six links in the women’s menu lead to an empty page. You can hide them in Categories until they have something in them.',
    ])
    expect(entries.at(-1)!.href).toBe('/admin/categories')
    expect(excerpt('A long sentence before the word Loden and a long sentence after it ends', /Loden/.exec('Loden')!)).toBe('…long sentence before the word Loden and a long sentence after it…')
  })

  it('reads one empty category in the singular', () => {
    const one = worthReadingAgain([], { ...context, closed: 'women', emptyCategories: ['Tailoring'], shownCategories: 6 })
    expect(one.map((w) => w.text)).toEqual(['Tailoring has no items, so one of the six links in the men’s menu leads to an empty page. You can hide it in Categories until it has something in it.'])
  })
})
