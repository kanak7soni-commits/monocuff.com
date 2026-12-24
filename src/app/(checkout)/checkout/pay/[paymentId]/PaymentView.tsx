'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode, type RefObject } from 'react'
import { retryPaymentAction } from '@/app/actions/checkout'
import { paymentStatusAction, testPaymentOutcomeAction, type PaymentStatusView } from '@/app/actions/payments'
import { formatINR } from '@/lib/money'
import { ORDER_ANSWER_LOST } from '@/lib/checkout-changes'
import { REPLACED_BY_NEW_ORDER } from '@/lib/order-summary'
import { formatCountdown } from '@/lib/sign-in'
import type { PaymentPageView } from '@/server/payment-page'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { Notice } from '@/ui/Notice'
import { oldPage } from '@/ui/old-page'
import { itemCountLabel, OrderSummary } from '@/ui/OrderSummary'
import { Price } from '@/ui/Price'
import { Selvedge } from '@/ui/Selvedge'
import { ShopStatusNotice } from '@/ui/ShopStatus'
import { Typeset } from '@/ui/Typeset'
import {
  effectiveMethod,
  looksLikeUpiId,
  NO_METHOD,
  paymentInput,
  PaymentOptions,
  UPI_ID_ERROR,
  usableMethods,
  type PaymentMethodKey,
  type PaymentState,
} from '../../PaymentOptions'
import styles from './payment.module.css'

const POLL_MS = 3000
/** Once the time to approve has run out, the bank's answer may still come: the page asks for ten minutes more. */
const LATE_POLL_MS = 10_000
const LATE_POLLS = 60
const UPI_WINDOW_SECONDS = 5 * 60

/** Said when the answer never came: a payment is begun again; an order in cash on delivery may have been placed, and is then found when it is asked for again. */
const PAYMENT_LOST = 'We could not start your payment. Please check your internet connection and try again.'

type Status = PaymentStatusView['status']

export interface PaymentViewProps {
  view: PaymentPageView
  /** Payments go through the built-in test gateway: show the "Test payment" controls. */
  testMode: boolean
  /** The cards accepted, as the footer's payment methods name them (Site, Menus and footer); null when they name none. */
  cardNames: string | null
  netbankingBanks: string[]
}

/**
 * The live payment page. Polls paymentStatusAction every 3 seconds while the payment is open and
 * the page is visible, counts down to the provider's expiry (measured against the server's clock),
 * moves on to the confirmation once the order is placed, by this payment or in another tab, and offers
 * "Try again" and other payment methods when an attempt fails or runs out of time.
 */
export function PaymentView({ view, testMode, cardNames, netbankingBanks }: PaymentViewProps) {
  const router = useRouter()
  const [status, setStatus] = useState<Status>(view.status)
  const [failureReason, setFailureReason] = useState(view.failureReason)
  const [refundDue, setRefundDue] = useState(view.refundDue)
  const [orderPayable, setOrderPayable] = useState(view.order.payable)
  const [placed, setPlaced] = useState(false)
  const [replacedBy, setReplacedBy] = useState(view.replacedBy)
  const [expiresAt, setExpiresAt] = useState(view.expiresAt)
  const [choosing, setChoosing] = useState(false)
  const [choice, setChoice] = useState<PaymentState>({
    method: view.method,
    upiFlow: view.flow ?? 'collect',
    upiId: view.upiId ?? '',
    bank: netbankingBanks[0] ?? '',
  })
  // The methods this order can use now: an unsuccessful online payment can become cash on delivery, and a way since turned off is not tried again.
  const usable = usableMethods(view.rules, { upiAvailable: view.order.totals.upiAvailable, codAvailable: view.codTotals.codAvailable }, view.codAtPin)
  const chosen = effectiveMethod(choice, usable)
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
      if (result.placed) {
        setPlaced(true)
        setStatus(result.status)
        router.replace(`/order/${result.orderNumber}`)
        return
      }
      setOrderPayable(result.payable)
      setReplacedBy(result.replacedBy)
      setExpiresAt(result.expiresAt)
      setFailureReason(result.failureReason)
      setRefundDue(result.refundDue)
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

  // A page gone back to is shown as it was left (React keeps it): ask how the payment stands now.
  const shown = useRef(false)
  useEffect(() => {
    if (shown.current) void poll()
    shown.current = true
  }, [poll])

  // Poll while the payment is open and the page is in view, and for a while after its time has run out. Any other
  // payment is asked about once each time the page comes back into view: another tab may have paid for the order.
  const late = status === 'expired' && !refundDue
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null
    let left = open ? Infinity : late ? LATE_POLLS : 0
    const start = () => {
      if (timer || left <= 0 || document.visibilityState !== 'visible') return
      timer = setInterval(() => {
        if (left-- > 0) void poll()
        else stop()
      }, open ? POLL_MS : LATE_POLL_MS)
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
  }, [open, late, poll])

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
  }, [status, refundDue, choosing])

  function retry(payment: unknown, expectedTotal?: number) {
    setRetryError(null)
    startRetry(async () => {
      const result = await retryPaymentAction(view.order.number, payment, expectedTotal).catch((error: unknown) => ({
        ok: false as const,
        message: oldPage(error) ?? (expectedTotal === undefined ? PAYMENT_LOST : ORDER_ANSWER_LOST),
        fieldErrors: undefined,
      }))
      if (!result.ok) {
        setRetryError({ message: result.message, field: result.fieldErrors ? Object.keys(result.fieldErrors)[0] : undefined })
        // The order may have been placed, replaced or given up meanwhile: the page then shows that.
        await poll()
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
      Need help?{' '}
      {view.help.whatsappHref ? <a href={view.help.whatsappHref}>Chat with us on WhatsApp</a> : <a href={view.help.phoneHref}><Typeset text={`Call ${view.help.phone}`} /></a>}
    </p>
  )
  const canTryAgain = usable.includes(view.method)
  // While the shop is not taking orders this payment may finish, but another cannot be started: its message says so.
  const again = view.notTaking ? (
    <ShopStatusNotice status={view.notTaking} />
  ) : (
    <>
      {usable.includes('cod') ? <p className={styles.p}>You can also choose cash on delivery.</p> : null}
      {retryError ? <Notice tone="error">{retryError.message}</Notice> : null}
      <div className={styles.actions}>
        {canTryAgain ? (
          <Button fullWidth onClick={tryAgain} loading={retrying} loadingLabel="Starting payment">
            Try again
          </Button>
        ) : null}
        <Button variant={canTryAgain ? 'secondary' : 'primary'} fullWidth onClick={chooseAnother} disabled={retrying}>
          Choose another payment method
        </Button>
      </div>
    </>
  )
  const another = view.notTaking ? null : (
    <div className={styles.actions}>
      <Button variant="secondary" fullWidth onClick={chooseAnother}>
        Choose another payment method
      </Button>
    </div>
  )

  // Where a customer goes on from an order given up: to the one placed since (its confirmation, or its payment while that is open), or back to checkout, once the shop takes orders.
  const onward =
    view.notTaking && !replacedBy ? (
      <ShopStatusNotice status={view.notTaking} />
    ) : (
      <div className={styles.actions}>
        {replacedBy ? (
          <Button href={`/order/${replacedBy}`} fullWidth>
            View your new order
          </Button>
        ) : (
          <Button href="/checkout" fullWidth>
            Return to checkout
          </Button>
        )}
      </div>
    )

  let panel: ReactNode
  if (placed || status === 'captured') {
    const paid = status === 'captured'
    panel = (
      <Panel headingRef={headingRef} title={paid ? 'Payment received' : 'Your order has been placed'}>
        <p className={styles.p}>Thank you for your {paid ? 'payment' : 'order'}. You will now be taken to your order confirmation.</p>
        <Link href={`/order/${view.order.number}`} className={styles.textLink}>
          View your order
        </Link>
      </Panel>
    )
  } else if (!orderPayable && refundDue) {
    const replaced = failureReason === REPLACED_BY_NEW_ORDER
    const number = <span className="unbroken" translate="no">{view.order.number}</span>
    panel = (
      <Panel headingRef={headingRef} title={view.refunded ? 'Your payment has been refunded' : 'Your payment will be refunded'}>
        <p className={styles.p}>
          We received your payment of {amount} after{' '}
          {/* One the bank declined first says nothing of why the order was given up: its time ran out, or a new order took its place. */}
          {status === 'failed' ? <>order {number} had been cancelled.</> : <>{replaced ? 'you had placed a new order' : 'your payment session had expired'}, so order {number} has been cancelled.</>}{' '}
          {view.refunded ? 'The full amount has been refunded.' : `The full amount will be refunded to your original payment method ${view.refundTime}.`}
        </p>
        {replaced || replacedBy ? null : <p className={styles.p}>Your items are still in your bag.{view.notTaking ? '' : ' Please return to checkout to place your order again.'}</p>}
        {onward}
        {help}
      </Panel>
    )
  } else if (!orderPayable && (replacedBy || failureReason === REPLACED_BY_NEW_ORDER)) {
    panel = (
      <Panel headingRef={headingRef} title="This order has been replaced">
        <p className={styles.p}>
          You have placed a new order, so this payment request has been cancelled. You have not been charged for order{' '}
          <span className="unbroken" translate="no">{view.order.number}</span>.{' '}
          {replacedBy ? (
            <>
              Your new order is <span className="unbroken" translate="no">{replacedBy}</span>.
            </>
          ) : (
            'Please continue with your new order.'
          )}
        </p>
        {onward}
        {help}
      </Panel>
    )
  } else if (!orderPayable) {
    panel = (
      <Panel headingRef={headingRef} title="Your payment session has expired" tone="error">
        <p className={styles.p}>
          You have not been charged. Your items are no longer reserved, but they are still in your bag.
          {view.notTaking ? '' : ' Please return to checkout to place your order again.'}
        </p>
        {onward}
        {help}
      </Panel>
    )
  } else if (choosing && !view.notTaking) {
    panel = (
      <ChooseAnother
        headingRef={headingRef}
        view={view}
        cardNames={cardNames}
        netbankingBanks={netbankingBanks}
        busy={retrying}
        error={retryError}
        state={choice}
        onState={setChoice}
        method={chosen}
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
      <Panel headingRef={headingRef} title="Your payment was unsuccessful" tone="error">
        <p className={styles.p}>
          You have not been charged. If your bank shows a deduction, it will be reversed within {view.refundWindow}.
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
        {again}
        {help}
      </Panel>
    )
  } else if (status === 'expired') {
    panel = (
      <Panel headingRef={headingRef} title={view.method === 'upi' ? 'This payment request has expired' : 'This payment has timed out'} tone="error">
        <p className={styles.p}>You have not been charged.{view.notTaking ? '' : ' Please try again or choose another payment method.'}</p>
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
        {again}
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
            <dt>Amount payable</dt>
            <dd className={styles.strong}>{amount}</dd>
          </div>
          <div>
            <dt>Payee</dt>
            <dd>{view.payee}</dd>
          </div>
        </dl>
        <Countdown secondsLeft={secondsLeft} label="remaining" />
        <p className={styles.p}>Open your UPI app, check the request and enter your UPI PIN.</p>
        {another}
      </Panel>
    )
  } else if (view.method === 'upi' && view.qr) {
    panel = (
      <Panel
        headingRef={headingRef}
        title={<>Scan to pay {amount}</>}
        centred
      >
        <p className={`${styles.p} ${styles.muted} ${styles.left}`}>Payee: {view.payee}</p>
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
        {another}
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
            <dt>Amount payable</dt>
            <dd className={styles.strong}>{amount}</dd>
          </div>
          <div>
            <dt>Payment method</dt>
            <dd>{view.methodDetail}</dd>
          </div>
        </dl>
        <div className={styles.stack}>
          <p className={styles.p}>This usually takes less than 2 minutes. Please do not close or refresh this page.</p>
          <p className={`${styles.p} ${styles.muted} ${styles.small}`}>Your items are reserved while your payment is being confirmed.</p>
        </div>
        {view.hostedPageUrl ? (
          <p className={styles.small}>
            If you did not complete the payment,{' '}
            <a href={view.hostedPageUrl} className={styles.textLink}>
              return to the secure payment page
            </a>
            {view.notTaking ? null : (
              <>
                {' '}
                or{' '}
                <button type="button" className={styles.inlineButton} onClick={chooseAnother}>
                  choose another payment method
                </button>
              </>
            )}
            .
          </p>
        ) : null}
        {help}
      </Panel>
    )
  }

  // The order as it would be with the method being chosen: cash on delivery adds its fee, and leaves out a discount for paying online.
  const inCash = choosing && orderPayable && !view.notTaking && chosen === 'cod'
  const totals = inCash ? view.codTotals : view.order.totals

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <div className={styles.intro}>
          <h1 className={styles.title}>Payment</h1>
          <p className={styles.lead}>
            {itemCountLabel(view.order.itemCount)} for delivery to {view.order.city} <span className="num">{view.order.pin}</span> on{' '}
            {view.order.arrives}
          </p>
        </div>
        <p className={styles.total}>
          Order total <Price amount={totals.total} className={styles.totalAmount} />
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
                Test mode is on, so you will not be charged. Approve or decline the payment here, as you would{' '}
                {view.method === 'upi' ? 'in your UPI app' : 'on your bank’s page'}.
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
            totals={totals}
            discountLabel={inCash ? view.codDiscountLabel : view.order.discountLabel}
            deliveryLabel={view.order.deliveryLabel}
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

/** "4:52 remaining", with the time left as a bar; says so once when a minute is left. */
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
        {secondsLeft <= 60 && secondsLeft > 50 ? 'Less than one minute remaining to approve the payment.' : ''}
      </span>
    </div>
  )
}

/** Another payment method for the same order, cash on delivery among them when it is allowed. */
function ChooseAnother({
  view,
  cardNames,
  netbankingBanks,
  busy,
  error,
  state,
  onState,
  method,
  onPay,
  onBack,
  headingRef,
}: {
  view: PaymentPageView
  cardNames: string | null
  netbankingBanks: string[]
  busy: boolean
  error: { message: string; field?: string } | null
  state: PaymentState
  onState: (next: PaymentState) => void
  /** The method in force: the one chosen, or the first that can take the order; null when none can. */
  method: PaymentMethodKey | null
  onPay: (payment: unknown, expectedTotal?: number) => void
  onBack?: () => void
  headingRef: RefObject<HTMLHeadingElement | null>
}) {
  const [upiError, setUpiError] = useState<string | null>(null)

  function pay() {
    if (!method) return
    if (method === 'upi' && state.upiFlow === 'collect' && !looksLikeUpiId(state.upiId)) {
      setUpiError(UPI_ID_ERROR)
      document.getElementById('retry-upi')?.focus()
      return
    }
    setUpiError(null)
    onPay(paymentInput(state, method), method === 'cod' ? view.codTotals.total : undefined)
  }

  const errors: Record<string, string> = {}
  if (upiError) errors['payment.upiId'] = upiError
  else if (error?.field) errors[error.field] = error.message

  return (
    <Panel headingRef={headingRef} title="Choose another payment method">
      <PaymentOptions
        value={state}
        onChange={(next) => {
          onState(next)
          setUpiError(null)
        }}
        totals={view.order.totals}
        codTotals={view.codTotals}
        codLeavesOut={view.codLeavesOut}
        codAtPin={view.codAtPin}
        cardNames={cardNames}
        netbankingBanks={netbankingBanks}
        errors={errors}
        idPrefix="retry"
        legend={<span className="visually-hidden">Payment method</span>}
        rules={view.rules}
      />
      {error && !error.field ? <Notice tone="error">{error.message}</Notice> : null}
      {method ? null : <Notice tone="error">{NO_METHOD}</Notice>}
      <div className={styles.actions}>
        {method ? (
          <Button
            fullWidth
            size="lg"
            onClick={pay}
            loading={busy}
            loadingLabel={method === 'cod' ? 'Placing your order' : 'Starting payment'}
            icon={<Icon name="lock" size={16} />}
          >
            {method === 'cod' ? (
              'Place order'
            ) : (
              <span>
                Pay <Price amount={view.order.totals.total} className={styles.buttonPrice} />
              </span>
            )}
          </Button>
        ) : null}
        {onBack ? (
          <button type="button" className={styles.inlineButton} onClick={onBack}>
            Back
          </button>
        ) : null}
      </div>
    </Panel>
  )
}
