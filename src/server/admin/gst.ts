import 'server-only'

import { and, asc, eq, gte, inArray, isNotNull, lt } from 'drizzle-orm'
import { refundReasonLabel } from '@/lib/admin-orders'
import { monthWindow, type GstCreditRow, type GstRow } from '@/lib/office-downloads'
import { grouped } from '@/lib/office-orders'
import { orderInvoice, type InvoiceRow } from '@/lib/tax-invoice'
import { db } from '../db/client'
import { creditNotes, orderLines, orders, payments } from '../db/schema'
import { isTestPaid } from './order-export'

/*
 * GST for a month, for the accountant: each row of the tax invoices dated in it, and of the credit
 * notes, whichever month their invoice is from. The numbers, dates and figures are those printed on
 * them (src/server/invoices.ts), never worked out again. Left out: orders paid in the payment
 * provider's test mode, as no money was received. A replacement has no invoice.
 */

type OrderRow = typeof orders.$inferSelect

export interface GstMonth {
  invoices: GstRow[]
  /** How many invoices they are. */
  count: number
  creditRows: GstCreditRow[]
  /** How many credit notes they are. */
  creditNotes: number
  /** Orders with an invoice or a credit note in the month, left out because they were paid in test mode. */
  testOrders: number
}

/** A row of an order's invoice, or of a credit note against it, with what the invoice says of the sale. */
function gstRow(order: OrderRow, row: InvoiceRow): GstRow {
  return {
    invoice: order.invoiceNumber!,
    invoiceDate: order.invoicedAt!,
    order: order.number,
    customer: (order.billingAddress ?? order.shippingAddress).fullName,
    gstin: order.gstin,
    placeOfSupply: order.placeOfSupply,
    code: row.code,
    description: row.detail ? `${row.description}, ${row.detail}` : row.description,
    quantity: row.quantity || null,
    rate: row.rate,
    taxable: row.taxable,
    cgst: row.cgst,
    sgst: row.sgst,
    igst: row.igst,
    total: row.total,
  }
}

/** The month's figures ("2026-11"); null when it is not a month. */
export async function gstForMonth(month: string): Promise<GstMonth | null> {
  const window = monthWindow(month)
  if (!window) return null
  const [invoiced, credited] = await Promise.all([
    db
      .select()
      .from(orders)
      .where(and(isNotNull(orders.invoiceNumber), gte(orders.invoicedAt, window.start), lt(orders.invoicedAt, window.end)))
      .orderBy(asc(orders.invoicedAt), asc(orders.invoiceNumber)),
    db
      .select({ note: creditNotes, order: orders })
      .from(creditNotes)
      .innerJoin(orders, eq(orders.id, creditNotes.orderId))
      .where(and(gte(creditNotes.issuedAt, window.start), lt(creditNotes.issuedAt, window.end)))
      .orderBy(asc(creditNotes.id)),
  ])
  const ids = [...new Set([...invoiced.map((o) => o.id), ...credited.map((c) => c.order.id)])]
  const [lines, paid] = ids.length
    ? await Promise.all([
        db.select().from(orderLines).where(inArray(orderLines.orderId, ids)).orderBy(asc(orderLines.id)),
        db.select().from(payments).where(inArray(payments.orderId, ids)),
      ])
    : [[], []]
  const linesOf = grouped(lines, (l) => l.orderId)
  const paymentsOf = grouped(paid, (p) => p.orderId)
  const test = new Set(ids.filter((id) => isTestPaid(paymentsOf.get(id) ?? [])))
  const real = invoiced.filter((o) => !test.has(o.id))
  const notes = credited.filter((c) => !test.has(c.order.id))
  return {
    invoices: real.flatMap((o) => orderInvoice(o, linesOf.get(o.id) ?? []).rows.map((row) => gstRow(o, row))),
    count: real.length,
    creditRows: notes.flatMap(({ note, order }) => note.rows.map((row) => ({ ...gstRow(order, row), creditNote: note.number, date: note.issuedAt, why: refundReasonLabel(note.reason) }))),
    creditNotes: notes.length,
    testOrders: test.size,
  }
}
