import type { Metadata } from 'next'
import { Suspense } from 'react'
import { InvoiceSheet } from '@/app/(print)/invoice/[number]/TaxInvoice'
import { countLabel } from '@/lib/admin-format'
import type { SearchParamsRecord } from '@/lib/admin-query'
import { NO_INVOICE, noInvoiceReason, type NoInvoice } from '@/lib/office-papers'
import { isReplacement, numbersFrom } from '@/lib/office-orders'
import { orderInvoices } from '@/server/admin/order-papers'
import { requireStaff } from '@/server/admin/session'
import { Skeleton } from '@/ui/Skeleton'
import { LeftOut, NothingToPrint, PaperBar } from '../../_papers'
import { DeliveryNoteSheet } from '../../_papers/DeliveryNoteSheet'

export const metadata: Metadata = { title: 'GST invoices' }

/**
 * /admin/orders/invoices?orders=SF-0419,SF-0421: the GST invoices of several orders, each on a sheet
 * of its own, exactly as /admin/orders/SF-0419/invoice prints it; a replacement prints its delivery
 * note. An order without an invoice is named with the reason.
 */
export default function InvoicesPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <Suspense fallback={<Skeleton lines={14} />}>
      <Invoices searchParams={searchParams} />
    </Suspense>
  )
}

async function Invoices({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  await requireStaff('orders.view', '/admin/orders')
  const numbers = numbersFrom((await searchParams).orders) ?? []
  const { papers, leftOut } = await orderInvoices(numbers)
  const notes = papers.filter((p) => isReplacement(p.order)).length
  const invoices = papers.length - notes
  const what = [invoices ? countLabel(invoices, 'GST invoice') : null, notes ? countLabel(notes, 'delivery note') : null].filter(Boolean).join(' and ')
  return (
    <>
      <PaperBar numbers={numbers} what={what} printable={papers.length > 0} />
      {(Object.keys(NO_INVOICE) as NoInvoice[]).map((why) => (
        <LeftOut key={why} numbers={leftOut.filter((o) => noInvoiceReason(o.status) === why).map((o) => o.number)} why={NO_INVOICE[why]} />
      ))}
      {papers.length ? (
        papers.map((paper) =>
          isReplacement(paper.order) ? (
            <DeliveryNoteSheet key={paper.order.id} order={paper.order} lines={paper.lines} replaces={paper.replaces} />
          ) : (
            <InvoiceSheet key={paper.order.id} order={{ ...paper.order, lines: paper.lines, payments: paper.payments }} />
          ),
        )
      ) : (
        <NothingToPrint title="No GST invoices">Tick the orders on the Orders list, then choose GST invoices.</NothingToPrint>
      )}
    </>
  )
}
