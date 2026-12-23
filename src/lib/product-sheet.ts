/**
 * Products as a spreadsheet (Catalogue, Products): one row for each size, downloaded as a CSV file
 * and uploaded again to change prices and stock. Pure: the file written and read, and each row
 * checked on its own; what the rows change is worked out against the shop in
 * src/server/admin/spreadsheet.ts.
 */

import { csvFile } from './admin-newsletter'
import { istDateValue } from './admin-orders'
import { MAX_STOCK, parseRupees, priceSchema } from './admin-products'
import { formatINR, withoutSeparators, type Paise } from './money'

/** One size of one product, as the file states it. */
export interface SheetRow {
  product: string
  category: string
  fabric: string | null
  colour: string
  size: string
  sku: string
  /** The regular price; null while the product has none. */
  price: Paise | null
  salePrice: Paise | null
  /** What can still be sold. */
  stock: number
  /** Sold and still on the shelf: taken off the stock already, so a count of the shelf finds them besides. */
  toPack: number
  hsn: string
  status: string
}

/**
 * The columns, in order. The last three repeat the price, the sale price and the stock as they were
 * downloaded. A cell that still agrees with its own was not edited and changes nothing, even when the
 * shop has changed meanwhile; an edited one is used only while the shop still has the figure it was
 * changed from.
 */
const COLUMNS = ['Product', 'Category', 'Fabric', 'Colour', 'Size', 'SKU', 'Price', 'Sale price', 'Stock', 'Sold and not yet packed', 'HSN', 'Status', 'Price when downloaded', 'Sale price when downloaded', 'Stock when downloaded'] as const
type Column = (typeof COLUMNS)[number]

const rupees = (paise: Paise | null) => (paise === null ? '' : paise / 100)

export function productsCsv(rows: readonly SheetRow[]): string {
  return csvFile([
    [...COLUMNS],
    ...rows.map((r) => {
      const figures = [rupees(r.price), rupees(r.salePrice), r.stock]
      return [r.product, r.category, r.fabric, r.colour, r.size, r.sku, ...figures, r.toPack, r.hsn, r.status, ...figures]
    }),
  ])
}

/** "products-2026-11-01.csv", the day in India. */
export function productsFileName(now: Date = new Date()): string {
  return `products-${istDateValue(now)}.csv`
}

/* ───────────────────────── Reading a file ───────────────────────── */

/** The largest file read, in sizes and in characters (a Server Action takes 1 MB). */
export const SHEET_MAX_ROWS = 5_000
export const SHEET_MAX_TEXT = 900_000

/**
 * A file's bytes as text. Spreadsheets save CSV as UTF-8, or in Windows' own alphabet, which only ever
 * fails the first; Excel's Unicode Text is UTF-16, which says so in its first two bytes.
 */
export function sheetText(bytes: ArrayBuffer): string {
  const [first, second] = new Uint8Array(bytes)
  if (first === 0xff && second === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (first === 0xfe && second === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

/** The cells of a CSV file: commas, or the semicolons or tabs some spreadsheets write; quoted cells may hold any of them, and line breaks. */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^﻿/, '')
  const heading = source.slice(0, source.search(/\r|\n|$/))
  const separator = [',', ';', '\t'].reduce((best, mark) => (heading.split(mark).length > heading.split(best).length ? mark : best))
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const endCell = () => {
    row.push(cell)
    cell = ''
  }
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!
    if (quoted) {
      if (c !== '"') cell += c
      else if (source[i + 1] === '"') cell += source[++i]
      else quoted = false
    } else if (c === '"' && !cell) quoted = true
    else if (c === separator) endCell()
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && source[i + 1] === '\n') i++
      endCell()
      rows.push(row)
      row = []
    } else cell += c
  }
  if (cell || row.length) {
    endCell()
    rows.push(row)
  }
  return rows
}

/** One row of an uploaded file, for a size named by its SKU. A column the file does not have, or a cell that asks for nothing, is undefined. */
export interface SheetLine {
  /** Its number in the spreadsheet, whose first row holds the headings. */
  row: number
  sku: string
  /** In words as typed, checked with the other rows of the same product. */
  price?: string
  /** Blank for no sale price. */
  salePrice?: string
  /** The stock typed, when it is not the stock downloaded. */
  stock?: number
  /** What the row was downloaded with; undefined where the file does not say: one made by hand, or downloaded before it did. */
  was: { price?: string; salePrice?: string; stock?: number }
}

export interface SheetProblem {
  row: number
  message: string
}

export type SheetRead = { ok: true; lines: SheetLine[]; problems: SheetProblem[] } | { ok: false; message: string }

/** "12", "12.00" and "1,200" → a whole number; null for anything else, "1.200" with its point between thousands too. */
function wholeNumber(text: string): number | null {
  const plain = withoutSeparators(text.replace(/\s/g, ''))?.replace(/\.0{1,2}$/, '')
  return plain && /^\d{1,9}$/.test(plain) ? Number(plain) : null
}

/** Reads an uploaded file: its headings, then each row, with the rows that cannot be used named. */
export function readSheet(text: string): SheetRead {
  // A workbook saved by Excel or Numbers is a zip file, whatever its name says.
  if (text.startsWith('PK')) return { ok: false, message: 'This is an Excel or Numbers file. Please save it as a CSV file in your spreadsheet program, then choose the CSV file.' }
  if (text.length > SHEET_MAX_TEXT) return { ok: false, message: 'This file is too large. Please upload fewer products at a time.' }
  const [headings = [], ...rows] = parseCsv(text)
  const at = new Map(headings.map((heading, index) => [heading.trim().toLowerCase(), index]))
  const column = (name: Column) => at.get(name.toLowerCase())
  const [sku, price, salePrice, stock] = [column('SKU'), column('Price'), column('Sale price'), column('Stock')]
  const [priceWas, salePriceWas, stockWas] = [column('Price when downloaded'), column('Sale price when downloaded'), column('Stock when downloaded')]
  if (sku === undefined) return { ok: false, message: 'This file has no SKU column. Please use a file downloaded from Products, with its headings in the first row.' }
  if (price === undefined && salePrice === undefined && stock === undefined) return { ok: false, message: 'This file has no Price, Sale price or Stock column, so it changes nothing.' }
  if (rows.length > SHEET_MAX_ROWS) return { ok: false, message: `This file has more than ${SHEET_MAX_ROWS.toLocaleString('en-IN')} rows. Please upload fewer products at a time.` }

  const lines: SheetLine[] = []
  const problems: SheetProblem[] = []
  const seen = new Map<string, number>()
  for (const [index, cells] of rows.entries()) {
    // A leading apostrophe, or ="…", marks a cell as text in a spreadsheet; it is not part of the words.
    const cell = (at: number | undefined) => (at === undefined ? undefined : (cells[at] ?? '').trim().replace(/^'/, '').replace(/^="(.*)"$/, '$1'))
    if (cells.every((value) => !value.trim())) continue
    const row = index + 2
    const code = cell(sku)!.toUpperCase()
    if (!code) {
      problems.push({ row, message: 'It has no SKU.' })
      continue
    }
    const first = seen.get(code)
    if (first !== undefined) {
      problems.push({ row, message: `The SKU ${code} is also in row ${first}.` })
      continue
    }
    seen.set(code, row)
    // Every row downloaded states its stock, so a row that does not was added by hand.
    const added = stockWas !== undefined && !cell(stockWas)
    const was = added ? {} : { price: cell(priceWas), salePrice: cell(salePriceWas), stock: wholeNumber(cell(stockWas) ?? '') ?? undefined }
    const line: SheetLine = { row, sku: code, price: cell(price) || undefined, salePrice: cell(salePrice), was }
    const typed = cell(stock)
    if (typed && typed !== cell(stockWas)) {
      const quantity = wholeNumber(typed)
      if (quantity === null || quantity > MAX_STOCK) problems.push({ row, message: `The stock “${typed.slice(0, 20)}” is not a whole number from 0 to ${MAX_STOCK.toLocaleString('en-IN')}.` })
      else if (quantity !== was.stock) line.stock = quantity
    }
    lines.push(line)
  }
  if (!lines.length && !problems.length) return { ok: false, message: 'This file has no products in it.' }
  return { ok: true, lines, problems }
}

export interface OfficePrices {
  price: Paise
  salePrice: Paise | null
}

/**
 * Why an edited figure is not used: the shop has another one now than when the file was downloaded. Both
 * are named, in words ("₹799", "12") or null for none; `change` is what a new download is needed for.
 */
export function changedSinceDownload(name: 'Price' | 'Sale price' | 'Stock', was: string | null, now: string | null, change = 'it'): string {
  const then = 'when the file was downloaded'
  const figures = was === null ? `There was no ${name.toLowerCase()} ${then} and it is ${now} now` : `${name} was ${was} ${then} and ${now === null ? 'there is none now' : `is ${now} now`}`
  return `${figures}. Download the file again to change ${change}.`
}

const PRICE_COLUMNS = [['price', 'Price'], ['salePrice', 'Sale price']] as const

/** The amount in a cell: null for a blank one, undefined for words that are not an amount. */
const amountIn = (cell: string): Paise | null | undefined => (cell ? (parseRupees(cell) ?? undefined) : null)
const sameAmount = (a: string, b: string) => a === b || (amountIn(a) !== undefined && amountIn(a) === amountIn(b))

/**
 * The prices a product's rows ask for, or the rows that keep them from being used: a product has one
 * price for all its sizes, so its rows must agree. A price and the sale price beside it are changed
 * together or not at all. `now` stands in for what no cell asks for: a column the file does not have,
 * a blank price, a figure left as it was downloaded.
 */
export function pricesAsked(lines: readonly SheetLine[], now: OfficePrices): { ok: true; prices: OfficePrices } | { ok: false; problems: SheetProblem[] } {
  const inShop = { price: now.price || null, salePrice: now.salePrice }
  const asked = new Map<'price' | 'salePrice', SheetLine>()
  for (const [field, name] of PRICE_COLUMNS) {
    const given = lines.filter((line) => line[field] !== undefined)
    const edited = given.find((line) => line.was[field] === undefined || !sameAmount(line[field]!, line.was[field]))
    if (!edited) continue
    const other = given.find((line) => !sameAmount(line[field]!, given[0]![field]!))
    if (other) return { ok: false, problems: [{ row: other.row, message: `Its ${name.toLowerCase()} differs from row ${given[0]!.row}. Enter the same ${name.toLowerCase()} for every size of a product.` }] }
    if (amountIn(edited[field]!) !== inShop[field]) asked.set(field, edited)
  }
  if (!asked.size) return { ok: true, prices: now }

  const words = (amount: Paise | null) => (amount === null ? null : formatINR(amount))
  const changed = PRICE_COLUMNS.flatMap(([field, name]) => {
    const line = asked.get(field)
    const was = line?.was[field] === undefined ? undefined : amountIn(line.was[field])
    return was === undefined || was === inShop[field] ? [] : [{ row: line!.row, name, was: words(was), now: words(inShop[field]) }]
  })
  if (changed.length) {
    const change = changed.length < asked.size ? 'the price and sale price' : 'it'
    return { ok: false, problems: changed.map((figure) => ({ row: figure.row, message: changedSinceDownload(figure.name, figure.was, figure.now, change) })) }
  }

  const typed = (field: 'price' | 'salePrice') => asked.get(field)?.[field] ?? (inShop[field] === null ? '' : String(inShop[field] / 100))
  const parsed = priceSchema.safeParse({ price: typed('price'), salePrice: typed('salePrice') })
  if (parsed.success) return { ok: true, prices: parsed.data }
  const problem = parsed.error.issues[0]!
  const line = asked.get(problem.path[0] === 'price' ? 'price' : 'salePrice') ?? [...asked.values()][0]!
  return { ok: false, problems: [{ row: line.row, message: besideShopFigure(line, asked, inShop) ?? problem.message }] }
}

/**
 * Why a price or a sale price cannot be used beside the shop's own figure for the other, naming that
 * figure where the row does not show it: a sale set since the download, a column left out. Otherwise null.
 */
function besideShopFigure(line: SheetLine, asked: ReadonlyMap<keyof OfficePrices, SheetLine>, inShop: { price: Paise | null; salePrice: Paise | null }): string | null {
  const unseen = (field: keyof OfficePrices) => (asked.has(field) || amountIn(line[field] ?? '') === inShop[field] ? null : inShop[field])
  const [price, salePrice] = [unseen('price'), unseen('salePrice')]
  if (salePrice !== null && (amountIn(line.price ?? '') ?? Infinity) <= salePrice) return `The price must be higher than its sale price, which is ${formatINR(salePrice)} now.`
  if (price !== null && (amountIn(line.salePrice ?? '') ?? 0) >= price) return `The sale price must be lower than its price, which is ${formatINR(price)} now.`
  return null
}
