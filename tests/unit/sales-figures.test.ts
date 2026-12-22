import { describe, expect, it } from 'vitest'
import { salesByDateCsv, salesByProductCsv } from '@/lib/office-downloads'
import {
  NO_SALES,
  addUp,
  byDate,
  dateLabel,
  excludedLine,
  lastDays,
  listedBy,
  nearestRupee,
  periodLabel,
  periodWindow,
  productSales,
  salesPeriod,
  usualPeriods,
  type CatalogueSize,
  type SoldLine,
  type Tally,
} from '@/lib/sales-figures'

/* Shop, Sales figures, and the figures on Overview (src/lib/sales-figures.ts): the dates, the sums, and what each product sold. */

const tally = (key: string, sums: Partial<Tally> = {}): Tally => ({ key, ...NO_SALES, ...sums })
// 00:30 on Friday 30 October in India is 19:00 on Thursday 29 October in UTC.
const JUST_AFTER_MIDNIGHT = new Date('2026-10-29T19:00:00Z')

describe('the dates of the figures', () => {
  it('end with today in India, even when it is still yesterday in UTC', () => {
    expect(lastDays(7, JUST_AFTER_MIDNIGHT)).toEqual({ from: '2026-10-24', to: '2026-10-30' })
    // 23:59 in India is still that day, a minute before the next begins.
    expect(lastDays(1, new Date('2026-10-30T18:29:00Z'))).toEqual({ from: '2026-10-30', to: '2026-10-30' })
    expect(lastDays(1, new Date('2026-10-30T18:30:00Z'))).toEqual({ from: '2026-10-31', to: '2026-10-31' })
  })

  it('run from midnight to midnight in India', () => {
    const { start, end } = periodWindow({ from: '2026-10-24', to: '2026-10-30' })
    expect(start.toISOString()).toBe('2026-10-23T18:30:00.000Z')
    expect(end.toISOString()).toBe('2026-10-30T18:30:00.000Z')
  })

  it('offer the usual periods, the financial year from April to March', () => {
    expect(usualPeriods(JUST_AFTER_MIDNIGHT)).toEqual([
      { label: 'Today', from: '2026-10-30', to: '2026-10-30' },
      { label: 'Last 7 days', from: '2026-10-24', to: '2026-10-30' },
      { label: 'This month', from: '2026-10-01', to: '2026-10-30' },
      { label: 'Last month', from: '2026-09-01', to: '2026-09-30' },
      { label: 'This financial year', from: '2026-04-01', to: '2026-10-30' },
      { label: 'Last financial year', from: '2025-04-01', to: '2026-03-31' },
    ])
    // In January the financial year began the April before, and last month is in the year before.
    const january = usualPeriods(new Date('2027-01-05T06:00:00Z'))
    expect(january.slice(3)).toEqual([
      { label: 'Last month', from: '2026-12-01', to: '2026-12-31' },
      { label: 'This financial year', from: '2026-04-01', to: '2027-01-05' },
      { label: 'Last financial year', from: '2025-04-01', to: '2026-03-31' },
    ])
    expect(usualPeriods(new Date('2028-03-02T06:00:00Z'))[3]).toEqual({ label: 'Last month', from: '2028-02-01', to: '2028-02-29' })
  })

  it('are this month unless others are asked for, and never past today or the wrong way round', () => {
    const ask = (from?: string, to?: string) => salesPeriod({ from, to }, JUST_AFTER_MIDNIGHT)
    expect(ask()).toEqual({ from: '2026-10-01', to: '2026-10-30' })
    expect(ask('2026-09-12')).toEqual({ from: '2026-09-12', to: '2026-10-30' })
    expect(ask(undefined, '2026-08-20')).toEqual({ from: '2026-08-01', to: '2026-08-20' })
    expect(ask('2026-10-10', '2026-10-05')).toEqual({ from: '2026-10-05', to: '2026-10-10' })
    expect(ask('2026-10-20', '2027-03-31')).toEqual({ from: '2026-10-20', to: '2026-10-30' })
    expect(ask('2030-01-01', '2030-12-31')).toEqual({ from: '2026-10-30', to: '2026-10-30' })
    expect(ask('0026-10-01', '2026-10-05')).toEqual({ from: '2000-01-01', to: '2026-10-05' })
  })

  it('are listed by day up to 31 days, and by month after that', () => {
    expect(listedBy({ from: '2026-10-01', to: '2026-10-31' })).toBe('day')
    expect(listedBy({ from: '2026-10-01', to: '2026-11-01' })).toBe('month')
    expect(listedBy({ from: '2026-10-30', to: '2026-10-30' })).toBe('day')
  })

  it('are written with their year', () => {
    expect(periodLabel({ from: '2026-10-30', to: '2026-10-30' })).toBe('30 October 2026')
    expect(periodLabel({ from: '2026-10-01', to: '2026-10-30' })).toBe('1 to 30 October 2026')
    expect(periodLabel({ from: '2026-04-01', to: '2026-10-30' })).toBe('1 April to 30 October 2026')
    expect(periodLabel({ from: '2025-04-01', to: '2026-03-31' })).toBe('1 April 2025 to 31 March 2026')
  })
})

describe('the figures of each day and month', () => {
  it('add up: net of GST, the average order to the paisa, what is left after refunds, what is excluded apart', () => {
    const figures = addUp([
      tally('2026-10-29', { orders: 2, items: 3, sales: 1_37_000_00, tax: 20_898_31, fees: 99_00, cancelled: 1 }),
      tally('2026-10-30', { orders: 1, items: 1, sales: 14_500_00, tax: 1_553_57, refunds: 1_099_00, test: 2 }),
    ])
    expect(figures).toEqual({
      orders: 3,
      items: 4,
      sales: 1_51_500_00,
      tax: 22_451_88,
      net: 1_51_500_00 - 22_451_88,
      fees: 99_00,
      average: 50_500_00,
      refunds: 1_099_00,
      kept: 1_51_500_00 - 1_099_00,
      cancelled: 1,
      test: 2,
    })
    expect(addUp([]).average).toBeNull()
    expect(addUp([tally('2026-10-30', { orders: 3, sales: 100_00 })]).average).toBe(3333)
  })

  it('say what was placed and is not counted', () => {
    expect(excludedLine({ cancelled: 0, test: 0 })).toBeNull()
    expect(excludedLine({ cancelled: 1, test: 0 })).toBe('Excludes 1 cancelled order.')
    expect(excludedLine({ cancelled: 0, test: 1 })).toBe('Excludes 1 order paid in test mode.')
    expect(excludedLine({ cancelled: 2, test: 14 })).toBe('Excludes 2 cancelled orders and 14 orders paid in test mode.')
  })

  it('are rounded to the rupee for display', () => {
    expect(nearestRupee(2_56_610_20)).toBe(2_56_610_00)
    expect(nearestRupee(2_56_610_50)).toBe(2_56_611_00)
  })

  it('have a row for every day, those without orders at zero, in the order of the calendar', () => {
    const rows = byDate({ from: '2026-10-28', to: '2026-10-30' }, [tally('2026-10-30', { orders: 2, sales: 500_00 }), tally('2026-10-01', { orders: 9 })], null)
    expect(rows.map((row) => [row.key, row.from, row.to, row.orders, row.sales])).toEqual([
      ['2026-10-28', '2026-10-28', '2026-10-28', 0, 0],
      ['2026-10-29', '2026-10-29', '2026-10-29', 0, 0],
      ['2026-10-30', '2026-10-30', '2026-10-30', 2, 500_00],
    ])
    expect(dateLabel(rows[2]!)).toBe('Friday 30 October')
  })

  it('have a row for every month, the first and the last for the days the period covers', () => {
    const period = { from: '2026-10-15', to: '2027-01-10' }
    const rows = byDate(period, [tally('2026-12', { orders: 4 })], new Date('2026-06-01T06:00:00Z'))
    expect(rows.map((row) => [dateLabel(row), row.orders])).toEqual([
      ['15 to 31 October 2026', 0],
      ['November 2026', 0],
      ['December 2026', 4],
      ['1 to 10 January 2027', 0],
    ])
    expect(rows[0]).toMatchObject({ from: '2026-10-15', to: '2026-10-31' })
    expect(rows[3]).toMatchObject({ from: '2027-01-01', to: '2027-01-10' })
  })

  it('start with the month of the shop’s first order', () => {
    const year = { from: '2026-04-01', to: '2027-03-31' }
    const opened = new Date('2027-01-31T20:00:00Z')
    expect(byDate(year, [], opened).map((row) => row.key)).toEqual(['2027-02', '2027-03'])
    expect(byDate(year, [], null)).toEqual([])
    expect(byDate({ from: '2025-04-01', to: '2026-03-31' }, [], opened)).toEqual([])
    // Before the period: every month of it.
    expect(byDate(year, [], new Date('2025-01-01T00:00:00Z'))).toHaveLength(12)
  })
})

describe('what each product sold', () => {
  const size = (input: Partial<CatalogueSize> & Pick<CatalogueSize, 'variantId' | 'size'>): CatalogueSize => ({
    productId: 1, slug: 'the-linen-shirt', name: 'The Linen Shirt', status: 'active', colour: 'White', sku: `LIN-WHI-${input.size}`, stock: 5, offered: true, ...input,
  })
  const line = (input: Partial<SoldLine>): SoldLine => ({
    productId: 1, variantId: 11, slug: 'the-linen-shirt', name: 'The Linen Shirt', colour: 'White', size: 'S', quantity: 1, returned: 0, amount: 1_099_00, ...input,
  })
  const linen = [size({ variantId: 11, size: 'S' }), size({ variantId: 12, size: 'M', stock: 0 }), size({ variantId: 13, size: 'S', colour: 'Sky', stock: 2 })]

  it('is listed most sold first, with every colour and size in the catalogue’s order', () => {
    const oxford = size({ productId: 2, slug: 'the-oxford-shirt', name: 'The Oxford Shirt', variantId: 21, size: 'M' })
    const products = productSales(
      [line({ productId: 2, variantId: 21, size: 'M', quantity: 2, amount: 2_198_00 }), line({ variantId: 12, size: 'M', quantity: 3, returned: 1, amount: 3_297_00 }), line({ variantId: 13, colour: 'Sky', quantity: 1, amount: 999_00 })],
      [...linen, oxford],
    )
    expect(products.map((product) => [product.name, product.sold, product.returned, product.amount, product.stock])).toEqual([
      ['The Linen Shirt', 4, 1, 4_296_00, 7],
      ['The Oxford Shirt', 2, 0, 2_198_00, 5],
    ])
    expect(products[0]!.colours).toEqual([
      {
        name: 'White', sold: 3, returned: 1, amount: 3_297_00, stock: 5,
        sizes: [
          { size: 'S', sku: 'LIN-WHI-S', sold: 0, returned: 0, amount: 0, stock: 5 },
          { size: 'M', sku: 'LIN-WHI-M', sold: 3, returned: 1, amount: 3_297_00, stock: 0 },
        ],
      },
      { name: 'Sky', sold: 1, returned: 0, amount: 999_00, stock: 2, sizes: [{ size: 'S', sku: 'LIN-WHI-S', sold: 1, returned: 0, amount: 999_00, stock: 2 }] },
    ])
  })

  it('stays together when the product, a colour or its address is renamed, under the name it has now', () => {
    const renamed = linen.map((row) => ({ ...row, slug: 'the-summer-linen-shirt', name: 'The Summer Linen Shirt', colour: row.colour === 'White' ? 'Chalk' : row.colour }))
    const [product, ...others] = productSales([line({ quantity: 2 }), line({ name: 'The Summer Linen Shirt', slug: 'the-summer-linen-shirt', colour: 'Chalk', quantity: 1 })], renamed)
    expect(others).toEqual([])
    expect(product).toMatchObject({ name: 'The Summer Linen Shirt', slug: 'the-summer-linen-shirt', sold: 3 })
    expect(product!.colours[0]).toMatchObject({ name: 'Chalk', sold: 3 })
  })

  it('stays with a product archived since, and with one no longer in the catalogue', () => {
    const products = productSales(
      [line({ quantity: 3 }), line({ productId: null, variantId: null, slug: 'the-madras-shirt', name: 'The Madras Shirt', size: 'L', quantity: 1 }), line({ productId: null, variantId: null, slug: 'the-madras-shirt', name: 'The Madras Check Shirt', size: 'L', quantity: 1, amount: 900_00 })],
      linen.map((row) => ({ ...row, status: 'archived' as const })),
    )
    expect(products.map((product) => [product.name, product.status, product.sold, product.stock])).toEqual([
      ['The Linen Shirt', 'archived', 3, 7],
      ['The Madras Shirt', null, 2, null],
    ])
    expect(products[1]!.colours).toEqual([{ name: 'White', sold: 2, returned: 0, amount: 1_999_00, stock: null, sizes: [{ size: 'L', sku: null, sold: 2, returned: 0, amount: 1_999_00, stock: null }] }])
  })

  it('leaves out a size taken off the shop with none in stock, unless it sold in these dates', () => {
    const hidden = [...linen, size({ variantId: 14, size: 'XS', offered: false, stock: 0 }), size({ variantId: 15, size: 'XXL', offered: false, stock: 1 }), size({ variantId: 16, size: 'XXXL', offered: false, stock: 0 })]
    const [product] = productSales([line({ variantId: 16, size: 'XXXL' })], hidden)
    expect(product!.colours[0]!.sizes.map((row) => row.size)).toEqual(['S', 'M', 'XXL', 'XXXL'])
  })

  it('downloads as a row for each size, and the dates as a row for each day or month', () => {
    const products = productSales([line({ quantity: 2, returned: 1, amount: 2_198_00 })], linen.slice(0, 2))
    expect(salesByProductCsv(products)).toBe(
      ['Product,Colour,Size,SKU,Sold,Returned,Amount,Stock now', 'The Linen Shirt,White,S,LIN-WHI-S,2,1,2198.00,5', 'The Linen Shirt,White,M,LIN-WHI-M,0,0,0.00,0', ''].join('\r\n'),
    )
    const rows = byDate({ from: '2026-10-30', to: '2026-10-30' }, [tally('2026-10-30', { orders: 1, items: 2, sales: 2_198_00, tax: 104_67, refunds: 1_099_00 })], null)
    expect(salesByDateCsv(rows)).toBe(
      ['From,To,Orders,Items sold,Sales including GST,GST included,Sales excluding GST,Refunds paid,Sales less refunds', '2026-10-30,2026-10-30,1,2,2198.00,104.67,2093.33,1099.00,1099.00', ''].join('\r\n'),
    )
  })
})
