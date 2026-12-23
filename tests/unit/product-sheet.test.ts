import { describe, expect, it } from 'vitest'
import { parseCsv, pricesAsked, productsCsv, productsFileName, readSheet, SHEET_MAX_ROWS, sheetText, type SheetLine } from '@/lib/product-sheet'

const HEAD = 'Product,Category,Fabric,Colour,Size,SKU,Price,Sale price,Stock,Sold and not yet packed,HSN,Status,Price when downloaded,Sale price when downloaded,Stock when downloaded'
/** The columns a file needs are found by their names: a spreadsheet kept from before one was added is read as well. */
const read = (...rows: string[]) => {
  const result = readSheet([HEAD.replace('Sold and not yet packed,', ''), ...rows].join('\r\n'))
  if (!result.ok) throw new Error(result.message)
  return result
}

describe('the products file', () => {
  it('has a row for each size, with its prices in rupees and its stock twice: to change, and as downloaded', () => {
    const csv = productsCsv([
      { product: 'The Oxford Shirt, long', category: 'Oxford shirts', fabric: 'Oxford cotton', colour: 'Sky', size: 'M', sku: '00012345', price: 1_299_00, salePrice: 999_00, stock: 12, toPack: 3, hsn: '62052000', status: 'Published' },
      { product: 'New', category: 'Oxford shirts', fabric: null, colour: '=Red', size: 'M', sku: 'N-1', price: null, salePrice: null, stock: 0, toPack: 0, hsn: '6205', status: 'Draft' },
    ])
    expect(csv).toBe(`${HEAD}\r\n"The Oxford Shirt, long",Oxford shirts,Oxford cotton,Sky,M,"=""00012345""",1299,999,12,3,62052000,Published,1299,999,12\r\nNew,Oxford shirts,,'=Red,M,N-1,,,0,0,6205,Draft,,,0\r\n`)
    // Read back untouched, it asks for nothing.
    expect(readSheet(`\uFEFF${csv}`)).toEqual({
      ok: true,
      problems: [],
      lines: [
        { row: 2, sku: '00012345', price: '1299', salePrice: '999', was: { price: '1299', salePrice: '999', stock: 12 } },
        { row: 3, sku: 'N-1', price: undefined, salePrice: '', was: { price: '', salePrice: '', stock: 0 } },
      ],
    })
    expect(productsFileName(new Date('2026-11-01T20:00:00Z'))).toBe('products-2026-11-02.csv')
  })
})

describe('reading a file', () => {
  it('reads the alphabets spreadsheets save in: UTF-8, Windows’ own, and the UTF-16 of Excel’s Unicode Text', () => {
    const text = 'SKU\tPrice\r\nCAFÉ-1\t₹999\r\n'
    const bytes = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((part) => [...part])).buffer
    expect(sheetText(bytes(Buffer.from(text, 'utf8')))).toBe(text)
    expect(sheetText(bytes(Buffer.from(`\uFEFF${text}`, 'utf16le')))).toBe(text)
    expect(sheetText(bytes(Buffer.from(`\uFEFF${text}`, 'utf16le').swap16()))).toBe(text)
    expect(sheetText(bytes(Buffer.from('SKU\nCAF\xc9-1', 'latin1')))).toBe('SKU\nCAFÉ-1')
    expect(readSheet(sheetText(bytes(Buffer.from(`\uFEFF${text}`, 'utf16le'))))).toMatchObject({ ok: true, lines: [{ sku: 'CAFÉ-1', price: '₹999' }] })
  })

  it('reads commas, semicolons and tabs, quoted cells and line breaks', () => {
    expect(parseCsv('a,b\n"1,""x""\n2",3\n')).toEqual([['a', 'b'], ['1,"x"\n2', '3']])
    expect(parseCsv('a;b\r\n1,5;2')).toEqual([['a', 'b'], ['1,5', '2']])
    expect(parseCsv('a\tb\r1\t2')).toEqual([['a', 'b'], ['1', '2']])
    expect(readSheet('sku;stock\nox-1;"4"\n;\n')).toEqual({ ok: true, problems: [], lines: [{ row: 2, sku: 'OX-1', price: undefined, salePrice: undefined, stock: 4, was: {} }] })
  })

  it('leaves a size whose stock was not edited, and reads one that was with the stock it was changed from', () => {
    const { lines } = read('A,,,,M,A-1,1299,,12,,,1299,,12', 'A,,,,L,A-2,1299,,"1,200",,,1299,,12', 'A,,,,XL,A-3,1299,,"1,200.00",,,1299,,1200')
    expect(lines.map(({ stock, was }) => [stock, was.stock])).toEqual([[undefined, 12], [1200, 12], [undefined, 1200]])
  })

  it('takes a row added by hand to a downloaded file as it is typed', () => {
    expect(read('A,,,,M,A-1,1199,,8,,,,,').lines).toEqual([{ row: 2, sku: 'A-1', price: '1199', salePrice: '', stock: 8, was: {} }])
  })

  it('names each row that cannot be used', () => {
    const { lines, problems } = read('A,,,,M,A-1,1299,,-3,,,1299,,12', ',,,,,,,,,,,,,', 'A,,,,L,,1299,,4,,,1299,,12', 'A,,,,M,a-1,1299,,4,,,1299,,12', 'A,,,,XL,A-3,1299,,10000,,,1299,,12')
    expect(problems).toEqual([
      { row: 2, message: 'The stock “-3” is not a whole number from 0 to 9,999.' },
      { row: 4, message: 'It has no SKU.' },
      { row: 5, message: 'The SKU A-1 is also in row 2.' },
      { row: 6, message: 'The stock “10000” is not a whole number from 0 to 9,999.' },
    ])
    expect(lines.every((line) => line.stock === undefined)).toBe(true)
  })

  it('takes a comma only between thousands, never for a decimal point, and no point between thousands', () => {
    const { lines, problems } = read('A,,,,S,A-1,,,"1,5",,,,,12', 'A,,,,M,A-2,,,"12,0",,,,,12', 'A,,,,L,A-3,,,"1,250",,,,,12', 'A,,,,XL,A-4,,,1.000,,,,,12', 'A,,,,XXL,A-5,,,15.00,,,,,12')
    expect(problems.map(({ row, message }) => [row, message])).toEqual([
      [2, 'The stock “1,5” is not a whole number from 0 to 9,999.'],
      [3, 'The stock “12,0” is not a whole number from 0 to 9,999.'],
      [5, 'The stock “1.000” is not a whole number from 0 to 9,999.'],
    ])
    expect(lines.map((line) => line.stock)).toEqual([undefined, undefined, 1250, undefined, 15])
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
  /** A row as typed, and as downloaded; a file made by hand says nothing of a download. */
  const line = (row: number, price?: string, salePrice?: string, was: SheetLine['was'] = {}): SheetLine => ({ row, sku: `A-${row}`, price, salePrice, was })

  it('are one for every size, a blank sale price ending the sale', () => {
    expect(pricesAsked([line(2, '1299', '999'), line(3, '₹1,299.00', '999')], now)).toEqual({ ok: true, prices: now })
    expect(pricesAsked([line(2, '1399', ''), line(3, undefined, '')], now)).toEqual({ ok: true, prices: { price: 1_399_00, salePrice: null } })
    // A file without the columns leaves them as they are.
    expect(pricesAsked([line(2)], now)).toEqual({ ok: true, prices: now })
    expect(pricesAsked([line(2, undefined, '')], { price: 0, salePrice: null })).toEqual({ ok: true, prices: { price: 0, salePrice: null } })
  })

  it('name the row that disagrees or cannot be used', () => {
    expect(pricesAsked([line(2, '1299', '999'), line(3, '1399', '999')], now)).toEqual({ ok: false, problems: [{ row: 3, message: 'Its price differs from row 2. Enter the same price for every size of a product.' }] })
    expect(pricesAsked([line(2, '1299', '999'), line(3, '1299', '')], now)).toMatchObject({ ok: false, problems: [{ row: 3, message: expect.stringContaining('Its sale price differs from row 2.') }] })
    expect(pricesAsked([line(4, 'free', '')], now)).toMatchObject({ ok: false, problems: [{ row: 4 }] })
    expect(pricesAsked([line(4, '900', '999')], now)).toEqual({ ok: false, problems: [{ row: 4, message: 'The sale price must be lower than the price.' }] })
    for (const price of ['1099,00', '10,99', '1,2990']) expect(pricesAsked([line(4, price)], now)).toEqual({ ok: false, problems: [{ row: 4, message: 'Enter a whole number of rupees, for example 1,199.' }] })
  })

  it('name the shop’s own figure when it keeps the one typed from being used and the row does not show it', () => {
    const beside = (row: SheetLine, shop = now) => pricesAsked([row], shop)
    const refusal = (message: string) => ({ ok: false, problems: [{ row: 4, message }] })
    // A sale set since the download; a file with no Sale price column.
    const tooLow = refusal('The price must be higher than its sale price, which is ₹999 now.')
    expect(beside(line(4, '950', '', { price: '1299', salePrice: '' }))).toEqual(tooLow)
    expect(beside(line(4, '999', '899', { price: '1299', salePrice: '899' }))).toEqual(tooLow)
    expect(beside(line(4, '950'))).toEqual(tooLow)
    // A price lowered since; a file with no Price column, or a blank price.
    const tooHigh = refusal('The sale price must be lower than its price, which is ₹1,099 now.')
    const lowered = { price: 1_099_00, salePrice: 999_00 }
    expect(beside(line(4, '1299', '1199', { price: '1299', salePrice: '999' }), lowered)).toEqual(tooHigh)
    expect(beside(line(4, undefined, '1099'), lowered)).toEqual(tooHigh)
    // Any other fault of the figure typed is named as it is.
    expect(beside(line(4, 'free'))).toEqual(refusal('Enter a whole number of rupees, for example 1,199.'))
    expect(beside(line(4, undefined, 'none'), lowered)).toMatchObject(refusal(expect.stringContaining('Enter a whole number of rupees')))
  })

  describe('of a file that says what was downloaded', () => {
    const was = { price: '1299', salePrice: '999' }
    const size = (row: number, price?: string, salePrice?: string) => line(row, price, salePrice, was)

    it('ask for nothing where a cell was not edited, whatever the shop has by now', () => {
      const ended = { price: 1_299_00, salePrice: null }
      const raised = { price: 1_499_00, salePrice: 1_199_00 }
      for (const shop of [now, ended, raised]) {
        expect(pricesAsked([size(2, '1299', '999'), size(3, '1,299.00', '₹999')], shop)).toEqual({ ok: true, prices: shop })
      }
      // Nor does a sale that began since end.
      expect(pricesAsked([line(2, '1299', '', { price: '1299', salePrice: '' })], now)).toEqual({ ok: true, prices: now })
      expect(pricesAsked([line(2, undefined, '', { price: '', salePrice: '' })], now)).toEqual({ ok: true, prices: now })
    })

    it('change only the cell that was edited', () => {
      expect(pricesAsked([size(2, '1399', '999'), size(3, '1399', '999')], { price: 1_299_00, salePrice: null })).toEqual({ ok: true, prices: { price: 1_399_00, salePrice: null } })
      expect(pricesAsked([size(2, '1299', '')], now)).toEqual({ ok: true, prices: { price: 1_299_00, salePrice: null } })
      expect(pricesAsked([size(2, '1299', '899'), size(3, '1299', '999')], now)).toMatchObject({ ok: false, problems: [{ row: 3 }] })
    })

    it('are not used once the shop has another figure than the one that was changed', () => {
      const again = 'Download the file again to change it.'
      expect(pricesAsked([size(2, '1299', '999'), size(3, '1299', '999')].map((row) => ({ ...row, price: '1399' })), { price: 1_199_00, salePrice: 999_00 })).toEqual({
        ok: false,
        problems: [{ row: 2, message: `Price was ₹1,299 when the file was downloaded and is ₹1,199 now. ${again}` }],
      })
      expect(pricesAsked([size(2, '1299', '899')], { price: 1_299_00, salePrice: null })).toEqual({ ok: false, problems: [{ row: 2, message: `Sale price was ₹999 when the file was downloaded and there is none now. ${again}` }] })
      expect(pricesAsked([line(2, '1299', '899', { price: '1299', salePrice: '' })], now)).toEqual({ ok: false, problems: [{ row: 2, message: `There was no sale price when the file was downloaded and it is ₹999 now. ${again}` }] })
      // The shop has the figure already: there is nothing left to do.
      expect(pricesAsked([size(2, '1199', '999')], { price: 1_199_00, salePrice: 999_00 })).toEqual({ ok: true, prices: { price: 1_199_00, salePrice: 999_00 } })
    })

    it('change a price and the sale price beside it together or not at all', () => {
      expect(pricesAsked([size(2, '999', '')], { price: 1_499_00, salePrice: 999_00 })).toEqual({
        ok: false,
        problems: [{ row: 2, message: 'Price was ₹1,299 when the file was downloaded and is ₹1,499 now. Download the file again to change the price and sale price.' }],
      })
      expect(pricesAsked([size(2, '1199', '899')], { price: 1_499_00, salePrice: 1_099_00 })).toMatchObject({ ok: false, problems: [{ message: expect.stringMatching(/^Price was ₹1,299 .* is ₹1,499 now/) }, { message: expect.stringMatching(/^Sale price was ₹999 .* is ₹1,099 now/) }] })
    })
  })
})
