import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { pageMetadata } from '@/lib/metadata'
import { cardNames } from '@/lib/pay-methods'
import { isTestPayments } from '@/server/env'
import { getPaymentPage } from '@/server/payment-page'
import { NETBANKING_BANKS } from '@/server/payments/types'
import { getSettings } from '@/server/site'
import { Skeleton } from '@/ui/Skeleton'
import { PaymentView } from './PaymentView'
import styles from './payment.module.css'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings()
  return pageMetadata({
    title: 'Payment',
    description: 'Complete the payment for your order.',
    path: '/checkout/pay',
    noIndex: true,
    store: settings.store,
  })
}

type Params = Promise<{ paymentId: string }>

/**
 * The payment page (PaymentStates board): approve a UPI request with the countdown, scan a QR
 * code, wait while the bank confirms, or try again after a failed or expired attempt. Only the
 * shopper who placed the order sees it; anyone else gets the 404.
 */
export default function PaymentPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<PaymentPlaceholder />}>
      <PaymentContent params={params} />
    </Suspense>
  )
}

async function PaymentContent({ params }: { params: Params }) {
  const { paymentId } = await params
  await connection()
  const [view, settings] = await Promise.all([getPaymentPage(paymentId), getSettings()])
  if (!view) notFound()
  if (view.status === 'captured' || view.method === 'cod' || ['confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered'].includes(view.order.status)) {
    redirect(`/order/${view.order.number}`)
  }
  return (
    <PaymentView
      key={view.paymentId}
      view={view}
      testMode={isTestPayments}
      cardNames={cardNames(settings.menus.footer.acceptedPayments)}
      netbankingBanks={[...NETBANKING_BANKS]}
    />
  )
}

function PaymentPlaceholder() {
  return (
    <div className={styles.page} aria-busy="true">
      <div className={styles.head}>
        <div className={styles.intro}>
          <h1 className={styles.title}>Payment</h1>
          <Skeleton width={320} height={16} />
        </div>
      </div>
      <div className={styles.layout}>
        <Skeleton height={460} />
        <div className={styles.placeholderAside}>
          <Skeleton height={360} />
        </div>
      </div>
    </div>
  )
}
