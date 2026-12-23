import 'server-only'

import { and, asc, eq, sql } from 'drizzle-orm'
import { itemsOfRefund } from '@/lib/admin-orders'
import { creditForRefund, creditNoteRows, type CreditedPart, type CreditNoteRow } from '@/lib/credit-note'
import { documentNumber, financialYear } from '@/lib/invoice'
import type { Paise } from '@/lib/money'
import { isReplacement } from '@/lib/office-orders'
import { REFUND_DUE } from '@/lib/refunds'
import { orderInvoice } from '@/lib/tax-invoice'
import { CREDIT_NOTE_PREFIX, type ContactSettings } from '@/lib/site/settings'
import { db, type Tx } from './db/client'
import { creditNotes, documentCounters, orderLines, orders, payments, refunds, returnLines, type InvoiceDetails } from './db/schema'
import { getSettings } from './site'

/**
 * The numbers of the GST invoices and credit notes, given here and nowhere else.
 *
 * An invoice is issued once, when the order is packed (`issueInvoice`), and a credit note for what a
 * refund or a cancellation takes off an invoice already issued (`creditRefund`, `creditCancelled`).
 * Each series has one counter for a financial year (`document_counters`), locked while the next
 * number is taken, inside the caller's transaction: a number is never used twice, and one taken by a
 * transaction that fails is given to the next. The owner sets the invoices' prefix (Settings, Contact
 * and legal) and may set the next number to any that is above the last one used (`setNextInvoiceNumber`).
 */

type Kind = (typeof documentCounters.$inferSelect)['kind']
type OrderRow = typeof orders.$inferSelect
export type CreditNote = typeof creditNotes.$inferSelect

/** The next number of a series in the financial year of `at`. */
async function nextNumber(tx: Tx, kind: Kind, prefix: string, at: Date): Promise<string> {
  const year = financialYear(at)
  const [counter] = await tx
    .insert(documentCounters)
    .values({ kind, year, last: 1 })
    .onConflictDoUpdate({ target: [documentCounters.kind, documentCounters.year], set: { last: sql`${documentCounters.last} + 1` } })
    .returning({ last: documentCounters.last })
  return documentNumber(prefix, year, counter!.last)
}

/** The lines the owner adds to the invoice, without those left empty. */
function detailsOf({ invoice }: Pick<ContactSettings, 'invoice'>): InvoiceDetails {
  const { pan, note, signatory } = invoice
  return { ...(pan ? { pan } : {}), ...(note ? { note } : {}), ...(signatory ? { signatory } : {}) }
}

/**
 * Gives an order its GST invoice: the next number of the year, today's date and the lines set in
 * Settings, Contact and legal. Called when it is packed (or handed over at a stall), in that
 * transaction; an order that has an invoice keeps it, so calling again is safe. Returns the number;
 * null for a replacement, which is free and has a delivery note instead.
 */
export async function issueInvoice(tx: Tx, orderId: string, now = new Date()): Promise<string | null> {
  const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for('update')
  if (!order) throw new Error(`No order ${orderId} to invoice`)
  if (isReplacement(order)) return null
  if (order.invoiceNumber) return order.invoiceNumber
  const { contact } = await getSettings()
  const number = await nextNumber(tx, 'invoice', contact.invoice.prefix, now)
  await tx.update(orders).set({ invoiceNumber: number, invoicedAt: now, invoiceDetails: detailsOf(contact) }).where(eq(orders.id, orderId))
  // Money already given back for reasons that left the order as it was comes off the invoice at once.
  const paidBack = await tx
    .select()
    .from(refunds)
    .where(and(eq(refunds.orderId, orderId), eq(refunds.status, 'processed')))
    .orderBy(asc(refunds.createdAt))
  for (const refund of paidBack) await creditRefund(tx, orderId, refund, now)
  return number
}

/** The invoice of an order that left before invoices were numbered at packing, given when it is first opened. */
export async function issueMissingInvoice(orderId: string): Promise<void> {
  await db.transaction((tx) => issueInvoice(tx, orderId))
}

/* ───────────────────────── Credit notes ───────────────────────── */

/** An order's credit notes, oldest first. */
export async function creditNotesOf(orderId: string, tx: Tx | typeof db = db): Promise<CreditNote[]> {
  return tx.select().from(creditNotes).where(eq(creditNotes.orderId, orderId)).orderBy(asc(creditNotes.id))
}

async function issueCreditNote(
  tx: Tx,
  order: OrderRow,
  input: { amount: Paise; reason: string; refundId?: string | null; returnId?: string | null; parts?: (rowOf: (orderLineId: number) => number, lines: number) => CreditedPart[] },
  now: Date,
): Promise<string | null> {
  const lines = await tx.select().from(orderLines).where(eq(orderLines.orderId, order.id)).orderBy(asc(orderLines.id))
  const issued = await creditNotesOf(order.id, tx)
  const { rows: invoice } = orderInvoice(order, lines)
  const rows = creditNoteRows({
    invoice,
    credited: issued.flatMap((note) => note.rows),
    amount: input.amount,
    parts: input.parts?.((id) => lines.findIndex((l) => l.id === id), lines.length),
  })
  const sum = (key: 'total' | 'taxable' | 'cgst' | 'sgst' | 'igst') => rows.reduce((t: number, r: CreditNoteRow) => t + r[key], 0)
  if (sum('total') <= 0) return null
  const number = await nextNumber(tx, 'credit_note', CREDIT_NOTE_PREFIX, now)
  await tx.insert(creditNotes).values({
    number,
    orderId: order.id,
    refundId: input.refundId ?? null,
    returnId: input.returnId ?? null,
    reason: input.reason,
    rows,
    amount: sum('total'),
    taxable: sum('taxable'),
    cgst: sum('cgst'),
    sgst: sum('sgst'),
    igst: sum('igst'),
    details: detailsOf((await getSettings()).contact),
    issuedAt: now,
  })
  return number
}

/**
 * The credit note for a refund just paid on an invoiced order, linked to it: for the items a return
 * brought back and the fees given back with them, or over the whole invoice for any other refund.
 * How much is `creditForRefund`'s to say (src/lib/credit-note.ts): a second payment given back, a
 * cancelled item, or an order credited in full when it was cancelled, needs none (null).
 */
export async function creditRefund(tx: Tx, orderId: string, refund: typeof refunds.$inferSelect, now = new Date()): Promise<string | null> {
  const [order] = await tx.select().from(orders).where(eq(orders.id, orderId))
  if (!order?.invoiceNumber) return null
  const taken = await tx
    .select({ id: payments.id, amount: payments.amount, events: payments.events })
    .from(payments)
    .where(and(eq(payments.orderId, orderId), sql`(${payments.status} = 'captured' or ${payments.events} @> '[{"type":"captured"}]'::jsonb)`))
  const seconds = taken.filter((p) => p.events.some((e) => e.type === REFUND_DUE)).map((p) => p.id)
  const creditable = (r: typeof refund) => ({ ...r, duplicate: !r.returnId && (r.reason === 'duplicate_payment' || seconds.includes(r.paymentId ?? '')) })
  const amount = creditForRefund(creditable(refund), {
    total: order.total,
    credited: (await creditNotesOf(orderId, tx)).reduce((t, note) => t + note.amount, 0),
    paid: taken.filter((p) => !seconds.includes(p.id)).reduce((t, p) => t + p.amount, 0),
    refunds: (await tx.select().from(refunds).where(eq(refunds.orderId, orderId))).map(creditable),
  })
  if (!amount) return null
  const returned = refund.returnId ? itemsOfRefund(await tx.select().from(returnLines).where(eq(returnLines.returnId, refund.returnId)).orderBy(asc(returnLines.id)), refund.id) : []
  return issueCreditNote(
    tx,
    order,
    {
      amount,
      reason: refund.reason,
      refundId: refund.id,
      returnId: refund.returnId,
      parts: (rowOf, lines) => [
        ...returned.map((l) => ({ row: rowOf(l.orderLineId), amount: l.paid, quantity: l.receivedQuantity ?? l.quantity })),
        // The fees' rows follow the items': the delivery fee first, when one was charged (orderFees).
        ...(refund.deliveryFee && order.deliveryFee ? [{ row: lines, amount: refund.deliveryFee }] : []),
        ...(refund.codFee && order.codFee ? [{ row: lines + (order.deliveryFee ? 1 : 0), amount: refund.codFee }] : []),
      ],
    },
    now,
  )
}

/** The credit note for an order cancelled after its invoice was issued: all that is left of it, whether or not it was paid. */
export async function creditCancelled(tx: Tx, orderId: string, refundId: string | null, now = new Date()): Promise<string | null> {
  const [order] = await tx.select().from(orders).where(eq(orders.id, orderId))
  if (!order?.invoiceNumber) return null
  return issueCreditNote(tx, order, { amount: order.total, reason: 'cancelled', refundId }, now)
}

/* ───────────────────────── The next number ───────────────────────── */

export interface InvoiceCounter {
  /** The financial year now: "2026-27". */
  year: string
  /** The number before the next one (0 for none). */
  last: number
  /** The highest number an invoice of the year has (0 for none): below `last` once the owner has moved the next number on. */
  used: number
}

const thisYears = (year: string) => and(eq(documentCounters.kind, 'invoice'), eq(documentCounters.year, year))

/** The highest number given to an invoice of a financial year, whatever its prefix (`documentNumber`, src/lib/invoice.ts). */
async function highestUsed(year: string, tx: Tx | typeof db): Promise<number> {
  const part = (n: number) => sql`split_part(${orders.invoiceNumber}, '/', ${sql.raw(String(n))})`
  const [row] = await tx
    .select({ used: sql<number | null>`max(${part(3)}::int)` })
    .from(orders)
    .where(sql`${part(2)} in (${year}, ${year.slice(2)})`)
  return row?.used ?? 0
}

/** Where the invoices' numbers stand this financial year. */
export async function invoiceCounter(now = new Date(), tx: Tx | typeof db = db): Promise<InvoiceCounter> {
  const year = financialYear(now)
  const [[counter], used] = await Promise.all([tx.select({ last: documentCounters.last }).from(documentCounters).where(thisYears(year)), highestUsed(year, tx)])
  return { year, last: counter?.last ?? 0, used }
}

/** The same under the counter's lock, which every invoice waits for: nothing is numbered until the caller has finished. */
export async function lockInvoiceCounter(tx: Tx, now = new Date()): Promise<InvoiceCounter> {
  const year = financialYear(now)
  await tx.insert(documentCounters).values({ kind: 'invoice', year, last: 0 }).onConflictDoNothing()
  const [counter] = await tx.select({ last: documentCounters.last }).from(documentCounters).where(thisYears(year)).for('update')
  return { year, last: counter!.last, used: await highestUsed(year, tx) }
}

/**
 * Sets the invoices' next number of this year: on, as when invoices were issued elsewhere before, or
 * back, when it was moved too far. The caller holds the counter (`lockInvoiceCounter`) and has checked that
 * `next` is above every number used.
 */
export async function setNextInvoiceNumber(tx: Tx, year: string, next: number): Promise<void> {
  await tx.update(documentCounters).set({ last: next - 1 }).where(thisYears(year))
}
