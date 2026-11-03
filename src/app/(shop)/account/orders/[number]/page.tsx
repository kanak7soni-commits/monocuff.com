import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { connection } from 'next/server'
import { cache, Suspense } from 'react'
import { formatDayMonth, formatWeekdayDate } from '@/lib/dates'
import { pageMetadata } from '@/lib/metadata'
import { invoiceNumber } from '@/lib/invoice'
import { isDispatched, isInTransit } from '@/lib/order-status'
import { arrivalLabel, deliveryRowLabel, itemNames, orderTotals, paymentMethodDetail, paymentMethodName } from '@/lib/order-summary'
import { isOrderNumber } from '@/lib/ids'
import { listAccountReturns } from '@/server/account'
import { formatMobile } from '@/server/auth'
import { getOrderForViewer } from '@/server/orders'
import { shopRules } from '@/lib/shop-rules'
import { derivedSettings } from '@/lib/site/settings'
import { getSettings } from '@/server/site'
import { Breadcrumbs } from '@/ui/Breadcrumbs'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { OrderSummary } from '@/ui/OrderSummary'
import { Price } from '@/ui/Price'
import { Selvedge } from '@/ui/Selvedge'
import { Skeleton } from '@/ui/Skeleton'
import { TrackingTimeline } from '@/ui/TrackingTimeline'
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
    description: 'Delivery and tracking, the items, the GST invoice and returns for one of your orders.',
    path: valid ? `/account/orders/${number}` : '/account',
    noIndex: true,
    siteName: settings.store.name,
    sides: settings.sides,
  })
}

/**
 * One order in the account: where it is (tracking and the delivery code), returns while the
 * 30-day window is open and repairs after it, the order summary, delivery address, payment and
 * the GST invoice. Only the customer who placed it can open it; anyone else gets the 404 page.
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
  const [returns, settings] = await Promise.all([listAccountReturns(), getSettings()])
  const view = await accountOrder(order, returns, now)
  const cs = settings.contact.clientServices
  const { phoneHref, whatsappHref } = derivedSettings(settings)
  const paid = order.payments.find((p) => p.status === 'captured') ?? null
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
          Returns and repairs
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
                  <>exchanged {inSentence(ret.lines.map((l) => l.name))}.</>
                ) : (
                  <>
                    <Amount value={ret.refundAmount} /> refunded for {inSentence(ret.lines.map((l) => l.name))}
                    {ret.refundedAt ? ` on ${formatDayMonth(ret.refundedAt)}` : ''}.
                  </>
                )}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <div className={styles.split}>
        <OrderSummary
          lines={view.lines.map((l) => ({ ...l, href: l.href ?? undefined }))}
          totals={orderTotals(order, shopRules(settings))}
          deliveryLabel={
            order.status === 'delivered' || order.status === 'cancelled' || view.headline === 'Running late'
              ? order.deliveryMethod === 'express'
                ? 'Express delivery'
                : 'Delivery'
              : deliveryRowLabel(order.deliveryMethod, arrives)
          }
          giftWrap={order.giftWrap}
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
                {order.deliveryMethod === 'express' ? 'Express delivery' : 'Standard delivery'} with {view.carrier ?? settings.delivery.carrier}
                <span className={styles.factNote}>
                  {order.deliveryFee ? (
                    <>
                      <Price amount={order.deliveryFee} size="sm" className={styles.inline} /> delivery charge
                    </>
                  ) : (
                    'Free delivery'
                  )}
                  {order.giftWrap ? ', gift-wrapped with a handwritten card' : ''}
                </span>
                {order.giftWrap && order.giftNote ? <span className={styles.giftNote}>{order.giftNote}</span> : null}
              </dd>
            </div>
            <div className={styles.fact}>
              <dt className={styles.factLabel}>Payment</dt>
              <dd className={styles.factValue}>
                {order.paymentMethod === 'cod' ? (
                  order.status === 'cancelled' ? (
                    'Cash on delivery. Nothing was paid.'
                  ) : (
                    <>
                      {order.status === 'delivered' ? 'Paid' : 'To pay'} <Price amount={order.total} className={styles.inline} /> in cash on
                      delivery
                    </>
                  )
                ) : paid ? (
                  <>
                    Paid <Price amount={order.total} className={styles.inline} /> by {paymentMethodName(order.paymentMethod)}
                  </>
                ) : (
                  // An order cancelled because the time to pay ran out: nothing was taken.
                  'Not paid. No money was taken.'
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
                  'There is no invoice for a cancelled order.'
                ) : (
                  'Ready to download once your order is dispatched.'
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
        Questions about this order? <a href={helpHref(whatsappHref, order.number)}>Chat with a client advisor on WhatsApp</a>, or call{' '}
        <a href={phoneHref}>{cs.phone}</a>, {cs.hours}.
      </p>
    </div>
  )
}

/** Where the order is: the delivery headline, carrier and AWB, the delivery code, and the tracking steps. */
async function StatusPanel({ view, mobile }: { view: AccountOrder; mobile: string }) {
  const settings = await getSettings()
  return (
    <section aria-labelledby="h-status" className={styles.status}>
      <Selvedge />
      <div className={styles.statusBody}>
        <div className={styles.statusHead}>
          <h2 id="h-status" className={styles.headline}>
            {view.headline}
          </h2>
          {view.status === 'cancelled' ? (
            <p>This order was cancelled. If you have a question about it, please chat with a client advisor.</p>
          ) : view.carrier && view.awb ? (
            <p>
              {view.status === 'delivered' ? 'Delivered by' : view.status === 'out_for_delivery' ? 'Out for delivery with' : 'Shipped with'}{' '}
              {view.carrier}, AWB <span className="num">{view.awb}</span>
            </p>
          ) : view.status === 'delivered' ? null : (
            <p>
              {view.sentence} We send the tracking number as soon as {settings.delivery.carrier} collects your parcel.
            </p>
          )}
          {view.headline === 'Running late' ? (
            <p className={shared.muted}>We expected to deliver it on {arrivalLabel(view.estimatedDelivery)}.</p>
          ) : null}
        </div>

        {isInTransit(view.status) ? (
          <p className={`${shared.note} ${styles.code}`}>
            <Icon name="mobile" className={shared.noteIcon} />
            <span>
              {view.deliveryCode ? (
                <>
                  Your delivery code is <strong className="num">{view.deliveryCode}</strong>. Share it with the courier to receive your parcel; we
                  also send it to <span className="num">{mobile}</span> on the day of delivery.
                </>
              ) : (
                <>
                  On the day of delivery we send a one-time code to <span className="num">{mobile}</span>. Share it with the courier to receive
                  your parcel.
                </>
              )}
            </span>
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
          <a href={helpHref(derivedSettings(settings).whatsappHref, view.number)} className={shared.textLink}>
            Get help with this order
          </a>
        </div>
      </div>
    </section>
  )
}

/** Return or exchange while the window is open (with its closing date); repairs once it has closed. */
function ReturnsBlock({ view }: { view: AccountOrder }) {
  if (view.status === 'cancelled') return null
  if (!view.deliveredAt) {
    return (
      <p className={styles.body}>
        Free returns within {view.returnDays} days of delivery, with doorstep pickup. Once your order arrives, you can
        request a return or exchange here.
      </p>
    )
  }
  if (view.returnsOpen && view.returnable.length) {
    return (
      <div className={styles.returnOpen}>
        <p className={styles.body}>
          Free returns and exchanges until {formatWeekdayDate(view.returnsCloseOn!)}, with doorstep pickup.
        </p>
        <Button href={`/account/orders/${view.number}/return`}>Return or exchange</Button>
      </div>
    )
  }
  if (view.returnsOpen) {
    return <p className={styles.body}>Every item in this order has been returned or is on its way back to us.</p>
  }
  return (
    <div className={styles.returnOpen}>
      <p className={styles.body}>
        The return window closed on {formatWeekdayDate(view.returnsCloseOn!)}. We alter and repair what we make for as long as you wear
        it, charging only for materials and the tailor&rsquo;s time.
      </p>
      {view.alterable ? (
        <Button href="/services/fittings#repairs" variant="secondary">
          Book a repair
        </Button>
      ) : null}
    </div>
  )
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

/** "the Atelier Shirt", "the Pinafore and the Atelier Shirt": the pieces of a finished return, in the middle of a sentence. */
function inSentence(names: readonly string[]): string {
  return itemNames(names).replace(/^The /, 'the ')
}
