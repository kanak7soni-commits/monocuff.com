import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { isOrderNumber } from '@/lib/ids'
import { isDispatched } from '@/lib/order-status'
import { getOrderDetail } from '@/server/admin/orders'
import { requireStaff } from '@/server/admin/session'
import { Skeleton } from '@/ui/Skeleton'
import { TaxInvoice } from '@/app/(print)/invoice/[number]/TaxInvoice'
import styles from '../../../print.module.css'

type Params = Promise<{ number: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { number } = await params
  return { title: isOrderNumber(number) ? `Tax invoice for order ${number}` : 'Tax invoice' }
}

/**
 * /admin/orders/SF-0421/invoice: the order's GST tax invoice, exactly as the customer's
 * (/invoice/SF-0421), for staff to view, print or send again. Issued once the order has left.
 */
export default function OfficeInvoicePage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<Skeleton lines={14} />}>
      <OfficeInvoice params={params} />
    </Suspense>
  )
}

async function OfficeInvoice({ params }: { params: Params }) {
  const { number } = await params
  await requireStaff('orders.view', `/admin/orders/${encodeURIComponent(number)}/invoice`)
  const detail = isOrderNumber(number) ? await getOrderDetail(number) : null
  if (!detail) notFound()
  const back = `/admin/orders/${detail.order.number}`
  if (!isDispatched(detail.order.status)) {
    return (
      <div className={styles.notReady}>
        <h1>Invoice not available</h1>
        <p>
          {detail.order.status === 'cancelled'
            ? `Order ${detail.order.number} was cancelled, so no tax invoice was issued.`
            : `The GST tax invoice for order ${detail.order.number} is issued when the order is marked as dispatched.`}
        </p>
        <Link href={back}>Back to order {detail.order.number}</Link>
      </div>
    )
  }
  return <TaxInvoice order={{ ...detail.order, lines: detail.lines, payments: detail.payments }} back={back} />
}
