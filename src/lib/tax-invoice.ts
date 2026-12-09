/**
 * The rows of a GST tax invoice, from an order's stored lines. Each line's tax was fixed when the
 * order was placed; here it is split into CGST and SGST (supply within the seller's state) or
 * shown as IGST (supply to another state), and the express delivery charge, a service taxed at
 * 18%, becomes a row of its own. The split is rounded line by line so the columns add up to the
 * order's own CGST and SGST.
 */

import type { Paise } from './money'

/** SAC for courier services, the express delivery charge. */
export const DELIVERY_SAC = '996812'
export const DELIVERY_GST_RATE = 18

export interface InvoiceLineInput {
  description: string
  /** "Loden, size S (UK 8)" */
  detail?: string
  hsn: string
  quantity: number
  /** GST-inclusive price of one piece. */
  unitPrice: Paise
  /** Value before tax for the whole line. */
  taxable: Paise
  tax: Paise
  gstRate: number
}

export interface InvoiceRow {
  description: string
  detail?: string
  /** HSN for goods, SAC for the delivery service. */
  code: string
  quantity: number
  /** Value before tax of one piece. */
  unitTaxable: Paise
  taxable: Paise
  rate: number
  cgst: Paise
  sgst: Paise
  igst: Paise
  /** Taxable value plus tax: what the customer paid for the row. */
  total: Paise
}

export interface InvoiceTotals {
  taxable: Paise
  cgst: Paise
  sgst: Paise
  igst: Paise
  tax: Paise
  total: Paise
}

export interface InvoiceInput {
  lines: readonly InvoiceLineInput[]
  /** GST-inclusive delivery charge (0 for standard delivery). */
  deliveryFee: Paise
  /** True when the place of supply is another state than the seller's. */
  interState: boolean
  /** The order's stored CGST, so the rows add up to it exactly. */
  cgst?: Paise
}

export function invoiceRows(input: InvoiceInput): { rows: InvoiceRow[]; totals: InvoiceTotals } {
  const items = input.lines.map((l) => ({
    description: l.description,
    detail: l.detail,
    code: l.hsn,
    quantity: l.quantity,
    taxable: l.taxable,
    tax: l.tax,
    rate: l.gstRate,
  }))
  if (input.deliveryFee > 0) {
    const taxable = Math.round((input.deliveryFee * 100) / (100 + DELIVERY_GST_RATE))
    items.push({
      description: 'Express delivery',
      detail: undefined,
      code: DELIVERY_SAC,
      quantity: 1,
      taxable,
      tax: input.deliveryFee - taxable,
      rate: DELIVERY_GST_RATE,
    })
  }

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
      quantity: i.quantity,
      unitTaxable: Math.round(i.taxable / i.quantity),
      taxable: i.taxable,
      rate: i.rate,
      cgst,
      sgst,
      igst: input.interState ? i.tax : 0,
      total: i.taxable + i.tax,
    }
  })
  const sum = (key: 'taxable' | 'cgst' | 'sgst' | 'igst' | 'total') => rows.reduce((t, r) => t + r[key], 0)
  const totals: InvoiceTotals = {
    taxable: sum('taxable'),
    cgst: sum('cgst'),
    sgst: sum('sgst'),
    igst: sum('igst'),
    tax: sum('cgst') + sum('sgst') + sum('igst'),
    total: sum('total'),
  }
  return { rows, totals }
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
