import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { connection } from 'next/server'
import { cache, Suspense } from 'react'
import { courierInSentence, usualCourier } from '@/lib/courier'
import { formatDayMonth, formatWeekdayDate } from '@/lib/dates'
import { pageMetadata } from '@/lib/metadata'
import { invoiceNumber } from '@/lib/invoice'
import { NO_RETURNS_ORDER, noReturnsIn, receivedTooLate } from '@/lib/refunds'
import { DELIVERY_DELAYED, isDispatched, isInTransit, statusName } from '@/lib/order-status'
import { arrivalLabel, deliveryRowLabel, orderDiscountLabel, orderTotals, paymentMethodDetail, paymentMethodName, piecesInSentence } from '@/lib/order-summary'
import { isOrderNumber } from '@/lib/ids'
import { listAccountReturns } from '@/server/account'
import { formatMobile } from '@/server/auth'
import { getOrderForViewer } from '@/server/orders'
import { reviewableLines, type ReviewableLine } from '@/server/reviews'
import { shopRules } from '@/lib/shop-rules'
import { derivedSettings } from '@/lib/site/settings'
import { getSettings } from '@/server/site'
import { Breadcrumbs } from '@/ui/Breadcrumbs'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { OrderSummary } from '@/ui/OrderSummary'
import { CourierLine, deliveryCodeWords } from '@/ui/ParcelWords'
import { Price } from '@/ui/Price'
import { Selvedge } from '@/ui/Selvedge'
import { Skeleton } from '@/ui/Skeleton'
import { TrackingTimeline } from '@/ui/TrackingTimeline'
import { Typeset } from '@/ui/Typeset'
import { AccountFrame } from '../../AccountFrame'
import { accountOrder, isActiveReturn, type AccountOrder } from '../../orders-data'
import { ReturnProgress } from '../../ReturnProgress'
import { Amount, helpHref, requireAccount } from '../../shared'
import shared from '../../account.module.css'
import styles from './order.module.css'

type Params = Promise<{ number: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { number } = await params
  const valid = isOrderNumber(number)
  const settings = await getSettings()
  return pageMetadata({
    title: valid ? `Order ${number}` : 'Your order',
    description: 'Track your order, view its details, download the GST invoice or request a return.',
    path: valid ? `/account/orders/${number}` : '/account',
    noIndex: true,
    store: settings.store,
  })
}

/**
 * One order in the account: where it is (tracking and the delivery code), returns while the
 * order's own return window is open, the order summary, delivery address, payment and the GST
 * invoice. Only the customer who placed it can open it; anyone else gets the 404 page.
 */
export default function OrderPage({ params }: { params: Params }) {
  return (
    <AccountFrame
      current="orders"
      heading={
        <Suspense fallback={<HeadingPlaceholder />}>
          <OrderHeading params={params} />
        </Suspense>
      }
    >
      <Suspense fallback={<OrderPlaceholder />}>
        <OrderContent params={params} />
      </Suspense>
    </AccountFrame>
  )
}

/** The heading and the content both read the order; once per request. */
const orderFor = cache(async (number: string) => {
  await requireAccount(`/account/orders/${number}`)
  if (!isOrderNumber(number)) notFound()
  const order = await getOrderForViewer(number)
  if (!order) notFound()
  // An order still waiting for payment is finished on its confirmation page, which sends it on to pay.
  if (order.status === 'pending_payment') redirect(`/order/${number}`)
  return order
})

async function loadOrder(params: Params) {
  const { number } = await params
  return orderFor(number)
}

async function OrderHeading({ params }: { params: Params }) {
  const order = await loadOrder(params)
  return (
    <>
      <Breadcrumbs items={[{ label: 'Orders & returns', href: '/account' }, { label: `Order ${order.number}` }]} />
      <h1 className={shared.title}>Order {order.number}</h1>
      <p className={shared.signedIn}>Placed on {formatWeekdayDate(order.placedAt ?? order.createdAt)}</p>
    </>
  )
}

async function OrderContent({ params }: { params: Params }) {
  const order = await loadOrder(params)
  await connection()
  const now = new Date()
  const [returns, settings, reviewable] = await Promise.all([listAccountReturns(), getSettings(), order.status === 'delivered' && order.userId ? reviewableLines(order.userId, order.number) : []])
  const view = await accountOrder(order, returns, now)
  const cs = settings.contact.clientServices
  const { phoneHref, whatsappHref } = derivedSettings(settings)
  const paid = order.payments.find((p) => p.status === 'captured') ?? null
  const late = receivedTooLate(order.payments)
  const mobile = formatMobile(order.mobile)
  const address = order.shippingAddress
  const billing = order.billingAddress
  const arrives = arrivalLabel(order.estimatedDelivery)
  const active = view.returns.filter((r) => isActiveReturn(r, now))
  const finished = view.returns.filter((r) => !isActiveReturn(r, now))

  return (
    <div className={styles.layout}>
      <StatusPanel view={view} mobile={mobile} />

      <section aria-labelledby="h-returns" className={styles.section}>
        <h2 id="h-returns" className={shared.h2}>
          Returns
        </h2>
        <ReturnsBlock view={view} />
        {active.length ? (
          <div className={styles.returns}>
            {active.map((ret) => (
              <ReturnProgress key={ret.id} ret={ret} headingLevel={3} />
            ))}
          </div>
        ) : null}
        {finished.length ? (
          <ul className={styles.finished}>
            {finished.map((ret) => (
              <li key={ret.id}>
                Return {ret.number}:{' '}
                {ret.resolution === 'exchange' ? (
                  <>exchange completed for {piecesInSentence(ret.lines.map((l) => l.name))}.</>
                ) : (
                  <>
                    <Amount value={ret.refundAmount} /> refunded for {piecesInSentence(ret.lines.map((l) => l.name))}
                    {ret.refundedAt ? ` on ${formatDayMonth(ret.refundedAt)}` : ''}.
                  </>
                )}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {reviewable.length ? <ReviewsBlock orderNumber={order.number} lines={reviewable} /> : null}

      <div className={styles.split}>
        <OrderSummary
          lines={view.lines.map((l) => ({ ...l, href: l.href ?? undefined }))}
          totals={orderTotals(order, shopRules(settings))}
          discountLabel={orderDiscountLabel(order)}
          deliveryLabel={
            order.status === 'delivered' || order.status === 'cancelled' || view.headline === DELIVERY_DELAYED
              ? order.deliveryMethod === 'express'
                ? 'Express delivery'
                : 'Delivery'
              : deliveryRowLabel(order.deliveryMethod, arrives)
          }
        />

        <section aria-labelledby="h-details" className={styles.section}>
          <h2 id="h-details" className="visually-hidden">
            Delivery and payment
          </h2>
          <dl className={styles.facts}>
            <div className={styles.fact}>
              <dt className={styles.factLabel}>Delivery address</dt>
              <dd className={styles.factValue}>
                {address.fullName}
                <br />
                {address.line1}
                <br />
                {address.line2}
                <br />
                {address.city}, {address.stateName} <span className="num">{address.pin}</span>
                {address.landmark ? (
                  <span className={styles.factNote}>Landmark: {address.landmark}</span>
                ) : null}
                <span className={styles.factNote}>
                  Mobile <span className="num">{mobile}</span>
                </span>
              </dd>
            </div>
            <div className={styles.fact}>
              <dt className={styles.factLabel}>Delivery</dt>
              <dd className={styles.factValue}>
                {order.deliveryMethod === 'express' ? 'Express delivery' : 'Standard delivery'} with {courierInSentence(view.parcel.carrier ?? usualCourier(settings.delivery))}
                <span className={styles.factNote}>
                  {order.deliveryFee ? (
                    <>
                      <Price amount={order.deliveryFee} size="sm" className={styles.inline} /> delivery charge
                    </>
                  ) : (
                    'Free delivery'
                  )}
                </span>
              </dd>
            </div>
            <div className={styles.fact}>
              <dt className={styles.factLabel}>Payment</dt>
              <dd className={styles.factValue}>
                {order.paymentMethod === 'cod' ? (
                  order.status === 'cancelled' ? (
                    'Cash on delivery. You have not been charged.'
                  ) : (
                    <>
                      {order.status === 'delivered' ? 'Paid' : 'Pay'} <Price amount={order.total} className={styles.inline} /> in cash on
                      delivery
                      {order.codFee ? (
                        <span className={styles.factNote}>
                          Includes the <Price amount={order.codFee} size="sm" className={styles.inline} /> cash on delivery fee
                        </span>
                      ) : null}
                    </>
                  )
                ) : paid ? (
                  <>
                    Paid <Price amount={order.total} className={styles.inline} /> by {paymentMethodName(order.paymentMethod)}
                  </>
                ) : late ? (
                  <>
                    Your payment of <Price amount={late} className={styles.inline} /> was received after the order was cancelled, so it will be
                    refunded in full
                  </>
                ) : (
                  // An order cancelled because the time to pay ran out: nothing was taken.
                  'Not paid. You have not been charged.'
                )}
                {paid && paid.method !== 'cod' ? <span className={styles.factNote}>{paymentMethodDetail(paid)}</span> : null}
              </dd>
            </div>
            <div className={styles.fact}>
              <dt className={styles.factLabel}>GST invoice</dt>
              <dd className={styles.factValue}>
                {isDispatched(order.status) ? (
                  <>
                    Invoice {invoiceNumber(order.number, order.placedAt ?? order.createdAt)}
                    <span className={styles.factNote}>
                      <Link href={`/invoice/${order.number}`} prefetch={false}>
                        View and print<span className="visually-hidden"> the GST invoice for order {order.number}</span>
                      </Link>
                    </span>
                  </>
                ) : order.status === 'cancelled' ? (
                  'Invoices are not issued for cancelled orders.'
                ) : (
                  'Available to download once your order is dispatched.'
                )}
                {order.gstin ? <span className={styles.factNote}>Business invoice for GSTIN {order.gstin}</span> : null}
                {billing ? (
                  <span className={styles.factNote}>
                    Billed to {billing.fullName}, {billing.city}, {billing.stateName}
                  </span>
                ) : null}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      <p className={styles.help}>
        Questions about this order?{' '}
        {whatsappHref ? (
          <>
            <a href={helpHref({ whatsappHref, phoneHref }, order.number)}>Chat with us on WhatsApp</a>, or call
          </>
        ) : (
          'Call'
        )}{' '}
        <a href={phoneHref}>{cs.phone}</a>, {cs.hours}.
      </p>
    </div>
  )
}

/** What the customer may say of each item delivered (STITCHFORD.md §7), and what became of what they wrote. */
function ReviewsBlock({ orderNumber, lines }: { orderNumber: string; lines: ReviewableLine[] }) {
  return (
    <section aria-labelledby="h-reviews" className={styles.section}>
      <h2 id="h-reviews" className={shared.h2}>
        Reviews
      </h2>
      <p className={shared.muted}>Tell other customers about the fabric, the fit and the finish.</p>
      <ul className={styles.reviews}>
        {lines.map(({ orderLineId, name, review }) => (
          <li key={orderLineId} className={styles.review}>
            <span>
              <Typeset text={name} />
              {review ? <span className={styles.factNote}>{REVIEW_STATES[review.status]}</span> : null}
            </span>
            <Link href={`/account/orders/${orderNumber}/review/${orderLineId}`} className={shared.textLink}>
              {review ? 'Edit your review' : 'Write a review'}
              <span className="visually-hidden"> of {name.replace(/^The /, 'the ')}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

const REVIEW_STATES = { pending: 'Your review is being checked.', published: 'Your review is published.', rejected: 'Your review was not published.' } as const

/** Where the order is: the delivery headline, carrier and AWB, the delivery code, and the tracking steps. */
async function StatusPanel({ view, mobile }: { view: AccountOrder; mobile: string }) {
  const settings = await getSettings()
  const codeWords = deliveryCodeWords({ kind: view.codeKind, code: view.deliveryCode, mobile })
  return (
    <section aria-labelledby="h-status" className={styles.status}>
      <Selvedge />
      <div className={styles.statusBody}>
        <div className={styles.statusHead}>
          <h2 id="h-status" className={styles.headline}>
            {view.headline}
          </h2>
          {view.status === 'cancelled' ? (
            <p>This order has been cancelled. Any payment made will be refunded to your original payment method within {settings.policies.promises.refundWindow}. If you have any questions, please contact customer care.</p>
          ) : view.parcel.carrier ? (
            <CourierLine parcel={view.parcel} status={view.status} />
          ) : view.status === 'delivered' ? null : (
            <p>
              {statusName(view.status)}. We will send your tracking number as soon as {usualCourier(settings.delivery)} collects your parcel.
            </p>
          )}
          {view.headline === DELIVERY_DELAYED ? (
            <p className={shared.muted}>We are sorry for the delay. Your order was expected on {arrivalLabel(view.estimatedDelivery)}.</p>
          ) : null}
        </div>

        {isInTransit(view.status) && codeWords ? (
          <p className={`${shared.note} ${styles.code}`}>
            <Icon name="mobile" className={shared.noteIcon} />
            <span>{codeWords}</span>
          </p>
        ) : null}

        {view.timeline ? (
          <TrackingTimeline events={view.timeline.events} upcoming={view.timeline.upcoming} now={new Date()} className={styles.timeline} />
        ) : null}

        <div className={`${shared.actions} ${styles.statusActions}`}>
          {isDispatched(view.status) ? (
            <Button href={`/invoice/${view.number}`} variant="secondary">
              Download GST invoice
            </Button>
          ) : null}
          <a href={helpHref(derivedSettings(settings), view.number)} className={shared.textLink}>
            Get help with this order
          </a>
        </div>
      </div>
    </section>
  )
}

/** Return or exchange while the window is open (with its closing date), and the day it closed once it has. */
function ReturnsBlock({ view }: { view: AccountOrder }) {
  if (view.status === 'cancelled') return null
  const noReturns = noReturnsIn(view.lines)
  if (!view.deliveredAt) {
    return (
      <p className={styles.body}>
        {noReturns === 'all' ? NO_RETURNS_ORDER : `Free returns within ${view.returnDays} days of delivery, with doorstep pickup${noReturns ? ', except on items marked as not returnable' : ''}.`} Once your order arrives, you can
        request a return or exchange here.
      </p>
    )
  }
  if (view.returnsOpen && view.returnable.length) {
    return (
      <div className={styles.returnOpen}>
        <p className={styles.body}>
          {noReturns === 'all'
            ? `${NO_RETURNS_ORDER} Please request a return by ${formatWeekdayDate(view.returnsCloseOn!)}.`
            : `Free returns and exchanges until ${formatWeekdayDate(view.returnsCloseOn!)}, with doorstep pickup${noReturns ? ', except on items marked as not returnable' : ''}.`}
        </p>
        <Button href={`/account/orders/${view.number}/return`}>Return or exchange</Button>
      </div>
    )
  }
  if (view.returnsOpen) {
    return <p className={styles.body}>All items in this order have been returned or have a return in progress.</p>
  }
  return <p className={styles.body}>The return window closed on {formatWeekdayDate(view.returnsCloseOn!)}. If an item has a manufacturing defect, please contact customer care.</p>
}

function HeadingPlaceholder() {
  return (
    <div className={shared.headingPlaceholder} aria-hidden="true">
      <span className={shared.signedInPlaceholder} />
      <span className={shared.titlePlaceholder} />
      <span className={shared.signedInPlaceholder} />
    </div>
  )
}

function OrderPlaceholder() {
  return (
    <div className={styles.layout} aria-busy="true">
      <span className="visually-hidden">Loading your order</span>
      <div className={styles.placeholderPanel}>
        <Skeleton width="50%" height={44} />
        <Skeleton width={260} height={16} />
        <Skeleton lines={5} height={18} />
      </div>
      <Skeleton width={220} height={28} />
      <Skeleton lines={2} height={18} />
    </div>
  )
}
