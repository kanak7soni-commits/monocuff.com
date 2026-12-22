import { describe, expect, it } from 'vitest'
import { parseCsv, pricesAsked, productsCsv, productsFileName, readSheet, SHEET_MAX_ROWS, type SheetLine } from '@/lib/product-sheet'

const HEAD = 'Product,Category,Fabric,Colour,Size,SKU,Price,Sale price,Stock,HSN,Status,Stock when downloaded'
const read = (...rows: string[]) => {
  const result = readSheet([HEAD, ...rows].join('\r\n'))
  if (!result.ok) throw new Error(result.message)
  return result
}

describe('the products file', () => {
  it('has a row for each size, with prices in rupees and the stock twice', () => {
    const csv = productsCsv([
      { product: 'The Oxford Shirt, long', category: 'Oxford shirts', fabric: 'Oxford cotton', colour: 'Sky', size: 'M', sku: 'OX-101-01-M', price: 1_299_00, salePrice: 999_00, stock: 12, hsn: '62052000', status: 'Published' },
      { product: 'New', category: 'Oxford shirts', fabric: null, colour: '=Red', size: 'M', sku: 'N-1', price: null, salePrice: null, stock: 0, hsn: '6205', status: 'Draft' },
    ])
    expect(csv).toBe(`${HEAD}\r\n"The Oxford Shirt, long",Oxford shirts,Oxford cotton,Sky,M,OX-101-01-M,1299,999,12,62052000,Published,12\r\nNew,Oxford shirts,,'=Red,M,N-1,,,0,6205,Draft,0\r\n`)
    // Read back untouched, it changes no stock and states the prices it was given.
    expect(readSheet(`\uFEFF${csv}`)).toEqual({
      ok: true,
      problems: [],
      lines: [
        { row: 2, sku: 'OX-101-01-M', price: '1299', salePrice: '999' },
        { row: 3, sku: 'N-1', price: undefined, salePrice: '' },
      ],
    })
    expect(productsFileName(new Date('2026-11-01T20:00:00Z'))).toBe('products-2026-11-02.csv')
  })
})

describe('reading a file', () => {
  it('reads commas, semicolons and tabs, quoted cells and line breaks', () => {
    expect(parseCsv('a,b\n"1,""x""\n2",3\n')).toEqual([['a', 'b'], ['1,"x"\n2', '3']])
    expect(parseCsv('a;b\r\n1,5;2')).toEqual([['a', 'b'], ['1,5', '2']])
    expect(parseCsv('a\tb\r1\t2')).toEqual([['a', 'b'], ['1', '2']])
    expect(readSheet('sku;stock\nox-1;"4"\n;\n')).toEqual({ ok: true, problems: [], lines: [{ row: 2, sku: 'OX-1', price: undefined, salePrice: undefined, stock: 4 }] })
  })

  it('leaves a size whose stock was not edited, and reads one that was', () => {
    expect(read('A,,,,M,A-1,1299,,12,,,12', 'A,,,,L,A-2,1299,,"1,200",,,12').lines.map((line) => line.stock)).toEqual([undefined, 1200])
  })

  it('names each row that cannot be used', () => {
    const { lines, problems } = read('A,,,,M,A-1,1299,,-3,,,12', ',,,,,,,,,,,', 'A,,,,L,,1299,,4,,,12', 'A,,,,M,a-1,1299,,4,,,12', 'A,,,,XL,A-3,1299,,10000,,,12')
    expect(problems).toEqual([
      { row: 2, message: 'The stock “-3” is not a whole number from 0 to 9,999.' },
      { row: 4, message: 'It has no SKU.' },
      { row: 5, message: 'The SKU A-1 is also in row 2.' },
      { row: 6, message: 'The stock “10000” is not a whole number from 0 to 9,999.' },
    ])
    expect(lines.every((line) => line.stock === undefined)).toBe(true)
  })

  it('refuses a workbook, a file without the columns it needs, an empty one and one too long', () => {
    expect(readSheet('PK\u0003\u0004…')).toMatchObject({ ok: false, message: expect.stringContaining('save it as a CSV file') })
    expect(readSheet('Name,Price\nA,1')).toMatchObject({ ok: false, message: expect.stringContaining('no SKU column') })
    expect(readSheet('SKU,Name\nA,1')).toMatchObject({ ok: false, message: expect.stringContaining('changes nothing') })
    expect(readSheet(HEAD)).toMatchObject({ ok: false, message: 'This file has no products in it.' })
    expect(readSheet('')).toMatchObject({ ok: false })
    expect(readSheet(`SKU,Stock\n${'A,1\n'.repeat(SHEET_MAX_ROWS + 1)}`)).toMatchObject({ ok: false, message: expect.stringContaining('more than 5,000 rows') })
  })
})

describe('the prices a product’s rows ask for', () => {
  const now = { price: 1_299_00, salePrice: 999_00 }
  const line = (row: number, price?: string, salePrice?: string): SheetLine => ({ row, sku: `A-${row}`, price, salePrice })

  it('are one for every size, a blank sale price ending the sale', () => {
    expect(pricesAsked([line(2, '1299', '999'), line(3, '₹1,299.00', '999')], now)).toEqual({ ok: true, prices: now })
    expect(pricesAsked([line(2, '1399', ''), line(3, undefined, '')], now)).toEqual({ ok: true, prices: { price: 1_399_00, salePrice: null } })
    // A file without the columns leaves them as they are.
    expect(pricesAsked([line(2)], now)).toEqual({ ok: true, prices: now })
    expect(pricesAsked([line(2, undefined, '')], { price: 0, salePrice: null })).toEqual({ ok: true, prices: { price: 0, salePrice: null } })
  })

  it('name the row that disagrees or cannot be used', () => {
    expect(pricesAsked([line(2, '1299', '999'), line(3, '1399', '999')], now)).toEqual({ ok: false, row: 3, message: 'Its price differs from row 2. Enter the same price for every size of a product.' })
    expect(pricesAsked([line(2, '1299', '999'), line(3, '1299', '')], now)).toMatchObject({ ok: false, row: 3, message: expect.stringContaining('Its sale price differs from row 2.') })
    expect(pricesAsked([line(4, 'free', '')], now)).toMatchObject({ ok: false, row: 4 })
    expect(pricesAsked([line(4, '900', '999')], now)).toEqual({ ok: false, row: 4, message: 'The sale price must be lower than the price.' })
  })
})
