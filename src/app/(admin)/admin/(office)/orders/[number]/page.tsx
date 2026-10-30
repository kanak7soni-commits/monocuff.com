import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { formatStamp } from '@/lib/admin-format'
import { inSentence } from '@/lib/admin-orders'
import { isOrderNumber } from '@/lib/ids'
import { getOrderDetail } from '@/server/admin/orders'
import { messagesAbout } from '@/server/admin/messages'
import { requireStaff } from '@/server/admin/session'
import { Chip, StatusChip } from '@/ui/admin/StatusChip'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Skeleton } from '@/ui/Skeleton'
import { CustomerSection, DeliverySection, HistorySection, ItemsSection, MessagesSection, NotesSection, OrderActions, PaymentSection, ReturnsSection } from './parts'
import styles from './order.module.css'

type Params = Promise<{ number: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { number } = await params
  return { title: isOrderNumber(number) ? `Order ${number}` : 'Order' }
}

/**
 * /admin/orders/TN-0421: one order. The next step is the page's one primary action (Mark packed,
 * Mark shipped, Add tracking update, Mark delivered); cancelling and refunding are offered to
 * managers and owners. Below: the items with HSN and GST, the delivery and its tracking as the
 * customer sees it, payments with their events and refunds, returns, the customer and addresses,
 * the messages the customer was sent, internal notes and the audit trail.
 */
export default function OrderPage({ params }: { params: Params }) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Order" breadcrumbs={[{ label: 'Orders', href: '/admin/orders' }, { label: 'Order' }]} />
          <Skeleton lines={12} />
        </>
      }
    >
      <OrderOffice params={params} />
    </Suspense>
  )
}

async function OrderOffice({ params }: { params: Params }) {
  const { number } = await params
  const staff = await requireStaff('orders.view', `/admin/orders/${encodeURIComponent(number)}`)
  const detail = isOrderNumber(number) ? await getOrderDetail(number) : null
  if (!detail) notFound()
  const { order, money } = detail
  const messages = await messagesAbout(order.number, [order.email, order.mobile])
  const now = new Date()
  const placed = order.placedAt ?? order.createdAt
  const owed = money.due > 0 || detail.refunds.some((r) => r.status === 'pending')

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Orders', href: '/admin/orders' }, { label: order.number }]}
        title={
          <>
            Order <span className="num">{order.number}</span>
          </>
        }
        status={
          <>
            <StatusChip kind="order" status={order.status} />
            <StatusChip kind="payment" status={order.paymentStatus} />
            {owed ? <StatusChip kind="payment" status="refund_due" /> : null}
            {order.deliveryMethod === 'express' ? <Chip tone="attention">Express</Chip> : null}
            {order.giftWrap ? <Chip tone="neutral">Gift wrap</Chip> : null}
          </>
        }
        description={`Placed ${inSentence(formatStamp(placed, now))} by ${order.shippingAddress.fullName}, ${order.shippingAddress.city}`}
        actions={<OrderActions detail={detail} role={staff.role} now={now} />}
      />

      <div className={styles.grid}>
        <div className={styles.main}>
          <ItemsSection detail={detail} />
          <DeliverySection detail={detail} now={now} />
          <PaymentSection detail={detail} role={staff.role} now={now} />
          {detail.returns.length ? <ReturnsSection detail={detail} now={now} /> : null}
          <MessagesSection messages={messages} now={now} />
          <HistorySection detail={detail} now={now} />
        </div>
        <aside className={styles.side} aria-label="Customer and notes">
          <CustomerSection detail={detail} />
          <NotesSection detail={detail} role={staff.role} now={now} />
        </aside>
      </div>
    </>
  )
}
