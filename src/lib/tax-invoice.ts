/**
 * The rows of a GST tax invoice, from an order's stored lines and fees. Each line's tax was fixed
 * when the order was placed, and so were the fees' (src/lib/pricing.ts): the delivery fee and the
 * cash on delivery fee are rows of their own, each with its taxable value, rate and GST, taxed at the
 * goods' rate (STITCHFORD.md §5; orders placed before then: an express charge at 18%). Here the tax is
 * split into CGST and SGST (supply within the seller's state) or shown as IGST (supply to another
 * state). The split is rounded row by row so the columns add up to the order's own CGST and SGST,
 * and the rows add up to the order's total.
 */

import { isInterState, orderSeller, type SellerSnapshot } from './invoice'
import type { Paise } from './money'

/**
 * SAC for courier services, written on the fee rows. The fees are taxed with the goods, at their
 * rate; which code an accountant wants on them is to be confirmed (DESIGN.md §17).
 */
export const DELIVERY_SAC = '996812'

export interface InvoiceLineInput {
  description: string
  /** "Oxford cotton, Sky, size M (40)" */
  detail?: string
  hsn: string
  quantity: number
  /** GST-inclusive price of one piece, before any discount. */
  unitPrice: Paise
  /** The line's share of the order's discount, GST inclusive (STITCHFORD.md §6). */
  discount?: Paise
  /** Value before tax for the whole line, after its discount. */
  taxable: Paise
  tax: Paise
  gstRate: number
}

export interface InvoiceRow {
  description: string
  detail?: string
  /** HSN for goods, SAC for a fee. */
  code: string
  codeKind: 'HSN' | 'SAC'
  quantity: number
  /** Value before tax of one piece, before any discount. */
  unitTaxable: Paise
  /** Taken off before tax, so unit value × quantity less this is the taxable value; 0 without a discount. */
  discount: Paise
  taxable: Paise
  rate: number
  cgst: Paise
  sgst: Paise
  igst: Paise
  /** Taxable value plus tax: what the customer paid for the row. */
  total: Paise
}

export interface InvoiceTotals {
  /** The rows' discounts, before tax. */
  discount: Paise
  taxable: Paise
  cgst: Paise
  sgst: Paise
  igst: Paise
  tax: Paise
  total: Paise
}

/** A fee as the order keeps it: what was charged (GST inclusive), its value before tax, its GST and rate. */
export interface InvoiceFee {
  /** "Delivery", "Express delivery", "Cash on delivery fee" */
  description: string
  amount: Paise
  taxable: Paise
  tax: Paise
  rate: number
}

export interface InvoiceInput {
  lines: readonly InvoiceLineInput[]
  /** The order's fees (`orderFees`): none when delivery was free and it was paid online. */
  fees: readonly InvoiceFee[]
  /** True when the place of supply is another state than the seller's. */
  interState: boolean
  /** The order's stored CGST, so the rows add up to it exactly. */
  cgst?: Paise
}

/** The fees an order was charged, as stored when it was placed: each fee above zero, delivery first. */
export function orderFees(order: {
  deliveryMethod: 'standard' | 'express'
  deliveryFee: Paise
  deliveryFeeTax: Paise
  codFee: Paise
  codFeeTax: Paise
  feeGstRate: number
}): InvoiceFee[] {
  const fees: InvoiceFee[] = []
  if (order.deliveryFee > 0) {
    fees.push({
      description: order.deliveryMethod === 'express' ? 'Express delivery' : 'Delivery',
      amount: order.deliveryFee,
      taxable: order.deliveryFee - order.deliveryFeeTax,
      tax: order.deliveryFeeTax,
      rate: order.feeGstRate,
    })
  }
  if (order.codFee > 0) {
    fees.push({ description: 'Cash on delivery fee', amount: order.codFee, taxable: order.codFee - order.codFeeTax, tax: order.codFeeTax, rate: order.feeGstRate })
  }
  return fees
}

export function invoiceRows(input: InvoiceInput): { rows: InvoiceRow[]; totals: InvoiceTotals } {
  const items = [
    ...input.lines.map((l) => ({
      description: l.description,
      detail: l.detail,
      code: l.hsn,
      codeKind: 'HSN' as const,
      quantity: l.quantity,
      // What one was worth before the discount and tax, at the line's rate.
      unitTaxable: l.discount ? Math.round((l.unitPrice * 100) / (100 + l.gstRate)) : Math.round(l.taxable / l.quantity),
      discounted: Boolean(l.discount),
      taxable: l.taxable,
      tax: l.tax,
      rate: l.gstRate,
    })),
    ...input.fees.map((f) => ({
      description: f.description,
      detail: undefined,
      code: DELIVERY_SAC,
      codeKind: 'SAC' as const,
      quantity: 1,
      unitTaxable: f.taxable,
      discounted: false,
      taxable: f.taxable,
      tax: f.tax,
      rate: f.rate,
    })),
  ]

  const halves = items.map((i) => Math.floor(i.tax / 2))
  if (!input.interState && input.cgst !== undefined) {
    // Each odd paisa goes to SGST first; hand back enough of them to CGST to match the order.
    let short = input.cgst - halves.reduce((t, h) => t + h, 0)
    const odd = items.map((i, n) => (i.tax % 2 === 1 ? n : -1)).filter((n) => n >= 0)
    if (short > 0 && short <= odd.length) {
      for (const n of odd) {
        if (short === 0) break
        halves[n]! += 1
        short -= 1
      }
    }
  }

  const rows: InvoiceRow[] = items.map((i, n) => {
    const cgst = input.interState ? 0 : halves[n]!
    const sgst = input.interState ? 0 : i.tax - cgst
    return {
      description: i.description,
      ...(i.detail ? { detail: i.detail } : {}),
      code: i.code,
      codeKind: i.codeKind,
      quantity: i.quantity,
      unitTaxable: i.unitTaxable,
      discount: i.discounted ? i.unitTaxable * i.quantity - i.taxable : 0,
      taxable: i.taxable,
      rate: i.rate,
      cgst,
      sgst,
      igst: input.interState ? i.tax : 0,
      total: i.taxable + i.tax,
    }
  })
  const sum = (key: 'discount' | 'taxable' | 'cgst' | 'sgst' | 'igst' | 'total') => rows.reduce((t, r) => t + r[key], 0)
  const totals: InvoiceTotals = {
    discount: sum('discount'),
    taxable: sum('taxable'),
    cgst: sum('cgst'),
    sgst: sum('sgst'),
    igst: sum('igst'),
    tax: sum('cgst') + sum('sgst') + sum('igst'),
    total: sum('total'),
  }
  return { rows, totals }
}

/** An order's own columns its invoice is drawn from. */
export type InvoicedOrder = Parameters<typeof orderFees>[0] & {
  placeOfSupply: string
  seller: SellerSnapshot | null
  cgst: Paise
  sgst: Paise
  igst: Paise
}

/** An order's line as its invoice names it. */
export interface InvoicedLine extends Omit<InvoiceLineInput, 'description' | 'detail'> {
  name: string
  fabricLine: string
  colourName: string
  sizeLabel: string
}

/** The rows of an order's GST invoice, as printed, emailed, credited and downloaded: its lines in the order they were bought, then its fees. */
export function orderInvoice(order: InvoicedOrder, lines: readonly InvoicedLine[]) {
  const seller = orderSeller(order)
  const interState = isInterState(order, seller)
  const { rows, totals } = invoiceRows({
    lines: lines.map((l) => ({
      ...l,
      description: l.name,
      detail: `${l.fabricLine.replace(/^in /, '')}, ${l.colourName}, ${l.sizeLabel.charAt(0).toLowerCase()}${l.sizeLabel.slice(1)}`,
    })),
    fees: orderFees(order),
    interState,
    cgst: order.cgst,
  })
  return { seller, interState, rows, totals }
}

/** "9%" for CGST on an 18% line; "2.5%" on a 5% line. */
export function halfRate(rate: number): string {
  const half = rate / 2
  return `${Number.isInteger(half) ? half : half.toFixed(1)}%`
}

const twoPlaces = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/**
 * An amount on the tax invoice, always to the paisa so the columns read alike: "₹10,847.46",
 * "₹12,800.00". Everywhere else in the shop whole rupees drop the paise (`formatINR`).
 */
export function formatInvoiceAmount(amount: Paise): string {
  if (!Number.isSafeInteger(amount)) throw new Error(`Amount must be a whole number of paise, got ${amount}`)
  return `${amount < 0 ? '−' : ''}₹${twoPlaces.format(Math.abs(amount) / 100)}`
}
