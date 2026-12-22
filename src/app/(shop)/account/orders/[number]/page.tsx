import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { connection } from 'next/server'
import { cache, Suspense } from 'react'
import { onlineCancellation } from '@/lib/cancel-online'
import { courierInSentence, usualCourier } from '@/lib/courier'
import { formatDayMonth, formatWeekdayDate } from '@/lib/dates'
import { pageMetadata } from '@/lib/metadata'
import { receivedTooLate } from '@/lib/refunds'
import { exceptClause, limitedOrderSentence, limitedReturnsIn, returnsAndExchangesPhrase, returnsPhrase, sentenceCase } from '@/lib/return-terms'
import { DELIVERY_DELAYED, deliveryRow, isInTransit, NOT_DELIVERED, notDeliveredNote, statusName } from '@/lib/order-status'
import { customerHasInvoice, handedOverAtStall, isReplacement, OFFICE_PROVIDER, paidOnDelivery } from '@/lib/office-orders'
import { streetLines, townAndState } from '@/lib/address'
import { arrivalLabel, orderDiscountLabel, orderTotals, paidBy, paymentMethodDetail, piecesInSentence } from '@/lib/order-summary'
import { isOrderNumber } from '@/lib/ids'
import { listAccountReturns } from '@/server/account'
import { formatMobile } from '@/server/auth'
import { creditNotesOf } from '@/server/invoices'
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
import { CancelOwnOrder } from './CancelOwnOrder'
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
  const [returns, settings, creditNotes, reviewable] = await Promise.all([
    listAccountReturns(),
    getSettings(),
    creditNotesOf(order.id),
    order.status === 'delivered' && order.userId ? reviewableLines(order.userId, order.number) : [],
  ])
  const view = await accountOrder(order, returns, now)
  const cs = settings.contact.clientServices
  const { phoneHref, whatsappHref } = derivedSettings(settings)
  const paid = order.payments.find((p) => p.status === 'captured') ?? null
  const late = receivedTooLate(order.payments)
  const mobile = formatMobile(order.mobile)
  const address = order.shippingAddress
  const billing = order.billingAddress
  const active = view.returns.filter((r) => isActiveReturn(r, now))
  const finished = view.returns.filter((r) => !isActiveReturn(r, now))

  return (
    <div className={styles.layout}>
      <StatusPanel view={view} mobile={mobile} invoice={customerHasInvoice(order)} cancel={onlineCancellation(order, settings.policies)} />

      {view.status === 'cancelled' && !view.returns.length ? null : (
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
                  Return <span className="unbroken">{ret.number}</span>:{' '}
                  {ret.status === 'closed' ? (
                    order.replaces ? 'closed.' : 'closed, with no refund due.'
                  ) : ret.resolution === 'exchange' ? (
                    <>exchange completed for {piecesInSentence(ret.lines.map((l) => l.name))}.</>
                  ) : (
                    <>
                      <Amount value={ret.refundAmount} /> refunded for {piecesInSentence(ret.lines.filter((l) => l.accepted !== false && !l.exchangeSize).map((l) => l.name))}
                      {ret.refundedAt ? ` on ${formatDayMonth(ret.refundedAt)}` : ''}.
                    </>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      )}

      {reviewable.length ? <ReviewsBlock orderNumber={order.number} lines={reviewable} /> : null}

      <div className={styles.split}>
        <OrderSummary
          lines={view.lines.map((l) => ({ ...l, href: l.href ?? undefined }))}
          totals={orderTotals(order, shopRules(settings))}
          discountLabel={orderDiscountLabel(order)}
          deliveryLabel={deliveryRow({ ...order, parcel: order.shipment?.state }, now)}
        />

        <section aria-labelledby="h-details" className={styles.section}>
          <h2 id="h-details" className="visually-hidden">
            Delivery and payment
          </h2>
          <dl className={styles.facts}>
            <div className={styles.fact}>
              <dt className={styles.factLabel}>Delivery address</dt>
              <dd className={styles.factValue}>
                <span className={styles.addressLine}>{address.fullName}</span>
                {streetLines(address).map((line) => (
                  <span key={line} className={styles.addressLine}>
                    {line}
                  </span>
                ))}
                {townAndState(address)} {address.pin ? <span className="num">{address.pin}</span> : null}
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
                {handedOverAtStall(order) ? (
                  'Handed over at our stall'
                ) : (
                  <>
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
                  </>
                )}
              </dd>
            </div>
            <div className={styles.fact}>
              <dt className={styles.factLabel}>Payment</dt>
              <dd className={styles.factValue}>
                {isReplacement(order) ? (
                  <>
                    Free of charge
                    {order.replaces ? <span className={styles.factNote}>A replacement for order {order.replaces}</span> : null}
                  </>
                ) : order.paymentMethod === 'cod' ? (
                  order.status === 'cancelled' ? (
                    'Cash on delivery. You have not been charged.'
                  ) : (
                    <>
                      {order.status === 'delivered' ? 'Paid' : 'Pay'} <Price amount={order.total} className={styles.inline} />{' '}
                      {paidOnDelivery(order.payments)}
                      {order.codFee ? (
                        <span className={styles.factNote}>
                          Includes the <Price amount={order.codFee} size="sm" className={styles.inline} /> cash on delivery fee
                        </span>
                      ) : null}
                    </>
                  )
                ) : paid ? (
                  <>
                    Paid <Price amount={order.total} className={styles.inline} /> {paidBy(order.paymentMethod)}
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
                {paid && paid.method !== 'cod' && paid.provider !== OFFICE_PROVIDER ? <span className={styles.factNote}>{paymentMethodDetail(paid)}</span> : null}
              </dd>
            </div>
            {isReplacement(order) ? null : (
              <div className={styles.fact}>
                <dt className={styles.factLabel}>GST invoice</dt>
                <dd className={styles.factValue}>
                  {customerHasInvoice(order) ? (
                    <>
                      {order.invoiceNumber ? `Invoice ${order.invoiceNumber}` : 'Available to download'}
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
                  {creditNotes.map((note) => (
                    <span key={note.id} className={styles.factNote}>
                      Credit note {note.number}, <Price amount={note.amount} size="sm" className={styles.inline} />.{' '}
                      <Link href={`/invoice/${order.number}/credit-notes/${note.id}`} prefetch={false}>
                        View and print<span className="visually-hidden"> credit note {note.number}</span>
                      </Link>
                    </span>
                  ))}
                  {order.gstin ? <span className={styles.factNote}>Business invoice for GSTIN {order.gstin}</span> : null}
                  {billing ? (
                    <span className={styles.factNote}>
                      Billed to {billing.fullName}, {billing.city}, {billing.stateName}
                    </span>
                  ) : null}
                </dd>
              </div>
            )}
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
async function StatusPanel({ view, mobile, invoice, cancel }: { view: AccountOrder; mobile: string; invoice: boolean; cancel: string | null }) {
  const settings = await getSettings()
  const codeWords = deliveryCodeWords({ kind: view.codeKind, code: view.deliveryCode, mobile, byEmail: view.codeByEmail, again: view.codeAgain })
  return (
    <section aria-labelledby="h-status" className={styles.status}>
      <Selvedge />
      <div className={styles.statusBody}>
        <div className={styles.statusHead}>
          <h2 id="h-status" tabIndex={-1} className={styles.headline}>
            {view.headline}
          </h2>
          {view.status === 'cancelled' ? (
            <p>This order has been cancelled. Any payment made will be refunded to your original payment method within {settings.policies.promises.refundWindow}. If you have any questions, please contact customer care.</p>
          ) : view.parcel.carrier ? (
            <CourierLine parcel={view.parcel} status={view.status} />
          ) : view.status === 'delivered' || view.headline === NOT_DELIVERED ? null : (
            <p>
              {statusName(view.status)}. We will send your tracking number as soon as {usualCourier(settings.delivery)} collects your parcel.
            </p>
          )}
          {view.headline === NOT_DELIVERED ? <p>{notDeliveredNote(view.parcel.carrier !== null)}</p> : null}
          {view.headline === DELIVERY_DELAYED ? (
            <p className={shared.muted}>We are sorry for the delay. Your order was expected on {arrivalLabel(view.estimatedDelivery)}.</p>
          ) : null}
        </div>

        {isInTransit(view.status) && view.headline !== NOT_DELIVERED && codeWords ? (
          <p className={`${shared.note} ${styles.code}`}>
            <Icon name="mobile" className={shared.noteIcon} />
            <span>{codeWords}</span>
          </p>
        ) : null}

        {view.timeline ? (
          <TrackingTimeline events={view.timeline.events} upcoming={view.timeline.upcoming} now={new Date()} className={styles.timeline} />
        ) : null}

        <div className={`${shared.actions} ${styles.statusActions}`}>
          {invoice ? (
            <Button href={`/invoice/${view.number}`} variant="secondary">
              Download GST invoice
            </Button>
          ) : null}
          {cancel ? <CancelOwnOrder number={view.number} money={cancel} /> : null}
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
  if (view.returnsByCare) return <p className={styles.body}>To return or exchange an item from this order, please contact customer care.</p>
  const limited = limitedReturnsIn(view.lines)
  const terms = view.returnTerms
  const request = terms.exchanges ? 'a return or exchange' : 'a return'
  if (!view.deliveredAt) {
    return (
      <p className={styles.body}>
        <Typeset
          text={`${limited?.all ? limitedOrderSentence(limited) : `${sentenceCase(returnsPhrase(terms, `within ${terms.days} days of delivery`))}, with doorstep pickup${exceptClause(limited)}.`} Once your order arrives, you can request ${request} here.`}
        />
      </p>
    )
  }
  if (view.returnsOpen && view.returnable.length) {
    const closes = formatWeekdayDate(view.returnsCloseOn!)
    return (
      <div className={styles.returnOpen}>
        <p className={styles.body}>
          <Typeset
            text={
              limited?.all
                ? `${limitedOrderSentence(limited)} Please request ${limited.exchange ? request : 'a return'} by ${closes}.`
                : `${sentenceCase(returnsAndExchangesPhrase(terms, `until ${closes}`))}, with doorstep pickup${exceptClause(limited)}.`
            }
          />
        </p>
        <Button href={`/account/orders/${view.number}/return`}>{terms.exchanges ? 'Return or exchange' : 'Return an item'}</Button>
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
