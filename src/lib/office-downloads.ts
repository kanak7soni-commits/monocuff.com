/**
 * The spreadsheets the office downloads: orders, returns, sales figures, and a month's GST. Amounts are in rupees
 * without a sign, so a spreadsheet adds them up; dates are the day in India. Pure, and safe to open
 * (csvCell in admin-newsletter.ts keeps a cell that looks like a formula as text).
 */

import { csvFile } from './admin-newsletter'
import { istDateTimeValue, istDateValue } from './admin-orders'
import { formatFullDate } from './dates'
import type { Paise } from './money'
import { ONE_SIZE } from './sizes'
import type { DatedTally, ProductSales } from './sales-figures'
import { stateByCode } from './states'

/** ₹1,149 as "1149.00": a number to a spreadsheet. */
export function rupeesCell(amount: Paise): string {
  return (amount / 100).toFixed(2)
}

/** "+919820041873" as "9820041873": a number that starts with + would be read as a formula. */
const mobileCell = (e164: string) => e164.replace(/^\+91/, '')
const time = (at: Date | null) => (at ? istDateTimeValue(at).replace('T', ' ') : '')

/** "orders-2026-11-01.csv" */
export function downloadName(what: string, now: Date = new Date()): string {
  return `${what}-${istDateValue(now)}.csv`
}

/* ───────────────────────── Orders ───────────────────────── */

export interface OrderCells {
  number: string
  placedAt: Date
  status: string
  source: string
  customer: string
  mobile: string
  email: string
  address: string
  city: string
  state: string
  pin: string
  items: { name: string; colourName: string; size: string; sku: string | null; quantity: number }[]
  subtotal: Paise
  discount: Paise
  discountLabel: string | null
  deliveryFee: Paise
  codFee: Paise
  total: Paise
  gst: Paise
  paymentMethod: string
  paymentStatus: string
  /** Paid through the payment provider's test mode: no money moved. */
  test: boolean
  /** What refunds have taken off the total: the total less this is the money kept. */
  refunded: Paise
  deliveryMethod: string
  courier: string | null
  awb: string | null
  deliveryDate: string
  deliveredAt: Date | null
}

export function ordersCsv(rows: readonly OrderCells[]): string {
  return csvFile([
    [
      'Order', 'Placed', 'Status', 'Source', 'Customer', 'Mobile', 'Email', 'Address', 'City', 'State', 'PIN code', 'Quantity', 'Items',
      'Subtotal', 'Discount', 'Discount name', 'Delivery fee', 'Cash on delivery fee', 'Total', 'GST included', 'Payment method', 'Payment status', 'Test payment', 'Refunded',
      'Delivery method', 'Courier', 'AWB', 'Delivery date', 'Delivered',
    ],
    ...rows.map((o) => [
      o.number, time(o.placedAt), o.status, o.source, o.customer, mobileCell(o.mobile), o.email, o.address, o.city, o.state, o.pin,
      o.items.reduce((t, i) => t + i.quantity, 0),
      o.items.map((i) => `${i.name}, ${i.colourName}, ${i.size === ONE_SIZE ? 'one size' : `size ${i.size}`}${i.sku ? ` (${i.sku})` : ''} × ${i.quantity}`).join('; '),
      rupeesCell(o.subtotal), rupeesCell(o.discount), o.discountLabel, rupeesCell(o.deliveryFee), rupeesCell(o.codFee), rupeesCell(o.total), rupeesCell(o.gst),
      o.paymentMethod, o.paymentStatus, o.test ? 'Yes' : '', rupeesCell(o.refunded),
      o.deliveryMethod, o.courier, o.awb, o.deliveryDate, time(o.deliveredAt),
    ]),
  ])
}

/* ───────────────────────── Returns ───────────────────────── */

export interface ReturnCells {
  number: string
  order: string
  requestedAt: Date
  status: string
  outcome: string
  customer: string
  mobile: string
  city: string
  /** One row of the file for each item. */
  items: { name: string; colourName: string; size: string; quantity: number; reason: string; comment: string | null; exchangeSize: string | null; paid: Paise }[]
  pickupDate: string | null
  refundAmount: Paise
  refundedAt: Date | null
}

/** A row for each item returned; the return's refund is on its first row, so a column of refunds adds up. */
export function returnsCsv(rows: readonly ReturnCells[]): string {
  return csvFile([
    ['Return', 'Order', 'Requested', 'Status', 'Outcome', 'Customer', 'Mobile', 'City', 'Item', 'Colour', 'Size', 'Quantity', 'Reason', 'Comment', 'Exchange size', 'Paid for the item', 'Pickup date', 'Refund amount', 'Refunded'],
    ...rows.flatMap((r) =>
      r.items.map((i, index) => [
        r.number, r.order, time(r.requestedAt), r.status, r.outcome, r.customer, mobileCell(r.mobile), r.city, i.name, i.colourName, i.size, i.quantity, i.reason, i.comment, i.exchangeSize,
        rupeesCell(i.paid), r.pickupDate, index === 0 ? rupeesCell(r.refundAmount) : '', index === 0 ? time(r.refundedAt) : '',
      ]),
    ),
  ])
}

/* ───────────────────────── Sales figures ───────────────────────── */

/** What was sold, a row for each size, in the order of the screen: most sold first. */
export function salesByProductCsv(products: readonly ProductSales[]): string {
  return csvFile([
    ['Product', 'Colour', 'Size', 'SKU', 'Sold', 'Returned', 'Amount', 'Stock now'],
    ...products.flatMap((product) => product.colours.flatMap((colour) => colour.sizes.map((size) => [product.name, colour.name, size.size, size.sku, size.sold, size.returned, rupeesCell(size.amount), size.stock]))),
  ])
}

/** Orders, sales and refunds, a row for each day or month, oldest first. */
export function salesByDateCsv(rows: readonly DatedTally[]): string {
  return csvFile([
    ['From', 'To', 'Orders', 'Items sold', 'Sales including GST', 'GST included', 'Sales excluding GST', 'Refunds paid', 'Sales less refunds'],
    ...rows.map((row) => [
      row.from, row.to, row.orders, row.items, rupeesCell(row.sales), rupeesCell(row.tax), rupeesCell(row.sales - row.tax), rupeesCell(row.refunds), rupeesCell(row.sales - row.refunds),
    ]),
  ])
}

/* ───────────────────────── GST for a month ───────────────────────── */

/** One row of a month's GST: a row of an invoice, or of a credit note against one. */
export interface GstRow {
  invoice: string
  invoiceDate: Date
  order: string
  customer: string
  gstin: string | null
  placeOfSupply: string
  /** HSN for goods, SAC for a fee. */
  code: string
  description: string
  /** Null on a credit note for part of the price, which counts no pieces. */
  quantity: number | null
  rate: number
  taxable: Paise
  cgst: Paise
  sgst: Paise
  igst: Paise
  total: Paise
}

/** A row of a credit note: its number, its date and why it was issued. */
export interface GstCreditRow extends GstRow {
  creditNote: string
  date: Date
  why: string
}

const HEADINGS = ['Order', 'Customer', 'Customer GSTIN', 'Place of supply', 'State code', 'HSN or SAC', 'Description', 'Quantity', 'GST rate (%)', 'Taxable value', 'CGST', 'SGST', 'IGST', 'Total']
const cells = (r: GstRow) => [
  r.order, r.customer, r.gstin, stateByCode(r.placeOfSupply)?.name ?? '', r.placeOfSupply, r.code, r.description, r.quantity, r.rate,
  rupeesCell(r.taxable), rupeesCell(r.cgst), rupeesCell(r.sgst), rupeesCell(r.igst), rupeesCell(r.total),
]

export function gstInvoicesCsv(rows: readonly GstRow[]): string {
  return csvFile([['Invoice number', 'Invoice date', ...HEADINGS], ...rows.map((r) => [r.invoice, istDateValue(r.invoiceDate), ...cells(r)])])
}

export function gstCreditNotesCsv(rows: readonly GstCreditRow[]): string {
  return csvFile([
    ['Credit note number', 'Credit note date', 'Reason', 'Invoice number', 'Invoice date', ...HEADINGS],
    ...rows.map((r) => [r.creditNote, istDateValue(r.date), r.why, r.invoice, istDateValue(r.invoiceDate), ...cells(r)]),
  ])
}

export interface GstTotals {
  taxable: Paise
  cgst: Paise
  sgst: Paise
  igst: Paise
  total: Paise
}

export function gstTotals(rows: readonly GstRow[]): GstTotals {
  const sum = (key: keyof GstTotals) => rows.reduce((t, r) => t + r[key], 0)
  return { taxable: sum('taxable'), cgst: sum('cgst'), sgst: sum('sgst'), igst: sum('igst'), total: sum('total') }
}

/** "2026-11" to its first instant in India and the next month's; null when it is not a month. */
export function monthWindow(month: string | undefined): { start: Date; end: Date } | null {
  const match = month?.match(/^(20\d{2})-(0[1-9]|1[0-2])$/)
  if (!match) return null
  const next = Number(match[2]) === 12 ? `${Number(match[1]) + 1}-01` : `${match[1]}-${String(Number(match[2]) + 1).padStart(2, '0')}`
  return { start: new Date(`${month}-01T00:00:00+05:30`), end: new Date(`${next}-01T00:00:00+05:30`) }
}

/** The last `count` months in India, this one first: "2026-11", "2026-10"… */
export function recentMonths(now: Date, count = 15): string[] {
  const [year = 0, month = 0] = istDateValue(now).split('-').map(Number)
  return Array.from({ length: count }, (_, i) => {
    const at = year * 12 + (month - 1) - i
    return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, '0')}`
  })
}

/** "November 2026" */
export function monthLabel(month: string): string {
  return formatFullDate(new Date(`${month}-15T12:00:00+05:30`)).replace(/^\d+ /, '')
}
