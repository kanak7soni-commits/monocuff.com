import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { emiPlans } from '@/lib/emi'
import { isTestPayments } from '@/server/env'
import { getPaymentPage } from '@/server/payment-page'
import { TestGateway } from './TestGateway'
import styles from '../../../gateway.module.css'

export const metadata: Metadata = {
  title: { absolute: 'Test payment gateway' },
  description: 'The built-in test payment gateway. No money is taken.',
  robots: { index: false, follow: false },
}

type Params = Promise<{ paymentId: string }>

/**
 * The test gateway's hosted page for card, EMI and net banking payments: what a real payment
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
  if (!view || !['card', 'emi', 'netbanking'].includes(view.method)) notFound()
  const returnUrl = `/checkout/pay/${view.paymentId}`
  if (view.status !== 'pending' && view.status !== 'created') redirect(returnUrl)

  const plan = view.emi ? emiPlans(view.amount, view.rules).find((p) => p.months === view.emi!.months) ?? null : null
  return (
    <TestGateway
      paymentId={view.paymentId}
      method={view.method as 'card' | 'emi' | 'netbanking'}
      amount={view.amount}
      merchant={view.payee}
      emi={view.emi && plan ? { bank: view.emi.bank, ...plan } : null}
      returnUrl={returnUrl}
    />
  )
}
