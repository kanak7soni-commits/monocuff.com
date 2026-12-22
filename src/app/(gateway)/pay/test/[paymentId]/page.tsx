import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { connection } from 'next/server'
import { Suspense } from 'react'

import { isTestPayments } from '@/server/env'
import { getPaymentPage } from '@/server/payment-page'
import { TestGateway } from './TestGateway'
import styles from '../../../gateway.module.css'

export const metadata: Metadata = {
  title: { absolute: 'Test payment gateway' },
  description: 'The built-in test payment gateway. You will not be charged.',
  robots: { index: false, follow: false },
}

type Params = Promise<{ paymentId: string }>

/**
 * The test gateway's hosted page for card and net banking payments: what a real payment
 * partner's secure page does, with test cards and a fixed one-time password. It exists only
 * while payments go through the test gateway (PAYMENT_PROVIDER=test); otherwise it is a 404.
 */
export default function TestGatewayPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<div className={styles.loading} aria-busy="true" />}>
      <GatewayContent params={params} />
    </Suspense>
  )
}

async function GatewayContent({ params }: { params: Params }) {
  const { paymentId } = await params
  await connection()
  if (!isTestPayments) notFound()
  const view = await getPaymentPage(paymentId)
  // Card and net banking only: nothing else is paid on a hosted page (EMI is not offered, STITCHFORD.md §5).
  if (!view || (view.method !== 'card' && view.method !== 'netbanking')) notFound()
  const returnUrl = `/checkout/pay/${view.paymentId}`
  if (view.status !== 'pending' && view.status !== 'created') redirect(returnUrl)

  return <TestGateway paymentId={view.paymentId} method={view.method} amount={view.amount} merchant={view.payee} returnUrl={returnUrl} />
}
