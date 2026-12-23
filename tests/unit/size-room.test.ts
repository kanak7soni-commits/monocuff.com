/**
 * The room a shirt gives over the chest it fits (STITCHFORD.md §4.4), and the chest each size fits as
 * the size guide reads it in inches. The help page's size guide, the fit guide and every product's
 * note in the size guide drawer state the room as one span ("5 to 9 cm bigger"): it must hold in
 * every size of the starting chart, against each shirt's own chest. Each size's chest range, in
 * inches to the nearest half as a tape reads (the help page's table, the drawer and the line under
 * the size buttons), must read apart from the next size's, and hold the chest the size is named for.
 */

import { describe, expect, it } from 'vitest'
import { helpPages } from '@/content/help'
import { journalStories } from '@/content/journal'
import { sizeCharts, toHalfInch } from '@/content/size-charts'
import { cmToHalfInch, conversionLine } from '@/lib/size-chart'
import { PRODUCTS } from '@/server/data/catalogue'

const rows = sizeCharts.shirts
const CHARTS = { shirt: sizeCharts.shirts, 't-shirt': sizeCharts.tShirts }

/** "5 to 9 cm bigger" → [5, 9], each span a text states, in order. */
function spans(text: string): [number, number][] {
  return [...text.matchAll(/(\d+) to (\d+) cm bigger/g)].map((m) => [Number(m[1]), Number(m[2])])
}

/** The room in each size of a chart for a garment whose chest all round is `chest(size)`. */
function roomIn(chart: typeof rows, chest: (size: string) => number): [number, number][] {
  return chart.map((r) => [chest(r.size) - r.fitsChestCm[1], chest(r.size) - r.fitsChestCm[0]])
}

function blockTexts(blocks: readonly { type: string; text?: string }[]): string {
  return blocks.map((b) => b.text ?? '').join('\n')
}

describe('the room a shirt gives', () => {
  it.each(Object.entries(CHARTS))('is the same in every size of the starting %s chart', (_, chart) => {
    const room = roomIn(chart, (size) => chart.find((r) => r.size === size)!.chestCm)
    expect(new Set(room.map(([a, b]) => `${a}-${b}`)).size).toBe(1)
    expect(room[0]).toEqual([5, 9])
  })

  it('is what every product’s note in the size guide drawer says, in every size, against the shirt’s own chest', () => {
    for (const product of PRODUCTS) {
      const note = spans(product.details.guideNote ?? '')
      expect(note, product.slug).toHaveLength(1)
      const flat = product.details.measurements?.find((m) => m.point === 'A')
      expect(flat, product.slug).toBeDefined()
      // The chest laid flat is half the chest all round.
      const chart = CHARTS[product.sizeSystem as keyof typeof CHARTS]
      for (const room of roomIn(chart, (size) => flat!.bySize[size]! * 2)) expect(room, product.slug).toEqual(note[0])
    }
  })

  it('is what the help page’s size guide and the fit guide say, for the regular and the Cuban shirts', () => {
    const regular = PRODUCTS.find((p) => p.slug === 'the-oxford-shirt')!.details.guideNote!
    const cuban = PRODUCTS.find((p) => p.slug === 'the-cuban-collar-shirt')!.details.guideNote!
    const expected = [...spans(regular), ...spans(cuban)]
    expect(expected).toEqual([
      [5, 9],
      [9, 13],
    ])
    const sizeGuide = helpPages.find((p) => p.slug === 'size-guide')!
    const parts = (tShirts: boolean) => blockTexts(sizeGuide.blocks.filter((b) => (b.category === 't-shirts') === tShirts))
    expect(spans(parts(false))).toEqual(expected)
    // The T-shirts part gives the two T-shirt fits, as the products' notes do.
    const noteOf = (slug: string) => spans(PRODUCTS.find((p) => p.slug === slug)!.details.guideNote!)
    expect(spans(parts(true))).toEqual([...noteOf('the-crew-neck-t-shirt'), ...noteOf('the-heavyweight-t-shirt')])
    const fitGuide = journalStories.find((s) => s.slug === 'how-a-shirt-should-fit')!
    expect(spans(blockTexts(fitGuide.blocks))).toEqual(expected)
  })
})

describe('the chest each size fits, in inches', () => {
  it('reads apart from the next size’s, as a tape reads it', () => {
    for (const [i, row] of rows.entries()) {
      const next = rows[i + 1]
      if (!next) break
      expect(toHalfInch(row.fitsChestCm[1]), `${row.size} and ${next.size}`).toBeLessThan(toHalfInch(next.fitsChestCm[0]))
      expect(cmToHalfInch(row.fitsChestCm[1])).toBeLessThan(cmToHalfInch(next.fitsChestCm[0]))
    }
    expect(conversionLine('shirt', 'S')).toBe('S (38) fits a chest of 36½ to 38 in (93 to 97 cm).')
    expect(conversionLine('shirt', 'M')).toBe('M (40) fits a chest of 38½ to 40 in (98 to 102 cm).')
  })

  it('holds the chest each size is named for', () => {
    for (const row of rows) {
      expect(row.chestIn, row.size).toBeGreaterThanOrEqual(toHalfInch(row.fitsChestCm[0]))
      expect(row.chestIn, row.size).toBeLessThanOrEqual(toHalfInch(row.fitsChestCm[1]))
      // In centimetres too: a 38 inch chest (96.5 cm) is an S.
      const cm = row.chestIn * 2.54
      expect(cm, row.size).toBeGreaterThanOrEqual(row.fitsChestCm[0])
      expect(cm, row.size).toBeLessThanOrEqual(row.fitsChestCm[1])
    }
  })
})
