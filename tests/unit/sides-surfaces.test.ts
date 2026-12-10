import { describe, expect, it, vi } from 'vitest'
import { sizeCharts } from '@/content/size-charts'
import { journalGrid } from '@/lib/journal-grid'
import { isBuilt, newThisWeekForm, railFormKeys, railPlan, searchCategoryForm, type RailKind } from '@/lib/rails'
import { fabricIndexForm, fabricIndexSizes, otherFabricsForm } from '@/lib/site/catalogue'
import { sizeChartTable, type SizeCharts } from '@/lib/site/size-charts'
import { searchDescription, searchLede } from '@/lib/sides'

vi.mock('@/app/actions/bag', () => ({ addToBagAction: vi.fn(), getCartAction: vi.fn() }))
vi.mock('@/app/actions/editorial', () => ({ lookStockAction: vi.fn() }))

const { journalLabel, storyKicker } = await import('@/ui/StoryCard')

/*
 * The visible layer of a one-side shop (spec/SIDES.md §4 to §14): the short-row rule every product
 * rail follows (§7.1), the journal's tiles by count (§11.1), the fabric grids by count (§9), search's
 * lists by count (§4.6, §8), the search page's words (§8), the size guide's captions (§12.4) and the
 * journal's kickers (§11.1). With both sides open every one of them is the shop as it was built.
 */

const charts = structuredClone(sizeCharts) as unknown as SizeCharts

describe('the short-row rule (railPlan, §7.1)', () => {
  it('leaves every rail as built while both sides are open, whatever it holds', () => {
    for (const kind of ['look', 'alsoLike', 'story'] as RailKind[]) {
      for (const count of [1, 2, 3, 4, 5]) {
        const plan = railPlan(kind, count, { designed: false })
        expect(isBuilt(plan), `${kind} ${count}`).toBe(true)
        expect(railFormKeys(plan)).toEqual([])
      }
    }
  })

  it('leaves full rows as built in a one-side shop', () => {
    expect(isBuilt(railPlan('alsoLike', 4))).toBe(true)
    expect(isBuilt(railPlan('story', 6))).toBe(true)
    // Complete the look of three is built from 768 px; on phones its odd third card goes across both columns.
    const look = railPlan('look', 3)
    expect([look.phone, look.tablet, look.desktop]).toEqual(['firstWide', 'built', 'built'])
  })

  it('puts the first of an odd count across both phone columns in a 3 : 2 frame, then pairs', () => {
    for (const [kind, count] of [
      ['look', 3],
      ['alsoLike', 1],
      ['alsoLike', 3],
      ['story', 3],
      ['story', 5],
    ] as const) {
      const plan = railPlan(kind, count)
      expect(plan.phone, `${kind} ${count}`).toBe('firstWide')
      expect(plan.firstWideOnPhone).toBe(true)
      // The first card is fetched for the full width it fills (92vw), the others for their column.
      expect(plan.firstSizes.endsWith(', 92vw')).toBe(true)
      expect(plan.sizes.endsWith(', 46vw')).toBe(true)
    }
    for (const count of [2, 4]) expect(railPlan('alsoLike', count).phone).toBe('built')
  })

  it('gives Complete the look of two the columns its cards leave: one of three on tablets, two of four on desktops', () => {
    const plan = railPlan('look', 2)
    expect([plan.phone, plan.tablet, plan.desktop]).toEqual(['built', 'spread', 'spread'])
    expect(plan.head).toEqual({ tablet: 1, desktop: 2 })
    expect(plan.cards).toEqual({ tablet: 2, desktop: 2 })
    expect(railFormKeys(plan)).toEqual(['tabletSpread', 'desktopSpread'])
  })

  it('lays You may also like out by count: three, two, and one with or without a second photograph', () => {
    const three = railPlan('alsoLike', 3)
    expect([three.phone, three.tablet, three.desktop]).toEqual(['firstWide', 'firstWide', 'spread'])
    expect(three.head.desktop).toBe(1)
    expect(three.cards.desktop).toBe(3)

    const two = railPlan('alsoLike', 2)
    expect([two.phone, two.tablet, two.desktop]).toEqual(['built', 'built', 'spread'])
    expect(two.head.desktop).toBe(2)

    // The Ink Coat on the gloves' page: New in's single form from 1080 px (heading, second photograph, card).
    const single = railPlan('alsoLike', 1, { secondPhoto: true })
    expect([single.phone, single.tablet, single.desktop]).toEqual(['firstWide', 'halves', 'single'])
    expect(single.head).toEqual({ tablet: 1, desktop: 1 })
    expect(single.featureSizes).toBe('(min-width: 1440px) 644px, (min-width: 1080px) 45vw, (min-width: 768px) 46vw, 92vw')

    // The Merino Crew: no second photograph, so two halves, the card across columns 3 and 4.
    const halves = railPlan('alsoLike', 1, { secondPhoto: false })
    expect([halves.tablet, halves.desktop]).toEqual(['halves', 'halves'])
    expect(halves.head.desktop).toBe(2)
    expect(halves.cards.desktop).toBe(2)
    expect(halves.featureSizes).toBeNull()
    // A half from 1080 px is fetched as a half (SIDES.md §7.1), never at a quarter's width.
    expect(halves.firstSizes).toBe('(min-width: 1440px) 644px, (min-width: 1080px) 45vw, (min-width: 768px) 46vw, 92vw')
  })

  it('lays Shop the story out by count (§11.3): beside the words with one or two, as built from three', () => {
    const one = railPlan('story', 1)
    expect([one.phone, one.tablet, one.desktop]).toEqual(['beside', 'spread', 'spread'])
    expect(one.head).toEqual({ tablet: 2, desktop: 2 })
    const two = railPlan('story', 2)
    expect([two.phone, two.tablet, two.desktop]).toEqual(['stacked', 'spread', 'spread'])
    expect(two.head).toEqual({ tablet: 1, desktop: 1 })
    expect(two.cards).toEqual({ tablet: 2, desktop: 2 })
    const three = railPlan('story', 3)
    expect([three.tablet, three.desktop]).toEqual(['built', 'built'])
    const four = railPlan('story', 4)
    expect(four.phone).toBe('built')
    // Four cards and Read next share five columns from 1080 px.
    expect(four.sizes.startsWith('(min-width: 1440px) 244px')).toBe(true)
  })

  it('never leaves Shop the story short on tablets: three columns while they fill their rows, otherwise two', () => {
    // Three and six fill rows of three, as built.
    for (const count of [3, 6]) expect(railPlan('story', count).tablet, `${count}`).toBe('built')
    // Four (the packing story with Women only): two rows of two, each card fetched for half the row.
    const four = railPlan('story', 4)
    expect([four.phone, four.tablet, four.desktop]).toEqual(['built', 'pairs', 'built'])
    expect(four.cards.tablet).toBe(2)
    expect(four.sizes).toContain('(min-width: 768px) 46vw')
    expect(railFormKeys(four)).toEqual(['tabletPairs'])
    // Five: the first across both columns in a 3 : 2 frame, then pairs, as on phones.
    const five = railPlan('story', 5)
    expect([five.phone, five.tablet, five.desktop]).toEqual(['firstWide', 'firstWide', 'built'])
    expect(five.firstSizes).toContain('(min-width: 768px) 92vw')
    expect(five.sizes).toContain('(min-width: 768px) 46vw')
    // With both sides open every count stays as built.
    expect(isBuilt(railPlan('story', 4, { designed: false }))).toBe(true)
  })

  it('never leaves an empty column: from 1080 px the heading and the cards always fill the four columns', () => {
    for (const kind of ['look', 'alsoLike'] as RailKind[]) {
      for (const count of kind === 'look' ? [2, 3] : [1, 2, 3, 4]) {
        for (const secondPhoto of [true, false]) {
          const plan = railPlan(kind, count, { secondPhoto })
          const feature = plan.desktop === 'single' ? 2 : 0
          expect(plan.head.desktop + plan.cards.desktop + feature, `${kind} ${count} ${secondPhoto}`).toBe(4)
        }
      }
    }
  })
})

describe('the journal index by count (journalGrid, §11.1)', () => {
  it('keeps four tiles as built: four columns from 1080 px, 4 : 5', () => {
    const four = journalGrid(4)
    expect(four.classes).toEqual([])
    expect([four.desktopColumns, four.tabletColumns, four.desktopAspect]).toEqual([4, 2, 4 / 5])
    expect(four.sizesFor(0)).toBe('(min-width: 1440px) 310px, (min-width: 1080px) 22vw, 44vw')
  })

  it('takes min(n, 4) columns from 1080 px, and the tiles never outgrow the lead (3 : 2 for two, square for three)', () => {
    expect([1, 2, 3, 4, 5, 6].map((n) => journalGrid(n).desktopColumns)).toEqual([1, 2, 3, 4, 4, 4])
    expect(journalGrid(1).desktopAspect).toBe(3 / 2)
    expect(journalGrid(2).desktopAspect).toBe(3 / 2)
    expect(journalGrid(3).desktopAspect).toBe(1)
    expect(journalGrid(5).desktopAspect).toBe(4 / 5)
  })

  it('uses three columns on tablets for three tiles, else two, with an odd last tile across', () => {
    expect([1, 2, 3, 4, 5, 6].map((n) => journalGrid(n).tabletColumns)).toEqual([1, 2, 3, 2, 2, 2])
    expect(journalGrid(5).classes).toEqual(['gridOddLast'])
    expect(journalGrid(6).classes).toEqual([])
    expect(journalGrid(3).classes).toEqual(['gridThree'])
  })

  it('fetches each tile for the columns it fills', () => {
    expect(journalGrid(3).sizesFor(0)).toBe('(min-width: 1440px) 421px, (min-width: 1080px) 30vw, (min-width: 768px) 30vw, 44vw')
    // The third of three goes across both columns on phones.
    expect(journalGrid(3).sizesFor(2)).toBe('(min-width: 1440px) 421px, (min-width: 1080px) 30vw, (min-width: 768px) 30vw, 92vw')
    expect(journalGrid(2).sizesFor(1)).toBe('(min-width: 1440px) 644px, (min-width: 1080px) 45vw, 44vw')
    expect(journalGrid(5).sizesFor(4).endsWith('92vw')).toBe(true)
  })

  it('gives each width of a tile its frame’s shape, one per entry of its sizes', () => {
    for (const n of [1, 2, 3, 4, 5, 6]) {
      const grid = journalGrid(n)
      for (let position = 0; position < n; position++) {
        const frames = grid.framesFor(position)
        // One shape per entry, or one shape for them all.
        expect([1, grid.sizesFor(position).split(',').length]).toContain(frames.length)
      }
    }
    // Three: square from 1080 px, portrait on tablets; the third 3 : 2 across a phone, the others portrait.
    expect(journalGrid(3).framesFor(0)).toEqual([1, 1, 4 / 5, 4 / 5])
    expect(journalGrid(3).framesFor(2)).toEqual([1, 1, 4 / 5, 3 / 2])
    expect(journalGrid(2).framesFor(0)).toEqual([3 / 2, 3 / 2, 4 / 5])
    expect(journalGrid(1).framesFor(0)).toEqual([3 / 2])
    expect(journalGrid(4).framesFor(3)).toEqual([4 / 5])
    expect(journalGrid(5).framesFor(4)).toEqual([4 / 5, 4 / 5, 3 / 2, 3 / 2])
    expect(journalGrid(5).framesFor(0)).toEqual([4 / 5])
  })
})

describe('the fabric grids by count (§9, decision 30)', () => {
  it('lays /fabrics out from 1080 px: auto-fill for six or more, that many columns for three to five, beside for one or two', () => {
    // Five, the shop's shirt cloths: one row from 768 px (16vw at 834 px, 245 px at 1440 px).
    expect(fabricIndexForm(5)).toEqual({ kind: 'columns', columns: 5 })
    expect(fabricIndexSizes(fabricIndexForm(5))).toBe('(min-width: 1440px) 245px, (min-width: 1080px) 17vw, (min-width: 768px) 16vw, 46vw')
    expect(fabricIndexForm(6)).toEqual({ kind: 'auto' })
    expect(fabricIndexForm(4)).toEqual({ kind: 'columns', columns: 4 })
    expect(fabricIndexForm(3)).toEqual({ kind: 'columns', columns: 3 })
    expect(fabricIndexForm(2)).toEqual({ kind: 'beside' })
    expect(fabricIndexForm(1)).toEqual({ kind: 'beside' })
    // Three columns at 1440 px are 421 px wide (§9).
    expect(fabricIndexSizes(fabricIndexForm(3)).startsWith('(min-width: 1440px) 421px')).toBe(true)
  })

  it('gives "Other fabrics" the short form for one to three, and four columns for four only in a one-side shop', () => {
    expect(otherFabricsForm(2, { designed: true })).toEqual({ kind: 'short', count: 2 })
    expect(otherFabricsForm(3, { designed: true })).toEqual({ kind: 'short', count: 3 })
    expect(otherFabricsForm(4, { designed: true })).toEqual({ kind: 'four' })
    // Both sides open: the starting content's four other fabrics keep the row they always had.
    expect(otherFabricsForm(4)).toEqual({ kind: 'auto' })
    expect(otherFabricsForm(5, { designed: true })).toEqual({ kind: 'auto' })
  })
})

describe('search with one side open (§4.6, §8)', () => {
  it('flows four categories or more into two columns, and keeps three or fewer in one ruled column', () => {
    expect([1, 2, 3, 4, 5, 6].map(searchCategoryForm)).toEqual(['ruled', 'ruled', 'ruled', 'flow', 'flow', 'flow'])
  })

  it('shows "New this week" as compact rows below three pieces, and as cards from three', () => {
    expect([0, 1, 2, 3, 4].map(newThisWeekForm)).toEqual(['rows', 'rows', 'rows', 'cards', 'cards'])
  })

  // The shop sells men's shirts only (MONOCUFF.md §3): one lede and one description, naming no pair of sides.
  it('names no pair of sides in the lede, and men’s shirts in the description', () => {
    expect(searchLede()).toBe('Search by name, fabric or colour.')
    expect(searchDescription('monocuff')).toBe('Search monocuff for men’s shirts in Oxford cotton, linen, poplin and denim.')
    expect(`${searchLede()} ${searchDescription('monocuff')}`).not.toMatch(/women|across/i)
  })
})

describe('the size guide’s captions (§12.4)', () => {
  it('name no side: the shirt chart reads the same while the shop sells men only', () => {
    expect(sizeChartTable(charts, 'shirts', 'cm').caption).toBe('Shirt sizes, measurements in centimetres')
    expect(sizeChartTable(charts, 'shirts', 'in').caption).toBe('Shirt sizes, measurements in inches')
    expect(sizeChartTable(charts, 'shirts', 'in').caption).not.toMatch(/women|men’s/i)
  })
})

describe('the journal’s kickers (§11.1)', () => {
  const reading = { category: 'Making' as const, side: 'men' as const }
  const packing = { category: 'Travel' as const, side: 'women' as const }
  const care = { category: 'Care' as const, side: 'both' as const }

  it('names a side’s journal while both are open, and the category always with one', () => {
    expect(journalLabel(reading)).toBe('Men’s journal')
    expect(journalLabel(packing)).toBe('Women’s journal')
    expect(journalLabel(care)).toBe('Care')
    expect(journalLabel(reading, 'men')).toBe('Making')
    expect(journalLabel(packing, 'women')).toBe('Travel')
    expect(storyKicker(reading, 'women')).toBe('Men’s journal')
    expect(storyKicker(reading, 'men', 'men')).toBe('Making')
    expect(storyKicker(care, 'women', 'women')).toBe('Care')
  })
})
