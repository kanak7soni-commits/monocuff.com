import { freeOfCharge, OFFICE_PROVIDER, paidOnDelivery } from '@/lib/office-orders'
import { orderMoney } from '@/lib/order-payment'
import { paidBy, paymentMethodDetail } from '@/lib/order-summary'
import type { RefundWindows } from '@/lib/refunds'
import type { OrderView } from '@/server/orders'
import { Price } from '@/ui/Price'
import { Typeset } from '@/ui/Typeset'
import styles from './order.module.css'

/**
 * The Payment entry of an order's page: what was really paid and how, whatever the order comes to
 * since, then each refund: that it will be made, or the day it was.
 */
export function PaymentFact({ order, windows }: { order: OrderView; windows: RefundWindows }) {
  const { paid, late, lateOwed, notes } = orderMoney(order, windows)
  const payment = order.payments.find((p) => p.status === 'captured') ?? null
  const cod = order.paymentMethod === 'cod'
  return (
    <>
      {freeOfCharge(order) && !paid && !late ? (
        <>
          Free of charge
          {order.replaces ? <span className={styles.factNote}>A replacement for order {order.replaces}</span> : null}
        </>
      ) : cod && order.status === 'cancelled' ? (
        `Cash on delivery.${late ? '' : ' You have not been charged.'}`
      ) : cod ? (
        <>
          {payment ? 'Paid' : 'Pay'} <Price amount={payment ? paid : order.total} className={styles.inline} /> {paidOnDelivery(order.payments)}
          {order.codFee ? (
            <span className={styles.factNote}>
              Includes the <Price amount={order.codFee} size="sm" className={styles.inline} /> cash on delivery fee
            </span>
          ) : null}
        </>
      ) : payment ? (
        <>
          Paid <Price amount={paid} className={styles.inline} /> {paidBy(order.paymentMethod)}
        </>
      ) : late ? (
        <>
          Your payment of <Price amount={late} className={styles.inline} /> was received after the order was cancelled{lateOwed ? ', so it will be refunded in full' : ''}.
        </>
      ) : (
        // An order cancelled because the time to pay ran out: nothing was taken.
        'Not paid. You have not been charged.'
      )}
      {payment && payment.method !== 'cod' && payment.provider !== OFFICE_PROVIDER ? <span className={styles.factNote}>{paymentMethodDetail(payment)}</span> : null}
      {notes.map((sentence, index) => (
        <span key={index} className={styles.factNote}>
          <Typeset text={sentence} />
        </span>
      ))}
    </>
  )
}
