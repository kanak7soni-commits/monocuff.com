import { gstCreditNotesCsv, gstInvoicesCsv } from '@/lib/office-downloads'
import { recordAction } from '@/server/admin/audit'
import { staffDownload } from '@/server/admin/download'
import { gstForMonth } from '@/server/admin/gst'
import { db } from '@/server/db/client'

/**
 * GET /admin/orders/gst/export?month=2026-11 (&part=credit-notes): the tax invoices dated in a month,
 * or its credit notes, for the accountant. Managers and owners (orders.export); each download is in
 * the audit log, as the file holds customers' names.
 */
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams
  const month = params.get('month') ?? ''
  const part = params.get('part') === 'credit-notes' ? 'credit-notes' : 'invoices'
  return staffDownload('orders.export', async (staff) => {
    const figures = await gstForMonth(month)
    const csv = part === 'credit-notes' ? gstCreditNotesCsv(figures?.creditRows ?? []) : gstInvoicesCsv(figures?.invoices ?? [])
    if (figures) await recordAction(db, staff, 'order.gst_exported', 'order', 'gst', { month, part })
    return { name: `gst-${part}-${figures ? month : 'none'}.csv`, csv }
  })
}
