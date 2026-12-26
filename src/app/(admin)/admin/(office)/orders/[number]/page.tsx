import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { nameAndCity } from '@/lib/address'
import { writtenSince } from '@/lib/admin-messages'
import { formatStamp } from '@/lib/admin-format'
import { inSentence, sentenceOf } from '@/lib/admin-orders'
import { isOrderNumber } from '@/lib/ids'
import { orderSourcePhrase } from '@/lib/office-orders'
import { offersWhatsapp } from '@/lib/site/settings'
import { customerNotesFor } from '@/server/admin/customers'
import { getOrderDetail } from '@/server/admin/orders'
import { messagesAbout } from '@/server/admin/messages'
import { requireStaff } from '@/server/admin/session'
import { getSettings } from '@/server/site'
import { OrderChips, OrderPaymentChip } from '@/ui/admin/OrderChips'
import { StatusChip } from '@/ui/admin/StatusChip'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Notice } from '@/ui/Notice'
import { Skeleton } from '@/ui/Skeleton'
import { CustomerSection, DeliverySection, HistorySection, ItemsSection, MessagesSection, NotesSection, PaymentSection, ReturnsSection } from './parts'
import { OrderActions } from './steps'
import styles from './order.module.css'

type Params = Promise<{ number: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { number } = await params
  return { title: isOrderNumber(number) ? `Order ${number}` : 'Order' }
}

/**
 * /admin/orders/SF-0421: one order. The next step is the page's one primary action (Mark as packed,
 * Mark as dispatched, Add tracking update, Mark as delivered); cancelling and refunding are offered to
 * managers and owners. Below: the items with HSN and GST, the delivery and the tracking shown to the
 * customer, payments with their events and refunds, returns, the customer and addresses, the
 * messages to the customer, internal notes and the audit trail.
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
  const [messages, notes, settings] = await Promise.all([
    messagesAbout(order.number, [order.email, order.mobile]),
    order.customerErasedAt ? [] : customerNotesFor(order.userId, order.mobile),
    getSettings(),
  ])
  const now = new Date()
  const placed = order.placedAt ?? order.createdAt
  const came = orderSourcePhrase(order.source)
  const placedLine = `Placed ${inSentence(formatStamp(placed, now))}${came ? ` ${came}, for` : ' by'} ${nameAndCity(order.shippingAddress.fullName, order.shippingAddress.city)}`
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
            <OrderPaymentChip source={order.source} status={order.paymentStatus} />
            {owed ? <StatusChip kind="payment" status="refund_due" /> : null}
            <OrderChips order={{ ...order, held: order.heldAt !== null, parcel: detail.shipment?.state ?? null }} />
          </>
        }
        description={placedLine}
        actions={<OrderActions detail={detail} role={staff.role} now={now} />}
      />

      {order.heldAt ? (
        <Notice tone="info" title="On hold." className={styles.notice}>
          {sentenceOf(order.holdReason ?? '')} Held since {inSentence(formatStamp(order.heldAt, now))}.
        </Notice>
      ) : null}
      {detail.replaces ? (
        <Notice tone="info" className={styles.notice}>
          A replacement for order <Link href={`/admin/orders/${detail.replaces.number}`}>{detail.replaces.number}</Link>, sent free of charge.
        </Notice>
      ) : null}
      {detail.replacements.map((r) => (
        <Notice key={r.number} tone="info" className={styles.notice}>
          Replacement order <Link href={`/admin/orders/${r.number}`}>{r.number}</Link> {r.status === 'cancelled' ? 'was sent for this order and cancelled.' : 'was taken for this order.'}
        </Notice>
      ))}

      <div className={styles.grid}>
        <div className={styles.main}>
          <ItemsSection detail={detail} role={staff.role} />
          <DeliverySection detail={detail} role={staff.role} told={writtenSince(messages, 'order-delivered', detail.history.find((h) => h.action === 'order.delivered'))} now={now} />
          <PaymentSection detail={detail} role={staff.role} now={now} />
          {detail.returns.length ? <ReturnsSection detail={detail} now={now} /> : null}
          <MessagesSection
            messages={messages}
            role={staff.role}
            now={now}
            reference={order.number}
            email={order.customerErasedAt ? null : order.email}
            mobile={offersWhatsapp(settings) && !order.customerErasedAt ? order.mobile : null}
          />
          <HistorySection detail={detail} now={now} />
        </div>
        <aside className={styles.side} aria-label="Customer and notes">
          <CustomerSection detail={detail} role={staff.role} />
          <NotesSection detail={detail} customerNotes={notes} role={staff.role} staffId={staff.id} now={now} />
        </aside>
      </div>
    </>
  )
}
