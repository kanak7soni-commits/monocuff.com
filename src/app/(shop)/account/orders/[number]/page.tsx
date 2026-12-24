import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { connection } from 'next/server'
import { cache, Suspense } from 'react'
import { cancelWithCare, onlineCancellation } from '@/lib/cancel-online'
import { courierInSentence, usualCourier } from '@/lib/courier'
import { formatDate, formatWeekdayDate } from '@/lib/dates'
import { pageMetadata } from '@/lib/metadata'
import { exceptClause, limitedOrderSentence, limitedReturnsIn, pickupClause, returnsAndExchangesPhrase, returnsPhrase, sendingSentences, sentenceCase } from '@/lib/return-terms'
import { DELIVERY_DELAYED, deliveryRow, isInTransit, NOT_DELIVERED, notDeliveredNote, statusName } from '@/lib/order-status'
import { outForDeliveryOn } from '@/lib/parcels'
import { customerHasInvoice, handedOverAtStall, isReplacement } from '@/lib/office-orders'
import { cancelledRefund, orderMoney } from '@/lib/order-payment'
import { streetLines, townAndState } from '@/lib/address'
import { arrivalLabel, orderDiscountLabel, orderTotals } from '@/lib/order-summary'
import { isOrderNumber } from '@/lib/ids'
import { listAccountReturns } from '@/server/account'
import { formatMobile } from '@/server/auth'
import { creditNotesOf } from '@/server/invoices'
import { cancelledBecause, getOrderForViewer } from '@/server/orders'
import { reviewableLines, type ReviewableLine } from '@/server/reviews'
import { shopRules } from '@/lib/shop-rules'
import { derivedSettings } from '@/lib/site/settings'
import { getSettings } from '@/server/site'
import { Breadcrumbs } from '@/ui/Breadcrumbs'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { OrderSummary } from '@/ui/OrderSummary'
import { CourierLine } from '@/ui/ParcelWords'
import { Price } from '@/ui/Price'
import { Selvedge } from '@/ui/Selvedge'
import { Skeleton } from '@/ui/Skeleton'
import { TrackingTimeline } from '@/ui/TrackingTimeline'
import { Typeset } from '@/ui/Typeset'
import { AccountFrame } from '../../AccountFrame'
import { accountOrder, isActiveReturn, type AccountOrder } from '../../orders-data'
import { CancelOwnOrder } from './CancelOwnOrder'
import { PaymentFact } from './PaymentFact'
import { FinishedReturn, ReturnProgress } from '../../ReturnProgress'
import { helpHref, orderCodeWords, requireAccount } from '../../shared'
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
      <p className={shared.signedIn}>Placed on {formatDate(order.placedAt ?? order.createdAt)}</p>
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
  const { phoneHref, whatsappHref, hours } = derivedSettings(settings)
  const money = orderMoney(order, settings.policies.promises)
  const mobile = formatMobile(order.mobile)
  const address = order.shippingAddress
  const billing = order.billingAddress
  const hasItsInvoice = customerHasInvoice({ ...order, parcel: order.shipment?.state })
  const cancel = onlineCancellation(order, settings.policies, money)
  const active = view.returns.filter((r) => isActiveReturn(r, now))
  const finished = view.returns.filter((r) => !isActiveReturn(r, now))

  return (
    <div className={styles.layout}>
      <StatusPanel
        view={view}
        mobile={mobile}
        invoice={hasItsInvoice}
        cancel={cancel}
        cancelNote={cancelWithCare({ ...order, parcel: order.shipment?.state }, cancel)}
        ended={order.status === 'cancelled' ? { ...(await cancelledBecause(order)), refund: cancelledRefund(order, money, settings.policies.promises) } : null}
      />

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
                  <FinishedReturn ret={ret} free={Boolean(order.replaces)} />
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
          deliveryLabel={deliveryRow({ ...order, parcel: order.shipment?.state, outOn: outForDeliveryOn(order.shipment?.events) }, now)}
        />

        <section aria-labelledby="h-details" className={styles.section}>
          <h2 id="h-details" className="visually-hidden">
            Delivery and payment
          </h2>
          <dl className={styles.facts}>
            <div className={styles.fact}>
              {/* A sale handed over at a stall was made without an address. */}
              <dt className={styles.factLabel}>{address.line1 ? 'Delivery address' : 'Contact details'}</dt>
              <dd className={styles.factValue}>
                <span className={styles.addressLine}>{address.fullName}</span>
                {address.line1 ? (
                  <>
                    {streetLines(address).map((line) => (
                      <span key={line} className={styles.addressLine}>
                        {line}
                      </span>
                    ))}
                    {townAndState(address)} <span className="num">{address.pin}</span>
                    {address.landmark ? (
                      <span className={styles.factNote}>Landmark: {address.landmark}</span>
                    ) : null}
                  </>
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
                <PaymentFact order={order} windows={settings.policies.promises} />
              </dd>
            </div>
            {isReplacement(order) ? null : (
              <div className={styles.fact}>
                <dt className={styles.factLabel}>GST invoice</dt>
                <dd className={styles.factValue}>
                  {hasItsInvoice ? (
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
                      Billed to {billing.fullName}, {townAndState(billing)}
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
        <a href={phoneHref}>
          <Typeset text={cs.phone} />
        </a>
        , <Typeset text={hours} />.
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

const CANCELLED = {
  cancelled: 'This order has been cancelled.',
  replaced: 'You placed a new order, so this one was cancelled.',
  expired: 'The payment session for this order expired, so it was cancelled.',
}

/**
 * Where the order is: the delivery headline, carrier and AWB, the delivery code, and the tracking steps.
 * `cancel`: what happens to the payment when it is cancelled here, else `cancelNote`: how to change or cancel
 * it with customer care. `ended`: once it is cancelled, why, what becomes of its payment, and the order placed in its place.
 */
async function StatusPanel({ view, mobile, invoice, cancel, cancelNote, ended }: { view: AccountOrder; mobile: string; invoice: boolean; cancel: string | null; cancelNote: string | null; ended: { reason: keyof typeof CANCELLED; newer: string | null; refund: string } | null }) {
  const settings = await getSettings()
  const codeWords = orderCodeWords(view, mobile)
  return (
    <section aria-labelledby="h-status" className={styles.status}>
      <Selvedge />
      <div className={styles.statusBody}>
        <div className={styles.statusHead}>
          <h2 id="h-status" tabIndex={-1} className={styles.headline}>
            {view.headline}
          </h2>
          {ended ? (
            <p>
              {CANCELLED[ended.reason]} {ended.refund} If you have any questions, please contact customer care.
            </p>
          ) : view.parcel.carrier ? (
            <CourierLine parcel={view.parcel} status={view.status} />
          ) : view.status === 'delivered' || view.headline === NOT_DELIVERED ? null : (
            <p>
              {statusName(view.status)}. {view.trackingNote}
            </p>
          )}
          {cancelNote ? <p className={shared.muted}>{cancelNote}</p> : null}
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
          {ended?.newer ? (
            <Button href={`/account/orders/${ended.newer}`} variant="secondary">
              View your new order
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

/** Return or exchange while the window is open (with its closing date); then the day it closed, or that every item is back or in a return. */
function ReturnsBlock({ view }: { view: AccountOrder }) {
  if (view.status === 'cancelled') return null
  if (view.noMoreReturns) return <p className={styles.body}>{view.noMoreReturns}</p>
  const terms = view.returnTerms
  if (view.returnsByCare) return <p className={styles.body}>To return {terms.exchanges ? 'or exchange ' : ''}an item from this order, please contact customer care.</p>
  const limited = limitedReturnsIn(view.lines)
  const request = terms.exchanges ? 'a return or exchange' : 'a return'
  // Who pays the courier, when the customer sends the parcel; the promise itself says that it is collected.
  const sending = terms.by === 'customer' && (!limited?.all || limited.exchange) ? ` ${sendingSentences(terms)}` : ''
  if (!view.deliveredAt) {
    return (
      <p className={styles.body}>
        <Typeset
          text={`${limited?.all ? limitedOrderSentence(limited) : `${sentenceCase(returnsPhrase(terms, `within ${terms.days} days of delivery`))}${pickupClause(terms)}${exceptClause(limited)}.`}${sending} Once your order arrives, you can request ${request} here.`}
        />
      </p>
    )
  }
  const closes = formatWeekdayDate(view.returnsCloseOn!)
  return (
    <div className={styles.returnOpen}>
      <p className={styles.body}>
        <Typeset
          text={
            limited?.all
              ? `${limitedOrderSentence(limited)}${sending} Please request ${limited.exchange ? request : 'a return'} by ${closes}.`
              : `${sentenceCase(returnsAndExchangesPhrase(terms, `until ${closes}`))}${pickupClause(terms)}${exceptClause(limited)}.${sending}`
          }
        />
      </p>
      <Button href={`/account/orders/${view.number}/return`}>{terms.exchanges ? 'Return or exchange' : 'Return an item'}</Button>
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
