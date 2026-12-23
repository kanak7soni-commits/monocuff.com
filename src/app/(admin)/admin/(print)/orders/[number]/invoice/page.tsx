import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { Suspense } from 'react'
import { isOrderNumber } from '@/lib/ids'
import { hasInvoice, isReplacement } from '@/lib/office-orders'
import { getOrderDetail } from '@/server/admin/orders'
import { requireStaff } from '@/server/admin/session'
import { issueMissingInvoice } from '@/server/invoices'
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
 * (/invoice/SF-0421), for staff to view and to print: from Packed, when it is issued, so it can go in
 * the parcel. A replacement has a delivery note instead.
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
  const { order } = detail
  if (isReplacement(order)) redirect(`${back}/delivery-note`)
  if (!hasInvoice(order)) {
    return (
      <div className={styles.notReady}>
        <h1>Invoice not available</h1>
        <p>
          {detail.order.status === 'cancelled'
            ? `Order ${detail.order.number} was cancelled, so no tax invoice was issued.`
            : `The GST tax invoice for order ${detail.order.number} is issued when the order is marked as packed.`}
        </p>
        <Link href={back}>Back to order {detail.order.number}</Link>
      </div>
    )
  }
  if (!order.invoiceNumber) {
    await issueMissingInvoice(order.id)
    redirect(`/admin/orders/${order.number}/invoice`)
  }
  return <TaxInvoice order={{ ...order, lines: detail.lines, payments: detail.payments }} back={back} />
}
