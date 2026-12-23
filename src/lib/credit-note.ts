/**
 * What a credit note takes off a GST invoice: an amount of money shared over the invoice's rows, with
 * the GST inside each part at that row's own rate, split as the invoice splits it. Pure; amounts in
 * paise, GST inclusive.
 *
 * Each part remembers the row it comes off (`row`), so the credit notes of an invoice never take more
 * off a row than it was worth, and one credited in full is credited to the last paisa of its tax.
 */

import type { Paise } from './money'
import { share } from './discounts'
import type { InvoiceRow } from './tax-invoice'

export interface CreditNoteRow extends InvoiceRow {
  /** The invoice's row it takes something off, counted from 0. */
  row: number
}

/** Items sent back on a row: how many, and what was paid for them. */
export interface CreditedPart {
  row: number
  amount: Paise
  /** How many pieces it is for; none when only part of the price is given back. */
  quantity?: number
}

const total = (values: readonly number[]) => values.reduce((t, v) => t + v, 0)

/** A refund of an invoiced order, as far as its credit note depends on it. */
export interface CreditableRefund {
  amount: Paise
  reason: string
  returnId: string | null
  status: 'pending' | 'processed'
  /** It gives back a payment that never paid for the order: a second one, or one that came too late. */
  duplicate: boolean
}

/**
 * What a refund just paid takes off its order's invoice, whichever of the order's refunds are paid
 * first and whatever else the customer paid by mistake. For a return: what was refunded for it. For a
 * second payment given back: nothing, as it never paid for the invoice. For any other: what the invoice
 * claims above the money kept for the order, so an item cancelled before dispatch, which left the
 * invoice then, takes nothing off again. Never more than is left of the invoice.
 */
export function creditForRefund(
  refund: CreditableRefund,
  /** `paid`: what the order's own payments took. `refunds`: every refund recorded, this one among them. */
  order: { total: Paise; credited: Paise; paid: Paise; refunds: readonly CreditableRefund[] },
): Paise {
  if (refund.duplicate) return 0
  const left = order.total - order.credited
  if (refund.returnId) return Math.max(0, Math.min(refund.amount, left))
  const given = order.refunds.filter((r) => !r.duplicate && (r.status === 'processed' || r.reason === 'items_cancelled'))
  const kept = order.paid - total(given.map((r) => r.amount))
  return Math.max(0, Math.min(refund.amount, left - kept))
}

/**
 * The rows of a credit note for `amount`. It goes first to the parts named (the items returned, the
 * fees paid back), less than their worth when the amount is lower; what is left over, or all of it
 * when no part is named, is shared over the rest of the invoice in proportion to what each row cost.
 */
export function creditNoteRows(input: {
  invoice: readonly InvoiceRow[]
  /** The rows of the credit notes issued for the invoice so far. */
  credited: readonly CreditNoteRow[]
  amount: Paise
  parts?: readonly CreditedPart[]
}): CreditNoteRow[] {
  const { invoice, credited, parts = [] } = input
  const left = invoice.map((row, index) => {
    const before = credited.filter((c) => c.row === index)
    const less = (key: 'total' | 'taxable' | 'cgst' | 'sgst' | 'igst' | 'quantity') => row[key] - total(before.map((c) => c[key]))
    return { total: less('total'), taxable: less('taxable'), cgst: less('cgst'), sgst: less('sgst'), igst: less('igst'), quantity: less('quantity') }
  })
  const wanted = invoice.map((_, index) => Math.min(left[index]!.total, total(parts.filter((p) => p.row === index).map((p) => p.amount))))
  const amount = Math.min(input.amount, total(left.map((l) => l.total)))
  const amounts = amount <= total(wanted) ? share(amount, wanted) : wanted.slice()
  const over = share(
    amount - total(amounts),
    left.map((l, index) => l.total - amounts[index]!),
  )
  return invoice.flatMap((row, index) => {
    const value = amounts[index]! + over[index]!
    if (value <= 0) return []
    const rest = left[index]!
    const whole = value === rest.total
    const tax = whole ? rest.total - rest.taxable : Math.round((value * row.rate) / (100 + row.rate))
    const cgst = whole ? rest.cgst : row.igst ? 0 : Math.floor(tax / 2)
    const sgst = whole ? rest.sgst : row.igst ? 0 : tax - cgst
    const pieces = total(parts.filter((p) => p.row === index).map((p) => p.quantity ?? 0))
    // Pieces are counted only when they come back, or when the whole of what is left is credited.
    const quantity = Math.min(rest.quantity, pieces || (whole ? rest.quantity : 0))
    return [
      {
        row: index,
        description: row.description,
        ...(row.detail ? { detail: row.detail } : {}),
        code: row.code,
        codeKind: row.codeKind,
        quantity,
        unitTaxable: Math.round((value - tax) / (quantity || 1)),
        discount: 0,
        taxable: value - tax,
        rate: row.rate,
        cgst,
        sgst,
        igst: whole ? rest.igst : row.igst ? tax : 0,
        total: value,
      },
    ]
  })
}
