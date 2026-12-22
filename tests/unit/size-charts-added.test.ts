import { describe, expect, it } from 'vitest'
import { sizeCharts } from '@/content/size-charts'
import type { Block } from '@/content/types'
import { newProductSchema, oneSizeProblem, sizeSystemOptions, sizesFor } from '@/lib/admin-products'
import { addedValue, bodyMeasureNotes, chartSizes, conversionLine, drawnPoints, hasSizeFinder, sizeGuideTable, sizeLabel, sizeRangeLine, type AddedChart, type BodyCharts } from '@/lib/size-chart'
import { asSizeSystem } from '@/lib/sizes'
import { blankChart, cellsToCharts, chartsToCells, valueOrText } from '@/lib/site/size-chart-editing'
import { addedChartTable, sizeChartsSchema, withChartsInUse, type SizeCharts } from '@/lib/site/size-charts'

/* The size charts the owner adds for other garments (Catalogue, Size guide). */

const kurtas: AddedChart = {
  key: 'chart:kurta001',
  name: 'Kurta sizes',
  drawing: 'shirt',
  note: 'Lay the kurta flat and measure straight across.',
  columns: [
    { label: 'Fits chest', unit: 'cm' },
    { label: 'Length', unit: 'in' },
    { label: 'UK size', unit: 'none' },
  ],
  sizes: [
    { size: 'S', values: [[93, 97], 40, 38] },
    { size: 'M', values: [[98, 102], 41.5, 40] },
  ],
}
const charts: BodyCharts = { ...sizeCharts, added: [kurtas] }
const stored = (added: unknown) => sizeChartsSchema.safeParse({ ...sizeCharts, added })
const problems = (added: unknown) => stored(added).error?.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`)

describe('a size chart the owner adds', () => {
  it('is a size system of its own, kept by its key, while unknown older values still read as shirts', () => {
    expect(asSizeSystem('chart:kurta001', 5)).toBe('chart:kurta001')
    expect(asSizeSystem('mens-chest', 5)).toBe('shirt')
    expect(sizeSystemOptions(charts).map((o) => o.label)).toEqual(['Shirt sizes', 'T-shirt sizes', 'One size', 'Kurta sizes'])
    const start = { hsn: '', gstKind: 'apparel', fabricId: '', care: [] }
    expect(newProductSchema.safeParse({ ...start, sizeSystem: 'chart:kurta001' }).data).toMatchObject({ sizeSystem: 'chart:kurta001' })
    expect(newProductSchema.safeParse({ ...start, sizeSystem: 'chart:' }).success).toBe(false)
    expect(oneSizeProblem('chart:kurta001', 6)).toBeNull()
  })

  it('gives a new product its sizes, and each size its line, its label and no Indian size', () => {
    expect(chartSizes('chart:kurta001', charts)).toEqual(['S', 'M'])
    expect(sizesFor('chart:kurta001', { 'chart:kurta001': ['S', 'M'] })).toEqual(['S', 'M'])
    expect(conversionLine('chart:kurta001', 'M', charts)).toBe('Size M: fits chest 38½ to 40 in, length 41½ in, UK size 40.')
    expect(conversionLine('chart:kurta001', 'XL', charts)).toBeNull()
    expect(sizeRangeLine('chart:kurta001', ['S', 'M'], charts)).toBeNull()
    expect(sizeLabel('chart:kurta001', 'M', charts)).toBe('Size M')
    expect(bodyMeasureNotes('chart:kurta001')).toEqual([])
  })

  it('draws the size guide from its columns, lettered on the drawing until the product has measurements of its own', () => {
    expect(drawnPoints(kurtas)).toEqual([undefined, 'B', undefined])
    expect(drawnPoints({ ...kurtas, drawing: null })).toEqual([undefined, undefined, undefined])
    const table = sizeGuideTable({ system: 'chart:kurta001', unit: 'cm', charts, garment: 'Kurta' })!
    expect(table).toMatchObject({ caption: 'All measurements in centimetres', measured: true, groups: null })
    expect(table.columns.map((c) => `${c.point ?? ''} ${c.label}`.trim())).toEqual(['Size', 'Fits chest', 'B Length', 'UK size'])
    expect(table.rows[1]!.cells).toEqual(['M', '98–102', '105.5', '40'])
    const own = sizeGuideTable({ system: 'chart:kurta001', sizes: ['S', 'XL'], unit: 'in', charts, garment: 'Kurta', measurements: [{ label: 'Length', point: 'B', bySize: { S: 100 } }] })!
    expect(own.groups).toEqual([
      { label: '', span: 1 },
      { label: 'Kurta sizes', span: 3 },
      { label: 'Kurta measurements, laid flat', span: 1 },
    ])
    expect(own.columns.map((c) => c.point)).toEqual([undefined, undefined, undefined, undefined, 'B'])
    expect(own.rows.map((r) => r.cells)).toEqual([
      ['S', '36½–38', '40', '38', '39½'],
      ['XL', '—', '—', '—', '—'],
    ])
    expect(addedValue(30, 'in', 'cm')).toBe('76')
  })

  it('offers the size finder only where each size is a step larger than the one before', () => {
    expect(hasSizeFinder('chart:kurta001', ['S', 'M', 'L', '2XL'])).toBe(true)
    expect(hasSizeFinder('chart:kurta001', ['30', '32', '34'])).toBe(true)
    expect(hasSizeFinder('chart:kurta001', ['M', 'M Tall', 'L'])).toBe(false)
    expect(hasSizeFinder('chart:kurta001', ['Free'])).toBe(false)
    expect(hasSizeFinder('shirt', ['M', 'M Tall'])).toBe(true)
  })
})

describe('the size charts document with charts added', () => {
  it('reads documents without any, and refuses what a chart cannot hold beside the field', () => {
    expect(sizeChartsSchema.parse(sizeCharts).added).toBeUndefined()
    expect(problems([kurtas])).toBeUndefined()
    expect(problems([{ ...kurtas, name: '' }])).toEqual(['added.0.name: Enter a name, for example Kurta sizes.'])
    expect(problems([{ ...kurtas, name: 'Shirt sizes' }])).toEqual(['added.0.name: There is already a chart named Shirt sizes. Choose another name.'])
    expect(problems([{ ...kurtas, columns: [] }])).toContain('added.0.columns: Add at least one measurement.')
    expect(problems([{ ...kurtas, columns: [...kurtas.columns.slice(0, 2), { label: 'length', unit: 'cm' }] }])).toEqual(['added.0.columns.2.label: length is already in this chart. Each measurement must be different.'])
    expect(problems([{ ...kurtas, sizes: [{ size: 'S', values: [[97, 93], '', 38] }] }])).toEqual(['added.0.sizes.0.values.1: Enter a number up to 300, or a range, for example 98-102.'])
    expect(problems([{ ...kurtas, sizes: [{ size: 'S', values: [[97, 93], 40, 38] }] }])).toEqual(['added.0.sizes.0.values.0: A range must start with the smaller number, for example 98-102.'])
    expect(problems([{ ...kurtas, sizes: [kurtas.sizes[0], kurtas.sizes[0]] }])).toEqual(['added.0.sizes.1.size: Size S is already in the chart. Each size must be different.'])
  })

  it('opens in the editor as typed and is stored again unchanged', () => {
    const document = sizeChartsSchema.parse({ ...sizeCharts, added: [kurtas] })
    expect(sizeChartsSchema.parse(cellsToCharts(chartsToCells(document)))).toEqual(document)
    expect(valueOrText('98-102')).toEqual([98, 102])
    expect(valueOrText('98 to 102')).toEqual([98, 102])
    expect(valueOrText('38½')).toBe(38.5)
    expect(valueOrText('about 40')).toBe('about 40')
    expect(valueOrText('')).toBe('')
    const blank = blankChart('abcd1234', ['S', 'M'])
    expect(blank).toMatchObject({ key: 'chart:abcd1234', columns: [{ label: 'Chest' }, { label: 'Length' }], sizes: [{ size: 'S', values: ['', ''] }, { size: 'M' }] })
  })
})

describe('the size guide page', () => {
  const page: Block[] = [
    { type: 'h2', text: 'Shirt sizes', id: 'shirts' },
    { type: 'sizeChart', chart: 'shirts', unit: 'cm' },
    { type: 'p', text: 'Regular fit.' },
    { type: 'h2', text: 'How to measure', id: 'measure' },
  ]
  const written: Block[] = [...page, { type: 'sizeChart', chart: 'tShirts', category: 't-shirts' }]
  const live = { ...sizeCharts, added: [kurtas] } as SizeCharts
  const heads = (blocks: Block[]) => blocks.flatMap((b) => (b.type === 'h2' ? [b.text] : []))

  it('shows an added chart after the page’s own while a product on the shop uses it', () => {
    expect(withChartsInUse(page, written, live, ['shirt'])).toBe(page)
    const shown = withChartsInUse(page, written, live, ['shirt', 'chart:kurta001'])
    expect(heads(shown)).toEqual(['Shirt sizes', 'Kurta sizes', 'How to measure'])
    expect(shown.filter((b) => b.type === 'table').map((b) => b.caption)).toEqual(['Kurta sizes, measurements in centimetres', 'Kurta sizes, measurements in inches'])
    expect(addedChartTable(kurtas, 'in').rows[1]).toEqual(['M', '38.5–40', '41.5', '40'])
  })

  it('shows the T-shirt chart when something else on the shop is sized by it while T-shirts are hidden', () => {
    expect(heads(withChartsInUse(page, written, live, ['shirt', 't-shirt']))).toEqual(['Shirt sizes', 'T-shirt sizes', 'How to measure'])
    // A chart the owner took off the page stays off.
    expect(withChartsInUse(page, page, live, ['shirt', 't-shirt'])).toBe(page)
  })
})
