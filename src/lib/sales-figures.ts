/**
 * The shop's sales over any dates (Shop, Sales figures) and over the last days (Overview): which days in
 * India they cover, how the orders and refunds of each day or month add up, and what each product, colour
 * and size sold. Pure: no request, no database; the pages, the downloads and the tests share it. The
 * orders are added up in src/server/admin/figures.ts, which holds the rules of what is counted.
 */

import { daysBetween, istDateValue, istDayStart } from './admin-orders'
import { countLabel } from './admin-format'
import { addDays, formatDayMonth, formatFullDate, formatWeekdayDate } from './dates'
import { financialYear } from './invoice'
import type { Paise } from './money'
import { monthLabel, monthWindow, recentMonths } from './office-downloads'

/* ───────────────────────── What is counted ───────────────────────── */

/** What the figures count, said under them wherever they are shown. */
export const FIGURES_COUNT = 'Orders count on the day they were placed (IST), once paid or confirmed for cash on delivery. Cancelled orders and free replacements are left out.'

/** The orders and refunds of a day or a month, as the database adds them up. */
export interface Tally {
  /** The day ("2026-10-30") or the month ("2026-10") in India. */
  key: string
  /** Orders placed then that count as sales. */
  orders: number
  /** The items in them. */
  items: number
  /** Their stored totals, including GST. */
  sales: Paise
  /** The GST inside those totals. */
  tax: Paise
  /** The delivery and cash on delivery fees inside those totals. */
  fees: Paise
  /** Refunds paid then, whenever the order was placed, that take something off the sales counted. */
  refunds: Paise
  /** Orders placed then and cancelled since: left out of the figures above. */
  cancelled: number
  /** Orders placed then and paid in the payment provider's test mode: left out too, as no money was received. */
  test: number
}

export interface Figures extends Omit<Tally, 'key'> {
  /** Sales less the GST inside them. */
  net: Paise
  /** Sales including GST divided by orders, to the paisa; null with no orders. */
  average: Paise | null
  /** Sales including GST, less the refunds paid. */
  kept: Paise
}

/** A day or month in which nothing was sold or refunded. */
export const NO_SALES: Omit<Tally, 'key'> = { orders: 0, items: 0, sales: 0, tax: 0, fees: 0, refunds: 0, cancelled: 0, test: 0 }

/** The figures of one or more days or months: counts and money added up, net of GST, the average order and what is left after refunds. */
export function addUp(tallies: readonly Omit<Tally, 'key'>[]): Figures {
  const sum = (key: keyof typeof NO_SALES) => tallies.reduce((total, tally) => total + tally[key], 0)
  const orders = sum('orders')
  const sales = sum('sales')
  const tax = sum('tax')
  const refunds = sum('refunds')
  return {
    orders,
    items: sum('items'),
    sales,
    tax,
    fees: sum('fees'),
    refunds,
    cancelled: sum('cancelled'),
    test: sum('test'),
    net: sales - tax,
    average: orders ? Math.round(sales / orders) : null,
    kept: sales - refunds,
  }
}

/** "Excludes 1 cancelled order and 2 orders paid in test mode.": what was placed and is not counted; null when there is nothing. */
export function excludedLine({ cancelled, test }: Pick<Figures, 'cancelled' | 'test'>): string | null {
  const left = [cancelled ? countLabel(cancelled, 'cancelled order') : null, test ? `${countLabel(test, 'order')} paid in test mode` : null].filter(Boolean)
  return left.length ? `Excludes ${left.join(' and ')}.` : null
}

/** An amount to the nearest rupee, for figures that add up many orders ("₹2,56,610", not "₹2,56,610.20"). */
export function nearestRupee(amount: Paise): Paise {
  return Math.round(amount / 100) * 100
}

/* ───────────────────────── The dates ───────────────────────── */

/** Two days in India, both included ("2026-10-01" to "2026-10-31"). */
export interface Period {
  from: string
  to: string
}

/** A period up to this many days is listed day by day, a longer one by month. */
export const LISTED_BY_DAY = 31

export type ListedBy = 'day' | 'month'

export function listedBy({ from, to }: Period): ListedBy {
  return daysBetween(from, to) < LISTED_BY_DAY ? 'day' : 'month'
}

/** The last `count` days in India, today included. */
export function lastDays(count: number, now: Date): Period {
  const today = istDateValue(now)
  return { from: dayAfter(today, 1 - count), to: today }
}

/** The dates most often asked for, ending today or at the end of a month or year: links above the figures. */
export function usualPeriods(now: Date): (Period & { label: string })[] {
  const today = istDateValue(now)
  const lastMonth = recentMonths(now, 2)[1]!
  // The financial year runs from April to March, as the accounts and the invoices' numbers do.
  const year = Number(financialYear(now).slice(0, 4))
  return [
    { label: 'Today', from: today, to: today },
    { label: 'Last 7 days', ...lastDays(7, now) },
    { label: 'This month', from: firstOf(today), to: today },
    { label: 'Last month', from: `${lastMonth}-01`, to: lastOf(lastMonth) },
    { label: 'This financial year', from: `${year}-04-01`, to: today },
    { label: 'Last financial year', from: `${year - 1}-04-01`, to: `${year}-03-31` },
  ]
}

const dayAfter = (day: string, days: number) => istDateValue(addDays(istDayStart(day)!, days))
const firstOf = (day: string) => `${day.slice(0, 7)}-01`
const lastOf = (month: string) => istDateValue(addDays(monthWindow(month)!.end, -1))

/** No shop here is older: a year typed short ("0026") is read from this day. */
const EARLIEST = '2000-01-01'

/**
 * The dates asked for, as they are shown: this month when none are, from the first of the month when only
 * the last is, up to today when only the first is. Never past today, and the right way round.
 */
export function salesPeriod(asked: Partial<Period>, now: Date): Period {
  const today = istDateValue(now)
  const within = (day: string) => (day > today ? today : day < EARLIEST ? EARLIEST : day)
  const to = within(asked.to ?? today)
  const from = within(asked.from ?? firstOf(to))
  return from <= to ? { from, to } : { from: to, to: from }
}

/** The moments a period runs between: midnight in India as its first day starts, and as its last one ends. */
export function periodWindow({ from, to }: Period): { start: Date; end: Date } {
  return { start: istDayStart(from)!, end: addDays(istDayStart(to)!, 1) }
}

/** A day of the period, or the days of a month that it covers, with what was sold and refunded then. */
export type DatedTally = Tally & Period

/**
 * Every day or month of the period, oldest first, with its tally: one without orders reads as zero. The
 * months before `opened` (the shop's first order) are left out, so the first year of a shop does not
 * start with rows of nothing.
 */
export function byDate(period: Period, tallies: readonly Tally[], opened: Date | null): DatedTally[] {
  const found = new Map(tallies.map((tally) => [tally.key, tally]))
  const dated = (key: string, dates: Period): DatedTally => ({ ...(found.get(key) ?? { key, ...NO_SALES }), ...dates })
  const { from, to } = period
  if (listedBy(period) === 'day') {
    return Array.from({ length: daysBetween(from, to) + 1 }, (_, index) => dayAfter(from, index)).map((day) => dated(day, { from: day, to: day }))
  }
  const months: DatedTally[] = []
  const first = opened && istDateValue(opened) > from ? istDateValue(opened) : from
  for (let month = first.slice(0, 7); opened && month <= to.slice(0, 7); month = istDateValue(monthWindow(month)!.end).slice(0, 7)) {
    months.push(dated(month, { from: from > `${month}-01` ? from : `${month}-01`, to: to < lastOf(month) ? to : lastOf(month) }))
  }
  return months
}

const noonOf = (day: string) => new Date(`${day}T12:00:00+05:30`)

/** "30 October 2026", "1 to 30 October 2026", "1 April to 30 October 2026" or "1 April 2025 to 31 March 2026". */
export function periodLabel({ from, to }: Period): string {
  const end = formatFullDate(noonOf(to))
  if (from === to) return end
  const start = noonOf(from)
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8))} to ${end}`
  return `${from.slice(0, 4) === to.slice(0, 4) ? formatDayMonth(start) : formatFullDate(start)} to ${end}`
}

/** "Friday 30 October", "October 2026", or "15 to 31 October 2026" for a part of a month. */
export function dateLabel({ key, from, to }: DatedTally): string {
  if (from === to && key === from) return formatWeekdayDate(noonOf(from))
  return from === firstOf(from) && to === lastOf(key) ? monthLabel(key) : periodLabel({ from, to })
}

/* ───────────────────────── What each product sold ───────────────────────── */

/** Order lines of the period added up: one for each size, as it was sold. */
export interface SoldLine {
  /** Null once the product, or the size, is no longer in the catalogue. */
  productId: number | null
  variantId: number | null
  slug: string
  name: string
  colour: string
  size: string
  quantity: number
  /** How many of them have come back since and were accepted, for a refund or another size. */
  returned: number
  /** What was charged for them, after discounts and including GST. */
  amount: Paise
}

/** A size in the catalogue now, in the order its product lists them. */
export interface CatalogueSize {
  productId: number
  slug: string
  name: string
  status: 'draft' | 'active' | 'archived'
  variantId: number
  colour: string
  size: string
  sku: string
  stock: number
  /** Offered in the shop when its product is. */
  offered: boolean
}

interface Sold {
  sold: number
  returned: number
  amount: Paise
}

export interface SizeSales extends Sold {
  size: string
  sku: string | null
  /** Null for a size no longer in the catalogue. */
  stock: number | null
}

export interface ColourSales extends Sold {
  name: string
  stock: number | null
  sizes: SizeSales[]
}

export interface ProductSales extends Sold {
  /** Its web address: the product's page in the office, while it is in the catalogue. */
  slug: string
  name: string
  /** Null once it is no longer in the catalogue. */
  status: CatalogueSize['status'] | null
  stock: number | null
  colours: ColourSales[]
}

/**
 * What each product sold, most first, with every colour and size it comes in (those that sold nothing
 * too, with their stock). A product or size is known by its id, so one renamed, moved to another address
 * or archived since keeps all its sales under the name it has today; one no longer in the catalogue
 * keeps the name it was last sold under (the first of its `lines`).
 */
export function productSales(lines: readonly SoldLine[], catalogue: readonly CatalogueSize[]): ProductSales[] {
  interface Row extends SizeSales {
    colour: string
    /** Shown though it sold nothing in these dates: it is offered, or some are in stock. */
    listed: boolean
  }
  const products = new Map<string, Pick<ProductSales, 'slug' | 'name' | 'status'> & { rows: Row[] }>()
  const bySize = new Map<number, Row>()

  const sold = new Set(lines.map((line) => line.productId))
  for (const { productId, variantId, slug, name, status, colour, size, sku, stock, offered } of catalogue) {
    if (!sold.has(productId)) continue
    const product = products.get(String(productId)) ?? { slug, name, status, rows: [] }
    products.set(String(productId), product)
    const row: Row = { colour, size, sku, stock, sold: 0, returned: 0, amount: 0, listed: offered || stock > 0 }
    product.rows.push(row)
    bySize.set(variantId, row)
  }
  for (const line of lines) {
    const known = products.has(String(line.productId))
    const key = known ? String(line.productId) : `was ${line.slug}`
    const product = products.get(key) ?? { slug: line.slug, name: line.name, status: null, rows: [] }
    products.set(key, product)
    let row = (line.variantId === null ? undefined : bySize.get(line.variantId)) ?? product.rows.find((r) => r.colour === line.colour && r.size === line.size)
    if (!row) product.rows.push((row = { colour: line.colour, size: line.size, sku: null, stock: null, sold: 0, returned: 0, amount: 0, listed: false }))
    row.sold += line.quantity
    row.returned += line.returned
    row.amount += line.amount
  }

  return [...products.values()]
    .map(({ rows, ...product }) => {
      const shown = rows.filter((row) => row.sold > 0 || row.listed)
      const colours = [...new Set(shown.map((row) => row.colour))].map((name) => {
        const sizes = shown.filter((row) => row.colour === name).map(({ size, sku, stock, sold, returned, amount }) => ({ size, sku, stock, sold, returned, amount }))
        return { name, ...together(sizes), sizes }
      })
      return { ...product, ...together(colours), colours }
    })
    .sort((a, b) => b.sold - a.sold || b.amount - a.amount || a.name.localeCompare(b.name))
}

/** Sizes or colours added up; no stock when none of them is in the catalogue. */
function together(parts: readonly (Sold & { stock: number | null })[]): Sold & { stock: number | null } {
  const sum = (key: keyof Sold) => parts.reduce((total, part) => total + part[key], 0)
  const stocked = parts.flatMap((part) => part.stock ?? [])
  return { sold: sum('sold'), returned: sum('returned'), amount: sum('amount'), stock: stocked.length ? stocked.reduce((total, stock) => total + stock, 0) : null }
}
