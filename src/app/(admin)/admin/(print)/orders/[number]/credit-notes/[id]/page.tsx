import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { isOrderNumber } from '@/lib/ids'
import { getOrderDetail } from '@/server/admin/orders'
import { requireStaff } from '@/server/admin/session'
import { Skeleton } from '@/ui/Skeleton'
import { TaxInvoice } from '@/app/(print)/invoice/[number]/TaxInvoice'

type Params = Promise<{ number: string; id: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { number } = await params
  return { title: isOrderNumber(number) ? `Credit note for order ${number}` : 'Credit note' }
}

/** /admin/orders/SF-0421/credit-notes/12: a credit note against the order's invoice, as the customer sees it. */
export default function OfficeCreditNotePage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<Skeleton lines={14} />}>
      <OfficeCreditNote params={params} />
    </Suspense>
  )
}

async function OfficeCreditNote({ params }: { params: Params }) {
  const { number, id } = await params
  await requireStaff('orders.view', `/admin/orders/${encodeURIComponent(number)}/credit-notes/${encodeURIComponent(id)}`)
  const detail = isOrderNumber(number) ? await getOrderDetail(number) : null
  const credit = detail?.creditNotes.find((note) => String(note.id) === id)
  if (!detail || !credit) notFound()
  return <TaxInvoice order={{ ...detail.order, lines: detail.lines, payments: detail.payments }} credit={credit} back={`/admin/orders/${detail.order.number}`} />
}
