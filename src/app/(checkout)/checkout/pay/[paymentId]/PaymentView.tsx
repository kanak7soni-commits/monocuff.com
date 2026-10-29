'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode, type RefObject } from 'react'
import { retryPaymentAction } from '@/app/actions/checkout'
import { paymentStatusAction, testPaymentOutcomeAction, type PaymentStatusView } from '@/app/actions/payments'
import { standIn } from '@/content/facts'
import { formatINR } from '@/lib/money'
import { REPLACED_BY_NEW_ORDER } from '@/lib/order-summary'
import { formatCountdown } from '@/lib/sign-in'
import type { PaymentPageView } from '@/server/payment-page'
import { store } from '@/theme/store'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { Notice } from '@/ui/Notice'
import { itemCountLabel, OrderSummary } from '@/ui/OrderSummary'
import { Price } from '@/ui/Price'
import { Selvedge } from '@/ui/Selvedge'
import {
  effectiveMethod,
  looksLikeUpiId,
  methodAvailability,
  paymentInput,
  PaymentOptions,
  UPI_ID_ERROR,
  type PaymentState,
} from '../../PaymentOptions'
import styles from './payment.module.css'

const POLL_MS = 3000
const UPI_WINDOW_SECONDS = 5 * 60

type Status = PaymentStatusView['status']

export interface PaymentViewProps {
  view: PaymentPageView
  /** Payments go through the built-in test gateway: show the "Test payment" controls. */
  testMode: boolean
  netbankingBanks: string[]
  emiBanks: string[]
}

/**
 * The live payment page. Polls paymentStatusAction every 3 seconds while the payment is open and
 * the page is visible, counts down to the provider's expiry (measured against the server's clock),
 * moves on to the confirmation once the money is in, and offers "Try again" and other ways to pay
 * when an attempt fails or runs out of time.
 */
export function PaymentView({ view, testMode, netbankingBanks, emiBanks }: PaymentViewProps) {
  const router = useRouter()
  const [status, setStatus] = useState<Status>(view.status)
  const [failureReason, setFailureReason] = useState(view.failureReason)
  const [orderPayable, setOrderPayable] = useState(view.order.payable)
  const [expiresAt, setExpiresAt] = useState(view.expiresAt)
  const [choosing, setChoosing] = useState(false)
  const [retryError, setRetryError] = useState<{ message: string; field?: string } | null>(null)
  const [retrying, startRetry] = useTransition()
  const [testing, startTest] = useTransition()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const changed = useRef(false)

  // The device's clock may be wrong; count down against the server's.
  const [skew] = useState(() => Date.parse(view.serverNow) - Date.now())
  const [now, setNow] = useState(() => Date.parse(view.serverNow))
  const open = status === 'created' || status === 'pending'

  const apply = useCallback(
    (result: PaymentStatusView | null) => {
      if (!result) return
      if (result.status === 'captured' || ['confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered'].includes(result.orderStatus)) {
        setStatus('captured')
        router.replace(`/order/${result.orderNumber}`)
        return
      }
      if (result.orderStatus === 'cancelled') setOrderPayable(false)
      setExpiresAt(result.expiresAt)
      setFailureReason(result.failureReason)
      setStatus((previous) => {
        if (previous !== result.status) changed.current = true
        return result.status
      })
    },
    [router],
  )

  const poll = useCallback(async () => {
    try {
      apply(await paymentStatusAction(view.paymentId))
    } catch {
      // A dropped connection: the next poll tries again.
    }
  }, [apply, view.paymentId])

  // Poll while the payment is open and the page is in view.
  useEffect(() => {
    if (!open) return
    let timer: ReturnType<typeof setInterval> | null = null
    const start = () => {
      if (!timer && document.visibilityState === 'visible') timer = setInterval(() => void poll(), POLL_MS)
    }
    const stop = () => {
      if (timer) clearInterval(timer)
      timer = null
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void poll()
        start()
      } else stop()
    }
    start()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [open, poll])

  // The countdown, once a second; when it reaches zero the server is asked at once.
  useEffect(() => {
    if (!open || !expiresAt) return
    const deadline = Date.parse(expiresAt)
    let asked = false
    const tick = setInterval(() => {
      const serverNow = Date.now() + skew
      setNow(serverNow)
      if (!asked && serverNow >= deadline) {
        asked = true
        void poll()
      }
    }, 1000)
    return () => clearInterval(tick)
  }, [open, expiresAt, skew, poll])

  const secondsLeft = expiresAt ? Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 1000)) : null

  // A change of state (approved, declined, expired) moves focus to the new heading, which announces it.
  useEffect(() => {
    if (changed.current) {
      changed.current = false
      headingRef.current?.focus()
    }
  }, [status, choosing])

  function retry(payment: unknown) {
    setRetryError(null)
    startRetry(async () => {
      const result = await retryPaymentAction(view.order.number, payment).catch(() => null)
      if (!result) {
        setRetryError({ message: 'We could not start the payment just now. Please try again.' })
        return
      }
      if (!result.ok) {
        setRetryError({ message: result.message, field: result.fieldErrors ? Object.keys(result.fieldErrors)[0] : undefined })
        if (/run out|no longer/i.test(result.message)) setOrderPayable(false)
        return
      }
      if (result.next.kind === 'redirect') window.location.assign(result.next.url)
      else if (result.next.kind === 'complete') router.replace(`/order/${result.orderNumber}`)
      else router.replace(`/checkout/pay/${result.paymentId}`)
    })
  }

  function tryAgain() {
    if (view.method === 'netbanking') {
      changed.current = true
      setChoosing(true)
      return
    }
    if (view.method === 'upi') retry(view.flow === 'qr' ? { method: 'upi', flow: 'qr' } : { method: 'upi', flow: 'collect', upiId: view.upiId })
    else if (view.method === 'emi' && view.emi) retry({ method: 'emi', bank: view.emi.bank, months: view.emi.months })
    else retry({ method: view.method })
  }

  function chooseAnother() {
    changed.current = true
    setRetryError(null)
    setChoosing(true)
  }

  function test(outcome: 'approve' | 'decline') {
    startTest(async () => {
      await testPaymentOutcomeAction(view.paymentId, outcome, outcome === 'decline' ? { reason: view.method === 'upi' ? 'Declined in your UPI app' : 'Declined by your bank' } : undefined).catch(
        () => null,
      )
      await poll()
    })
  }

  const amount = <Price amount={view.amount} className={styles.amount} />
  const help = (
    <p className={styles.help}>
      Need help? <a href={store.clientServices.whatsappHref}>Chat on WhatsApp</a>
    </p>
  )
  const errorNotice = retryError ? (
    <Notice tone="error">{retryError.message}</Notice>
  ) : null

  let panel: ReactNode
  if (status === 'captured') {
    panel = (
      <Panel headingRef={headingRef} title="Payment received">
        <p className={styles.p}>Thank you. Taking you to your order confirmation.</p>
        <Link href={`/order/${view.order.number}`} className={styles.textLink}>
          View your order
        </Link>
      </Panel>
    )
  } else if (!orderPayable && failureReason === REPLACED_BY_NEW_ORDER) {
    panel = (
      <Panel headingRef={headingRef} title="You placed this order again">
        <p className={styles.p}>
          This payment request has been withdrawn and no money has been taken for order {view.order.number}. Please pay for your newer
          order instead.
        </p>
        <div className={styles.actions}>
          <Button href="/checkout" fullWidth>
            Return to checkout
          </Button>
        </div>
        {help}
      </Panel>
    )
  } else if (!orderPayable) {
    panel = (
      <Panel headingRef={headingRef} title="The time to pay for this order has run out" tone="error">
        <p className={styles.p}>
          No money has been taken. We have released the items we were holding for you; they are still in your bag, so you can check
          out again.
        </p>
        <div className={styles.actions}>
          <Button href="/checkout" fullWidth>
            Return to checkout
          </Button>
        </div>
        {help}
      </Panel>
    )
  } else if (choosing) {
    panel = (
      <ChooseAnother
        headingRef={headingRef}
        view={view}
        netbankingBanks={netbankingBanks}
        emiBanks={emiBanks}
        busy={retrying}
        error={retryError}
        onPay={retry}
        onBack={
          open || status === 'failed' || status === 'cancelled' || status === 'expired'
            ? () => {
                changed.current = true
                setRetryError(null)
                setChoosing(false)
              }
            : undefined
        }
      />
    )
  } else if (status === 'failed' || status === 'cancelled') {
    panel = (
      <Panel headingRef={headingRef} title="Your payment did not go through" tone="error">
        <p className={styles.p}>
          No money has been taken from your account. If your bank shows a deduction, it will be reversed within {standIn.refundWindow}.
        </p>
        <dl className={styles.kv}>
          <div>
            <dt>Amount</dt>
            <dd>{amount}</dd>
          </div>
          <div>
            <dt>Payment method</dt>
            <dd>{view.methodDetail}</dd>
          </div>
          {failureReason ? (
            <div>
              <dt>Reason</dt>
              <dd>{failureReason}</dd>
            </div>
          ) : null}
        </dl>
        {errorNotice}
        <div className={styles.actions}>
          <Button fullWidth onClick={tryAgain} loading={retrying} loadingLabel="Starting the payment">
            Try again
          </Button>
          <Button variant="secondary" fullWidth onClick={chooseAnother} disabled={retrying}>
            Choose another way to pay
          </Button>
        </div>
        {help}
      </Panel>
    )
  } else if (status === 'expired') {
    panel = (
      <Panel headingRef={headingRef} title={view.method === 'upi' ? 'The time to approve this payment has run out' : 'This payment has timed out'} tone="error">
        <p className={styles.p}>No money has been taken. You can try again, or choose another way to pay.</p>
        <dl className={styles.kv}>
          <div>
            <dt>Amount</dt>
            <dd>{amount}</dd>
          </div>
          <div>
            <dt>Payment method</dt>
            <dd>{view.methodDetail}</dd>
          </div>
        </dl>
        {errorNotice}
        <div className={styles.actions}>
          <Button fullWidth onClick={tryAgain} loading={retrying} loadingLabel="Starting the payment">
            Try again
          </Button>
          <Button variant="secondary" fullWidth onClick={chooseAnother} disabled={retrying}>
            Choose another way to pay
          </Button>
        </div>
        {help}
      </Panel>
    )
  } else if (view.method === 'upi' && view.flow === 'collect') {
    panel = (
      <Panel headingRef={headingRef} title="Approve the payment in your UPI app">
        <p className={`${styles.p} ${styles.muted}`}>We have sent a payment request to your UPI ID.</p>
        <dl className={styles.kv}>
          <div>
            <dt>UPI ID</dt>
            <dd>{view.upiId}</dd>
          </div>
          <div>
            <dt>Amount</dt>
            <dd className={styles.strong}>{amount}</dd>
          </div>
          <div>
            <dt>Payee</dt>
            <dd>{view.payee}</dd>
          </div>
        </dl>
        <Countdown secondsLeft={secondsLeft} label="left to approve" />
        <p className={styles.p}>Open your UPI app, check the request and enter your UPI PIN.</p>
        <div className={styles.actions}>
          <Button variant="secondary" fullWidth onClick={chooseAnother}>
            Cancel and choose another way to pay
          </Button>
        </div>
      </Panel>
    )
  } else if (view.method === 'upi' && view.qr) {
    panel = (
      <Panel
        headingRef={headingRef}
        title={<>Scan to pay {amount}</>}
        centred
      >
        <p className={`${styles.p} ${styles.muted} ${styles.left}`}>Paying {view.payee}</p>
        <svg
          viewBox={`0 0 ${view.qr.viewBox} ${view.qr.viewBox}`}
          width="198"
          height="198"
          role="img"
          aria-label={`UPI QR code to pay ${formatINR(view.amount)} to ${view.payee}`}
          shapeRendering="crispEdges"
          className={styles.qr}
        >
          <rect width={view.qr.viewBox} height={view.qr.viewBox} className={styles.qrGround} />
          <path d={view.qr.path} className={styles.qrModules} />
        </svg>
        <div className={styles.qrText}>
          <p className={`${styles.p} ${styles.strongText}`}>Scan with any UPI app</p>
          <Countdown secondsLeft={secondsLeft} label="" prefix="This code expires in" quiet />
        </div>
        <div className={styles.actions}>
          <Button variant="secondary" fullWidth onClick={chooseAnother}>
            Choose another way to pay
          </Button>
        </div>
      </Panel>
    )
  } else {
    panel = (
      <Panel headingRef={headingRef} title="Confirming your payment">
        <p className={`${styles.p} ${styles.muted}`} role="status">
          We are waiting for confirmation from your bank.
        </p>
        <div className={styles.progress} aria-hidden="true">
          <Selvedge className={styles.progressThread} />
        </div>
        <dl className={styles.kv}>
          <div>
            <dt>Amount</dt>
            <dd className={styles.strong}>{amount}</dd>
          </div>
          <div>
            <dt>Payment method</dt>
            <dd>{view.methodDetail}</dd>
          </div>
        </dl>
        <div className={styles.stack}>
          <p className={styles.p}>This usually takes less than 2 minutes. Please do not close or refresh this page.</p>
          <p className={`${styles.p} ${styles.muted} ${styles.small}`}>Your items are held for you until the payment is confirmed.</p>
        </div>
        {view.hostedPageUrl ? (
          <p className={styles.small}>
            Left the payment page before finishing?{' '}
            <a href={view.hostedPageUrl} className={styles.textLink}>
              Return to the secure payment page
            </a>
            , or{' '}
            <button type="button" className={styles.inlineButton} onClick={chooseAnother}>
              choose another way to pay
            </button>
            .
          </p>
        ) : null}
        {help}
      </Panel>
    )
  }

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <div className={styles.intro}>
          <h1 className={styles.title}>Payment</h1>
          <p className={styles.lead}>
            {itemCountLabel(view.order.itemCount)}, delivering to {view.order.city} <span className="num">{view.order.pin}</span> on{' '}
            {view.order.arrives}
          </p>
        </div>
        <p className={styles.total}>
          Order total <Price amount={view.order.total} className={styles.totalAmount} />
        </p>
      </div>

      <div className={styles.layout}>
        <div className={styles.main}>
          {panel}
          {testMode && open && !choosing ? (
            <section aria-labelledby="test-payment-h" className={styles.test}>
              <h2 id="test-payment-h" className={styles.testTitle}>
                Test payment
              </h2>
              <p className={styles.small}>
                This shop is in test mode and no money moves. Approve or decline here, as you would in your{' '}
                {view.method === 'upi' ? 'UPI app' : 'bank’s page'}.
              </p>
              <div className={styles.testActions}>
                <Button variant="secondary" onClick={() => test('approve')} loading={testing} loadingLabel="Approving">
                  Approve payment
                </Button>
                <Button variant="secondary" onClick={() => test('decline')} disabled={testing}>
                  Decline payment
                </Button>
              </div>
            </section>
          ) : null}
        </div>
        <aside aria-label="Your order" className={styles.aside}>
          <OrderSummary
            id="payment-summary"
            lines={view.order.lines}
            totals={view.order.totals}
            deliveryLabel={view.order.deliveryLabel}
            giftWrap={view.order.giftWrap}
          />
        </aside>
      </div>
    </div>
  )
}

function Panel({
  title,
  tone = 'default',
  centred = false,
  headingRef,
  children,
}: {
  title: ReactNode
  tone?: 'default' | 'error'
  centred?: boolean
  headingRef: RefObject<HTMLHeadingElement | null>
  children: ReactNode
}) {
  return (
    <section aria-labelledby="payment-state-h" className={styles.panel} data-tone={tone}>
      {tone === 'error' ? <div className={styles.errorBar} aria-hidden="true" /> : <Selvedge />}
      <div className={styles.panelHead}>
        <h2 id="payment-state-h" ref={headingRef} tabIndex={-1} className={styles.panelTitle}>
          {tone === 'error' ? <Icon name="alert" size={22} className={styles.alertIcon} /> : null}
          <span>{title}</span>
        </h2>
      </div>
      <div className={centred ? `${styles.panelBody} ${styles.centred}` : styles.panelBody}>{children}</div>
    </section>
  )
}

/** "4:52 left to approve" with the remaining time as a bar; says so once when a minute is left. */
function Countdown({ secondsLeft, label, prefix, quiet = false }: { secondsLeft: number | null; label: string; prefix?: string; quiet?: boolean }) {
  if (secondsLeft === null) return null
  const [minutes, seconds] = formatCountdown(secondsLeft).split(':')
  const time = (
    <span>
      <span className="num">{minutes}</span>:<span className="num">{seconds}</span>
    </span>
  )
  if (quiet) {
    return (
      <p className={`${styles.p} ${styles.muted} ${styles.small}`} role="timer" aria-live="off">
        {prefix} {time}
      </p>
    )
  }
  const share = Math.min(1, secondsLeft / UPI_WINDOW_SECONDS)
  return (
    <div className={styles.countdown}>
      <p className={styles.timer} role="timer" aria-live="off">
        <Icon name="clock" size={18} />
        <span>
          {time} {label}
        </span>
      </p>
      <div className={styles.bar} aria-hidden="true">
        <div className={styles.barFill} style={{ width: `${share * 100}%` }} />
      </div>
      <span className="visually-hidden" aria-live="polite">
        {secondsLeft <= 60 && secondsLeft > 50 ? 'Less than a minute left to approve the payment.' : ''}
      </span>
    </div>
  )
}

/** Another way to pay for the same order: UPI, card, net banking or EMI (cash on delivery is for new orders only). */
function ChooseAnother({
  view,
  netbankingBanks,
  emiBanks,
  busy,
  error,
  onPay,
  onBack,
  headingRef,
}: {
  view: PaymentPageView
  netbankingBanks: string[]
  emiBanks: string[]
  busy: boolean
  error: { message: string; field?: string } | null
  onPay: (payment: unknown) => void
  onBack?: () => void
  headingRef: RefObject<HTMLHeadingElement | null>
}) {
  const [state, setState] = useState<PaymentState>({
    method: view.method === 'cod' ? 'upi' : view.method,
    upiFlow: view.flow ?? 'collect',
    upiId: view.upiId ?? '',
    bank: netbankingBanks[0] ?? '',
    emiBank: view.emi?.bank ?? emiBanks[0] ?? '',
    emiMonths: view.emi?.months ?? Math.max(...store.policies.emiNoCostMonths),
  })
  const [upiError, setUpiError] = useState<string | null>(null)
  const method = effectiveMethod(state, methodAvailability(view.amount, false))

  function pay() {
    if (method === 'upi' && state.upiFlow === 'collect' && !looksLikeUpiId(state.upiId)) {
      setUpiError(UPI_ID_ERROR)
      document.getElementById('retry-upi')?.focus()
      return
    }
    setUpiError(null)
    onPay(paymentInput(state, method))
  }

  const errors: Record<string, string> = {}
  if (upiError) errors['payment.upiId'] = upiError
  else if (error?.field) errors[error.field] = error.message

  return (
    <Panel headingRef={headingRef} title="Choose another way to pay">
      <PaymentOptions
        value={{ ...state, method }}
        onChange={(next) => {
          setState(next)
          setUpiError(null)
        }}
        total={view.amount}
        allowCod={false}
        netbankingBanks={netbankingBanks}
        emiBanks={emiBanks}
        errors={errors}
        idPrefix="retry"
        legend={<span className="visually-hidden">How you would like to pay</span>}
      />
      {error && !error.field ? <Notice tone="error">{error.message}</Notice> : null}
      <div className={styles.actions}>
        <Button fullWidth size="lg" onClick={pay} loading={busy} loadingLabel="Starting the payment" icon={<Icon name="lock" size={16} />}>
          <span>
            Pay <Price amount={view.amount} className={styles.buttonPrice} />
          </span>
        </Button>
        {onBack ? (
          <button type="button" className={styles.inlineButton} onClick={onBack}>
            Back
          </button>
        ) : null}
      </div>
    </Panel>
  )
}
