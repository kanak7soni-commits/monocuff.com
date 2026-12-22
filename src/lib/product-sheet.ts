/**
 * Products as a spreadsheet (Catalogue, Products): one row for each size, downloaded as a CSV file
 * and uploaded again to change prices and stock. Pure: the file written and read, and each row
 * checked on its own; what the rows change is worked out against the shop in
 * src/server/admin/spreadsheet.ts.
 */

import { csvFile } from './admin-newsletter'
import { istDateValue } from './admin-orders'
import { MAX_STOCK, priceSchema } from './admin-products'
import type { Paise } from './money'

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
  stock: number
  hsn: string
  status: string
}

/**
 * The columns, in order. The last repeats the stock: a size whose Stock still agrees with it was not
 * edited, so uploading the file leaves that size alone even when orders have come in meanwhile.
 */
const COLUMNS = ['Product', 'Category', 'Fabric', 'Colour', 'Size', 'SKU', 'Price', 'Sale price', 'Stock', 'HSN', 'Status', 'Stock when downloaded'] as const
type Column = (typeof COLUMNS)[number]

const rupees = (paise: Paise | null) => (paise === null ? '' : paise / 100)

export function productsCsv(rows: readonly SheetRow[]): string {
  return csvFile([[...COLUMNS], ...rows.map((r) => [r.product, r.category, r.fabric, r.colour, r.size, r.sku, rupees(r.price), rupees(r.salePrice), r.stock, r.hsn, r.status, r.stock])])
}

/** "products-2026-11-01.csv", the day in India. */
export function productsFileName(now: Date = new Date()): string {
  return `products-${istDateValue(now)}.csv`
}

/* ───────────────────────── Reading a file ───────────────────────── */

/** The largest file read, in sizes and in characters (a Server Action takes 1 MB). */
export const SHEET_MAX_ROWS = 5_000
export const SHEET_MAX_TEXT = 900_000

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
  stock?: number
}

export interface SheetProblem {
  row: number
  message: string
}

export type SheetRead = { ok: true; lines: SheetLine[]; problems: SheetProblem[] } | { ok: false; message: string }

/** "12", "12.0" and "1,200" → a whole number; null for anything else. */
function wholeNumber(text: string): number | null {
  const plain = text.replace(/[\s,]/g, '').replace(/\.0+$/, '')
  return /^\d{1,9}$/.test(plain) ? Number(plain) : null
}

/** Reads an uploaded file: its headings, then each row, with the rows that cannot be used named. */
export function readSheet(text: string): SheetRead {
  // A workbook saved by Excel or Numbers is a zip file, whatever its name says.
  if (text.startsWith('PK')) return { ok: false, message: 'This is an Excel or Numbers file. Please save it as a CSV file in your spreadsheet program, then choose the CSV file.' }
  if (text.length > SHEET_MAX_TEXT) return { ok: false, message: 'This file is too large. Please upload fewer products at a time.' }
  const [headings = [], ...rows] = parseCsv(text)
  const at = new Map(headings.map((heading, index) => [heading.trim().toLowerCase(), index]))
  const column = (name: Column) => at.get(name.toLowerCase())
  const [sku, price, salePrice, stock, downloaded] = [column('SKU'), column('Price'), column('Sale price'), column('Stock'), column('Stock when downloaded')]
  if (sku === undefined) return { ok: false, message: 'This file has no SKU column. Please use a file downloaded from Products, with its headings in the first row.' }
  if (price === undefined && salePrice === undefined && stock === undefined) return { ok: false, message: 'This file has no Price, Sale price or Stock column, so it changes nothing.' }
  if (rows.length > SHEET_MAX_ROWS) return { ok: false, message: `This file has more than ${SHEET_MAX_ROWS.toLocaleString('en-IN')} rows. Please upload fewer products at a time.` }

  const lines: SheetLine[] = []
  const problems: SheetProblem[] = []
  const seen = new Map<string, number>()
  for (const [index, cells] of rows.entries()) {
    // A leading apostrophe marks a cell as text in a spreadsheet; it is not part of the words.
    const cell = (at: number | undefined) => (at === undefined ? undefined : (cells[at] ?? '').trim().replace(/^'/, ''))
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
    const line: SheetLine = { row, sku: code, price: cell(price) || undefined, salePrice: cell(salePrice) }
    const typed = cell(stock)
    if (typed && typed !== cell(downloaded)) {
      const quantity = wholeNumber(typed)
      if (quantity === null || quantity > MAX_STOCK) problems.push({ row, message: `The stock “${typed.slice(0, 20)}” is not a whole number from 0 to ${MAX_STOCK.toLocaleString('en-IN')}.` })
      else line.stock = quantity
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
 * The prices a product's rows ask for, or the row that keeps them from being used: a product has one
 * price for all its sizes, so its rows must agree. `now` stands in for a column the file does not have
 * and for a blank price.
 */
export function pricesAsked(lines: readonly SheetLine[], now: OfficePrices): { ok: true; prices: OfficePrices } | ({ ok: false } & SheetProblem) {
  const same = (text: string | undefined) => text?.replace(/[₹\s,]/g, '').replace(/\.0{1,2}$/, '')
  for (const [field, name] of [['price', 'price'], ['salePrice', 'sale price']] as const) {
    const given = lines.filter((line) => line[field] !== undefined)
    const other = given.find((line) => same(line[field]) !== same(given[0]![field]))
    if (other) return { ok: false, row: other.row, message: `Its ${name} differs from row ${given[0]!.row}. Enter the same ${name} for every size of a product.` }
  }
  const priced = lines.find((line) => line.price !== undefined)
  const onSale = lines.find((line) => line.salePrice !== undefined)
  const asText = (paise: Paise | null) => (paise ? String(paise / 100) : '')
  const typed = { price: priced?.price ?? asText(now.price), salePrice: onSale ? onSale.salePrice! : asText(now.salePrice) }
  // A product without a price yet, left so.
  if (!typed.price && !typed.salePrice) return { ok: true, prices: now }
  const parsed = priceSchema.safeParse(typed)
  if (parsed.success) return { ok: true, prices: parsed.data }
  const problem = parsed.error.issues[0]!
  return { ok: false, row: ((problem.path[0] === 'salePrice' ? onSale : priced) ?? lines[0]!).row, message: problem.message }
}
