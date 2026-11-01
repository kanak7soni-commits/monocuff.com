import { describe, expect, it } from 'vitest'
import { readNextFor } from '@/app/(shop)/journal/read-next'
import { contentPages, journalStories } from '@/content'
import { blocksFor, pageFor, storyFor } from '@/content/text'
import type { Block } from '@/content/types'
import { addColumn, anchorFor, BLOCK_KINDS, blockExcerpt, blockName, moveColumn, newBlock, productSlugsIn, removeColumn, storedListItem, storedTableRow } from '@/lib/site/block-editing'
import { blockSchema } from '@/lib/site/content'
import { PAIRED_NOTE, sideNotes, wordingNotes } from '@/lib/site/side-checks'
import { normaliseShownWhen, oneSide, scopeOf, shownIn, shownWhenLine } from '@/lib/sides'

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
    expect(shownWhenLine(['both', 'women'])).toBe('Shown while the shop sells women')
    expect(shownWhenLine(['both', 'men'])).toBe('Shown while the shop sells men')
    expect(shownWhenLine(['both'])).toBe('Shown only while the shop sells women and men')
    expect(shownWhenLine(['women'])).toBe('Shown only while the shop sells women only')
    expect(shownWhenLine(['men'])).toBe('Shown only while the shop sells men only')
    expect(shownWhenLine(['women', 'men'])).toBe('Shown while the shop sells one side')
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
    expect(headings('women')).toEqual(['Clothing sizes', 'Gloves', 'How to measure', 'Still unsure?'])
    expect(headings('men')).toEqual(['Coats and tailoring', 'Knitwear', 'Gloves', 'How to measure', 'Still unsure?'])
  })

  it('turns a gallery left with one photograph into a photograph beside the words', () => {
    const gallery: Block = {
      type: 'gallery',
      images: [
        { src: '/images/fabrics/loden.jpg', alt: 'Loden, folded on a table in soft light', shownWhen: ['both', 'men'] },
        { src: '/images/fabrics/wool-flannel.jpg', alt: 'Grey wool flannel, close up on a table' },
      ],
    }
    expect(blocksFor([gallery], 'women')).toEqual([{ type: 'image', layout: 'aside', src: '/images/fabrics/wool-flannel.jpg', alt: 'Grey wool flannel, close up on a table' }])
    expect(blocksFor([gallery], 'both')).toHaveLength(1)
    expect(blocksFor([gallery], 'both')[0]!.type).toBe('gallery')
  })
})

describe('the live checks of side conditions', () => {
  it('flags two photographs in a row of which both or neither show in a state', () => {
    const photo = (shownWhen: Block['shownWhen']): Block => ({ type: 'image', src: '/images/fabrics/loden.jpg', alt: 'Loden, folded on a table in soft light', shownWhen })
    expect(sideNotes([photo(['both', 'men']), photo(['women'])])).toEqual([])
    expect(sideNotes([photo(['both', 'men']), photo(['both', 'women'])])).toEqual([{ path: 'blocks.1', message: 'In one of the three states, both photographs or neither show.' }])
  })

  it('flags a heading with nothing under it in a state it shows in', () => {
    const blocks: Block[] = [
      { type: 'h2', text: 'Coats', id: 'coats' },
      { type: 'p', text: 'Loden coats.', shownWhen: ['both', 'men'] },
      { type: 'h2', text: 'Gloves', id: 'gloves' },
      { type: 'p', text: 'Leather gloves.' },
    ]
    expect(sideNotes(blocks)).toEqual([{ path: 'blocks.0', message: 'Nothing under this heading shows while the shop sells women only. Set the heading to show only when its words do.' }])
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
    expect(BLOCK_KINDS.map((k) => k.label)).toEqual(['Paragraph', 'Heading', 'Smaller heading', 'List', 'Table', 'Note', 'Terms and descriptions', 'Questions and answers', 'Photograph', 'Photographs side by side', 'Quote', 'Product', 'Size chart'])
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
    expect(anchorFor('Gloves', ['gloves'])).toBe('gloves-2')
    expect(anchorFor('Gloves', ['gloves', 'gloves-2'])).toBe('gloves-3')
    expect(anchorFor('')).toBe('section')
    expect(anchorFor('a'.repeat(90))).toHaveLength(56)
  })

  it('sums a section up in a line', () => {
    expect(blockName({ type: 'h2', text: 'Refunds', id: 'refunds' }, 0)).toBe('Heading: Refunds')
    expect(blockName({ type: 'p', text: '' }, 3)).toBe('Paragraph 4')
    expect(blockExcerpt({ type: 'p', text: 'See [Delivery](/help/delivery) for times.' })).toBe('See Delivery for times.')
    expect(blockExcerpt({ type: 'list', items: ['One', { text: 'Two' }] })).toBe('2 points: One')
    expect(blockExcerpt({ type: 'product', slug: 'the-ink-coat' }, () => 'The Ink Coat')).toBe('The Ink Coat')
    expect(blockExcerpt({ type: 'sizeChart', chart: 'menCoats' })).toBe('Men’s coats and tailoring')
    // The two women's charts of the size guide are told apart by their unit.
    expect(blockExcerpt({ type: 'sizeChart', chart: 'women', unit: 'cm' })).toBe('Women’s sizes, centimetres')
    expect(blockExcerpt({ type: 'sizeChart', chart: 'women', unit: 'in' })).toBe('Women’s sizes, inches')
    // Facts are filled in before the links are taken out, so a fact that is a link reads as its words.
    const fill = (text: string) => text.replace('{{phoneLink}}', '[+91 22 6900 0418](tel:+912269000418)')
    expect(blockExcerpt({ type: 'p', text: 'Call {{phoneLink}}, Monday to Saturday.' }, undefined, fill)).toBe('Call +91 22 6900 0418, Monday to Saturday.')
    expect(blockName({ type: 'p', text: 'Call {{phoneLink}}.' }, 0, undefined, fill)).toBe('Paragraph: Call +91 22 6900 0418.')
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
    expect(productSlugsIn([{ type: 'product', slug: 'the-ink-coat' }, { type: 'p', text: 'x' }, { type: 'product', slug: 'the-ink-coat' }, { type: 'product', slug: '' }])).toEqual(['the-ink-coat'])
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
