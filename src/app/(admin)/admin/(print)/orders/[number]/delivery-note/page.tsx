import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { Suspense } from 'react'
import { PrintButton } from '@/app/(print)/invoice/[number]/PrintButton'
import invoice from '@/app/(print)/invoice/[number]/invoice.module.css'
import { isOrderNumber } from '@/lib/ids'
import { isReplacement } from '@/lib/office-orders'
import { getOrderDetail } from '@/server/admin/orders'
import { requireStaff } from '@/server/admin/session'
import { Skeleton } from '@/ui/Skeleton'
import { DeliveryNoteSheet } from '../../../_papers/DeliveryNoteSheet'

type Params = Promise<{ number: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { number } = await params
  return { title: isOrderNumber(number) ? `Delivery note for order ${number}` : 'Delivery note' }
}

/**
 * /admin/orders/SF-0421/delivery-note: what goes in the parcel with a replacement, in place of a GST
 * invoice: the items and quantities, where they go and the order they replace, with no amounts.
 */
export default function DeliveryNotePage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<Skeleton lines={14} />}>
      <DeliveryNote params={params} />
    </Suspense>
  )
}

async function DeliveryNote({ params }: { params: Params }) {
  const { number } = await params
  await requireStaff('orders.view', `/admin/orders/${encodeURIComponent(number)}/delivery-note`)
  const detail = isOrderNumber(number) ? await getOrderDetail(number) : null
  if (!detail) notFound()
  const { order } = detail
  const back = `/admin/orders/${order.number}`
  if (!isReplacement(order)) redirect(back)
  return (
    <>
      <div className={invoice.toolbar}>
        <Link href={back} className={invoice.back}>
          Back to order {order.number}
        </Link>
        <PrintButton />
      </div>
      <DeliveryNoteSheet order={order} lines={detail.lines} replaces={detail.replaces?.number ?? null} />
    </>
  )
}
