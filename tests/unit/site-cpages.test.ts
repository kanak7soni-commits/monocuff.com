import { describe, expect, it } from 'vitest'
import { readNextFor } from '@/app/(shop)/journal/read-next'
import { contentPages, journalStories } from '@/content'
import { blocksFor, blocksOnShop, pageFor, storyFor, type OffShop } from '@/content/text'
import type { Block } from '@/content/types'
import { addColumn, anchorFor, BLOCK_KINDS, blockExcerpt, blockName, markedWords, moveColumn, newBlock, productSlugsIn, removeColumn, storedListItem, storedTableRow } from '@/lib/site/block-editing'
import { blockSchema, pageDocumentSchema } from '@/lib/site/content'
import { checkCopy, problemsByField } from '@/lib/site/copy-checks'
import { blockFields, pageFields, storyFields } from '@/lib/site/copy-fields'
import { startingFacts } from '@/lib/site/facts'
import { PAIRED_NOTE, sideNotes, wordingNotes } from '@/lib/site/side-checks'
import { normaliseShownWhen, oneSide, scopeOf, shownIn, shownWhenLine } from '@/lib/sides'
import { startingPages, startingStories } from '@/server/site/starting-content'

/*
 * The pure parts of the written pages and journal editors (Site, Pages and Site, Journal): the
 * section editor's helpers, the live checks of "Show this when the shop sells" and "Wording for one
 * side" (spec/SIDES.md §12), the shop's state applied to the starting content, and Read next.
 */

describe('the state of the shop (src/lib/sides.ts)', () => {
  it('reads the stored setting, and shows everything without a condition in every state', () => {
    expect(scopeOf({ women: true, men: true }).state).toBe('both')
    expect(scopeOf({ women: true, men: false })).toMatchObject({ state: 'women', only: 'women', closed: 'men' })
    expect(scopeOf({ women: false, men: true })).toMatchObject({ state: 'men', only: 'men', closed: 'women' })
    expect(shownIn(undefined, 'men')).toBe(true)
    expect(shownIn(['both', 'women'], 'men')).toBe(false)
    expect(oneSide('Both', { women: 'Women' }, 'women')).toBe('Women')
    expect(oneSide('Both', { women: 'Women' }, 'men')).toBe('Both')
    expect(oneSide('Both', { women: '' }, 'women')).toBe('Both')
  })

  it('says what a condition means in the office’s words, and stores all three ticked as always', () => {
    expect(shownWhenLine(['both', 'women'])).toBe('Shown while the shop sells women’s clothing')
    expect(shownWhenLine(['both', 'men'])).toBe('Shown while the shop sells men’s clothing')
    expect(shownWhenLine(['both'])).toBe('Shown while the shop sells both women’s and men’s clothing')
    expect(shownWhenLine(['women'])).toBe('Shown while the shop sells women’s clothing only')
    expect(shownWhenLine(['men'])).toBe('Shown while the shop sells men’s clothing only')
    expect(shownWhenLine(['women', 'men'])).toBe('Shown while the shop sells women’s or men’s clothing, not both')
    expect(shownWhenLine(['both', 'women', 'men'])).toBeNull()
    expect(normaliseShownWhen(['men', 'both', 'women'])).toBeUndefined()
    expect(normaliseShownWhen(['men', 'both'])).toEqual(['both', 'men'])
  })
})

describe('the starting content in each state (spec/SIDES.md §12.4)', () => {
  it('reads exactly as stored while the shop sells both sides', () => {
    for (const page of contentPages) {
      const shown = pageFor(page, 'both')
      // Parts set for one side only leave; nothing else changes.
      expect(shown.blocks).toEqual(page.blocks.filter((b) => shownIn(b.shownWhen, 'both')).map((b) => (b.type === 'list' ? { ...b, items: b.items.filter((i) => typeof i === 'string' || shownIn(i.shownWhen, 'both')) } : b.type === 'table' ? { ...b, rows: b.rows.filter((r) => Array.isArray(r) || shownIn(r.shownWhen, 'both')) } : b)))
      expect(shown.description).toBe(page.description)
      expect(shown.intro).toBe(page.intro)
    }
    for (const story of journalStories) expect(storyFor(story, 'both').readMinutes).toBe(story.readMinutes)
  })

  it('leaves no heading empty, pairs no photographs badly and pairs the sides in no words, in any state', () => {
    for (const page of contentPages) expect(sideNotes(page.blocks)).toEqual([])
    for (const story of journalStories) expect(sideNotes(story.blocks)).toEqual([])
    for (const page of contentPages) {
      expect(wordingNotes([{ path: 'description', text: page.description, oneSide: page.descriptionOneSide }, { path: 'intro', text: page.intro, oneSide: page.introOneSide }])).toEqual([])
    }
  })

  it('shows the size guide’s parts for the side the shop sells', () => {
    const guide = contentPages.find((p) => p.href === '/help/size-guide')!
    const headings = (state: 'women' | 'men') => blocksFor(guide.blocks, state).flatMap((b) => (b.type === 'h2' ? [b.text] : []))
    expect(headings('men')).toEqual(['Shirt sizes', 'T-shirt sizes', 'How to measure', 'Size assistance'])
    // The guide has no part for one side only.
    expect(headings('women')).toEqual(headings('men'))
  })

  it('leaves every T-shirt part out of the size guide while the category is hidden, and the rest reads as it did', () => {
    const guide = contentPages.find((p) => p.href === '/help/size-guide')!
    const off = (shown: boolean): OffShop => ({ categoryShown: (slug) => shown || slug !== 't-shirts', isOffered: () => true, products: new Set(), photographs: new Set(), linkIsOpen: () => true })
    const hidden = blocksOnShop(guide.blocks, off(false))
    expect(blocksOnShop(guide.blocks, off(true))).toHaveLength(guide.blocks.length)
    expect(hidden.flatMap((b) => (b.type === 'h2' ? [b.text] : []))).toEqual(['Shirt sizes', 'How to measure', 'Size assistance'])
    expect(hidden.flatMap((b) => (b.type === 'sizeChart' ? [b.chart] : []))).toEqual(['shirts', 'shirts'])
    // The one mention left is what to wear while measuring.
    expect(JSON.stringify(hidden).match(/T-shirt/g)).toHaveLength(1)
    expect(JSON.stringify(hidden)).toContain('over a vest or a thin T-shirt')
  })

  it('turns a gallery left with one photograph into a photograph beside the words', () => {
    const gallery: Block = {
      type: 'gallery',
      images: [
        { src: '/images/fabrics/denim.jpg', alt: 'Denim, folded on a table in soft light', shownWhen: ['both', 'men'] },
        { src: '/images/fabrics/chambray.jpg', alt: 'Grey chambray, close up on a table' },
      ],
    }
    expect(blocksFor([gallery], 'women')).toEqual([{ type: 'image', layout: 'aside', src: '/images/fabrics/chambray.jpg', alt: 'Grey chambray, close up on a table' }])
    expect(blocksFor([gallery], 'both')).toHaveLength(1)
    expect(blocksFor([gallery], 'both')[0]!.type).toBe('gallery')
  })
})

describe('the live checks of side conditions', () => {
  it('flags two photographs in a row of which both or neither show in a state', () => {
    const photo = (shownWhen: Block['shownWhen']): Block => ({ type: 'image', src: '/images/fabrics/denim.jpg', alt: 'Denim, folded on a table in soft light', shownWhen })
    expect(sideNotes([photo(['both', 'men']), photo(['women'])])).toEqual([])
    expect(sideNotes([photo(['both', 'men']), photo(['both', 'women'])])).toEqual([{ path: 'blocks.1', message: 'With these settings, both photographs or neither will sometimes show.' }])
  })

  it('flags a heading with nothing under it in a state it shows in', () => {
    const blocks: Block[] = [
      { type: 'h2', text: 'Collars', id: 'collars' },
      { type: 'p', text: 'Button-down collars.', shownWhen: ['both', 'men'] },
      { type: 'h2', text: 'Cuffs', id: 'cuffs' },
      { type: 'p', text: 'Single-button cuffs.' },
    ]
    expect(sideNotes(blocks)).toEqual([{ path: 'blocks.0', message: 'Nothing under this heading shows while the shop sells women only. Set the heading to show only when its content does.' }])
  })

  it('flags words that pair the sides where they show with one side off, unless one-side words replace them', () => {
    const blocks: Block[] = [
      { type: 'p', text: 'Clothes for women and men.' },
      { type: 'p', text: 'Clothes for women and men.', shownWhen: ['both'] },
      { type: 'p', text: 'Clothes for women and men.', oneSide: { women: 'Clothes for women.', men: 'Clothes for men.' } },
      { type: 'list', items: ['Whether you browse Women or Men.', { text: 'Your bag.', oneSide: { men: 'Women’s and men’s bags.' } }] },
    ]
    expect(sideNotes(blocks)).toEqual([
      { path: 'blocks.0.text', message: PAIRED_NOTE },
      { path: 'blocks.3.items.0', message: PAIRED_NOTE },
      { path: 'blocks.3.items.1.oneSide.men', message: PAIRED_NOTE },
    ])
  })
})

describe('the section editor’s helpers', () => {
  it('offers every kind of section in plain words, and each fresh one is the shape the schema expects once filled in', () => {
    expect(BLOCK_KINDS.map((k) => k.label)).toEqual(['Paragraph', 'Heading', 'Subheading', 'List', 'Table', 'Note', 'Terms and descriptions', 'Questions and answers', 'Photograph', 'Photographs side by side', 'Quote', 'Product', 'Products', 'Button', 'Size chart'])
    for (const kind of BLOCK_KINDS) {
      const block = newBlock(kind.type)
      expect(block.type).toBe(kind.type)
      // An empty section is refused until it is filled in (a size chart is complete as it comes).
      expect(blockSchema.safeParse(block).success).toBe(kind.type === 'sizeChart')
    }
  })

  it('works out a heading’s address from its words, kept apart from the others', () => {
    expect(anchorFor('Refunds & exchanges')).toBe('refunds-exchanges')
    expect(anchorFor('What’s included?')).toBe('whats-included')
    expect(anchorFor('Cuffs', ['cuffs'])).toBe('cuffs-2')
    expect(anchorFor('Cuffs', ['cuffs', 'cuffs-2'])).toBe('cuffs-3')
    expect(anchorFor('')).toBe('section')
    expect(anchorFor('a'.repeat(90))).toHaveLength(56)
  })

  it('refuses a heading link that another heading of the page has, which a link would never reach', () => {
    const facts = startingFacts
    const said = (blocks: Block[]) => problemsByField(checkCopy(blockFields(blocks, 'blocks'), { facts }))
    const cuffs: Block = { type: 'h2', text: 'Cuffs', id: 'cuffs' }
    const untitled: Block = { type: 'h3', text: 'Collars' }
    expect(said([cuffs, untitled, { type: 'h3', text: 'More on cuffs', id: 'cuffs-2' }, untitled])).toEqual({})
    expect(said([cuffs, untitled, { type: 'h3', text: 'More on cuffs', id: 'cuffs' }, { type: 'h2', text: 'Care', id: 'care' }])).toEqual({ 'blocks.2.id': 'Another heading on this page has this heading link. Enter a different one.' })
    // Every page and story the shop begins with has headings a link can reach.
    for (const page of startingPages()) expect(problemsByField(checkCopy(pageFields(page.document), { facts })), page.href).toEqual({})
    for (const story of startingStories()) expect(problemsByField(checkCopy(storyFields(story.document), { facts })), story.slug).toEqual({})
  })

  it('sums a section up in a line', () => {
    expect(blockName({ type: 'h2', text: 'Refunds', id: 'refunds' }, 0)).toBe('Heading: Refunds')
    expect(blockName({ type: 'p', text: '' }, 3)).toBe('Paragraph 4')
    expect(blockExcerpt({ type: 'p', text: 'See [Delivery](/help/delivery) for times.' })).toBe('See Delivery for times.')
    expect(blockExcerpt({ type: 'list', items: ['One', { text: 'Two' }] })).toBe('2 points: One')
    expect(blockExcerpt({ type: 'product', slug: 'the-oxford-shirt' }, () => 'The Oxford Shirt')).toBe('The Oxford Shirt')
    // The size guide's two charts are told apart by their unit.
    expect(blockExcerpt({ type: 'sizeChart', chart: 'shirts', unit: 'cm' })).toBe('Shirt sizes, centimetres')
    expect(blockExcerpt({ type: 'sizeChart', chart: 'shirts', unit: 'in' })).toBe('Shirt sizes, inches')
    // Facts are filled in before the links are taken out, so a fact that is a link reads as its words.
    const fill = (text: string) => text.replace('{{phoneLink}}', '[+91 22 6900 0418](tel:+912269000418)')
    expect(blockExcerpt({ type: 'p', text: 'Call {{phoneLink}}, Monday to Saturday.' }, undefined, fill)).toBe('Call +91 22 6900 0418, Monday to Saturday.')
    expect(blockName({ type: 'p', text: 'Call {{phoneLink}}.' }, 0, undefined, fill)).toBe('Paragraph: Call +91 22 6900 0418.')
  })

  it('sets words in bold or italic, and takes the marks off again', () => {
    const put = (text: string, start: number, end: number, mark: '**' | '_') => {
      const { from, to, words } = markedWords(text, start, end, mark)
      return text.slice(0, from) + words + text.slice(to)
    }
    expect(put('Free returns today', 5, 13, '**')).toBe('Free **returns** today')
    // With nothing highlighted: the word the cursor is in, or words to type over.
    expect(put('Free returns today', 7, 7, '_')).toBe('Free _returns_ today')
    expect(put('Free ', 5, 5, '**')).toBe('Free **bold text**')
    // Again on marked words, with or without their marks highlighted.
    expect(put('Free **returns** today', 7, 14, '**')).toBe('Free returns today')
    expect(put('Free **returns** today', 5, 16, '**')).toBe('Free returns today')
    expect(put('Free **returns** today', 7, 14, '_')).toBe('Free **_returns_** today')
  })

  it('holds a button and a row of products: chosen, up to eight and each once, or the newest of a collection', () => {
    const shirts = Array.from({ length: 8 }, (_, i) => `shirt-${i + 1}`)
    const ok = (block: unknown) => blockSchema.safeParse(block).success
    expect(ok({ type: 'button', label: 'Shop linen shirts', href: '/men/linen-shirts' })).toBe(true)
    expect(ok({ type: 'button', label: 'Shop', href: 'javascript:alert(1)' })).toBe(false)
    expect(ok({ type: 'products', from: 'picked', slugs: shirts })).toBe(true)
    expect(ok({ type: 'products', from: 'picked', slugs: [...shirts, 'shirt-9'] })).toBe(false)
    expect(ok({ type: 'products', from: 'picked', slugs: ['shirt-1', 'shirt-1'] })).toBe(false)
    expect(ok({ type: 'products', from: 'newest', slugs: [], collection: 'sale', count: 4 })).toBe(true)
    expect(ok({ type: 'products', from: 'newest', slugs: [], count: 5, collection: 'sale' })).toBe(false)
    const row: Block = { type: 'products', title: 'For the season', from: 'picked', slugs: ['shirt-1', 'shirt-2'] }
    expect(blockExcerpt(row)).toBe('For the season')
    expect(blockExcerpt({ ...row, title: undefined }, (slug) => (slug === 'shirt-1' ? 'The Oxford Shirt' : undefined))).toBe('The Oxford Shirt, shirt-2')
    expect(productSlugsIn([row, { ...row, from: 'newest', collection: 'sale', slugs: ['shirt-9'] }])).toEqual(['shirt-1', 'shirt-2'])
    // Only what the section shows is checked.
    expect(blockFields([row, { ...row, title: undefined, from: 'newest', collection: 'linen-shirts' }], 'blocks').map((f) => [f.path, f.kind])).toEqual([
      ['blocks.0.title', 'text'],
      ['blocks.0.slugs.0', 'product'],
      ['blocks.0.slugs.1', 'product'],
      ['blocks.1.collection', 'category'],
    ])
  })

  it('leaves out a button to somewhere off the shop, and a row of products with none left', () => {
    const off: OffShop = {
      categoryShown: (slug) => slug === 'linen-shirts',
      products: new Set(['hidden-shirt']),
      photographs: new Set(),
      isOffered: () => true,
      linkIsOpen: (href) => href !== '/offers/diwali',
    }
    const shown = blocksOnShop(
      [
        { type: 'button', label: 'Diwali', href: '/offers/diwali' },
        { type: 'button', label: 'WhatsApp', href: 'https://wa.me/912269000418' },
        { type: 'products', from: 'picked', slugs: ['hidden-shirt', 'the-oxford-shirt'] },
        { type: 'products', from: 'picked', slugs: ['hidden-shirt'] },
        { type: 'products', from: 'newest', slugs: [], collection: 't-shirts' },
        { type: 'products', from: 'newest', slugs: [], collection: 'linen-shirts' },
        { type: 'products', from: 'newest', slugs: [], collection: 'new-in' },
        { type: 'p', text: 'Read about [**Diwali**](/offers/diwali).' },
      ],
      off,
    )
    expect(shown).toEqual([
      { type: 'button', label: 'WhatsApp', href: 'https://wa.me/912269000418' },
      { type: 'products', from: 'picked', slugs: ['the-oxford-shirt'] },
      { type: 'products', from: 'newest', slugs: [], collection: 'linen-shirts' },
      { type: 'products', from: 'newest', slugs: [], collection: 'new-in' },
      { type: 'p', text: 'Read about **Diwali**.' },
    ])
  })

  it('reads pages stored before campaign pages, with no photograph above the title', () => {
    for (const page of contentPages) {
      const document = Object.fromEntries(Object.entries(page).filter(([key]) => !['slug', 'href', 'section'].includes(key)))
      expect(pageDocumentSchema.parse(document)).not.toHaveProperty('hero')
    }
  })

  it('stores points and rows plainly unless they carry a condition or their own words', () => {
    expect(storedListItem({ text: 'Bust' })).toBe('Bust')
    expect(storedListItem({ text: 'Bust', shownWhen: ['both', 'women', 'men'] })).toBe('Bust')
    expect(storedListItem({ text: 'Bust', shownWhen: ['both', 'women'] })).toEqual({ text: 'Bust', shownWhen: ['both', 'women'] })
    expect(storedListItem({ text: 'Bust', oneSide: { women: '' } })).toBe('Bust')
    expect(storedTableRow({ cells: ['a', 'b'] })).toEqual(['a', 'b'])
    expect(storedTableRow({ cells: ['a', 'b'], shownWhen: ['both'] })).toEqual({ cells: ['a', 'b'], shownWhen: ['both'] })
  })

  it('adds, moves and removes a table’s columns with their cells', () => {
    const table: Extract<Block, { type: 'table' }> = { type: 'table', caption: 'Sizes', head: ['Size', 'Chest'], numeric: [false, true], rows: [['S', '36'], { cells: ['M', '38'], shownWhen: ['both'] }] }
    const wider = addColumn(table)
    expect(wider.head).toEqual(['Size', 'Chest', ''])
    expect(wider.numeric).toEqual([false, true, false])
    expect(wider.rows).toEqual([['S', '36', ''], { cells: ['M', '38', ''], shownWhen: ['both'] }])
    const moved = moveColumn(wider, 1, 1)
    expect(moved.head).toEqual(['Size', '', 'Chest'])
    expect(moved.rows[0]).toEqual(['S', '', '36'])
    expect(removeColumn(moved, 1)).toEqual({ ...table })
    expect(moveColumn(table, 0, -1)).toBe(table)
  })

  it('lists the products a page’s sections show, once each', () => {
    expect(productSlugsIn([{ type: 'product', slug: 'the-oxford-shirt' }, { type: 'p', text: 'x' }, { type: 'product', slug: 'the-oxford-shirt' }, { type: 'product', slug: '' }])).toEqual(['the-oxford-shirt'])
  })
})

describe('Read next', () => {
  it('is the story chosen, or the newest other story on the journal when the chosen one is not there', () => {
    const [newest, second, third] = journalStories
    expect(readNextFor({ slug: newest!.slug, readNext: third!.slug }, journalStories)?.slug).toBe(third!.slug)
    expect(readNextFor({ slug: newest!.slug, readNext: 'taken-off' }, journalStories)?.slug).toBe(second!.slug)
    expect(readNextFor({ slug: second!.slug, readNext: second!.slug }, journalStories)?.slug).toBe(newest!.slug)
    expect(readNextFor({ slug: newest!.slug, readNext: 'x' }, [newest!])).toBeNull()
  })
})
