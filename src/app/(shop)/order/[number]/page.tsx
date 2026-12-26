import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { connection } from 'next/server'
import { Suspense, type ReactNode } from 'react'
import { courierInSentence, parcelCodeKind, parcelCourier, usualCourier } from '@/lib/courier'
import { dispatchDate } from '@/lib/delivery'
import { givenName } from '@/lib/given-name'
import { pageMetadata } from '@/lib/metadata'
import { formatINR } from '@/lib/money'
import { cancelledRefund, orderMoney } from '@/lib/order-payment'
import {
  arrivalLabel,
  bankReversal,
  itemNames,
  orderDiscountLabel,
  orderSummaryRows,
  orderTotals,
  paidBy,
} from '@/lib/order-summary'
import { COD_CHECK_NOTE } from '@/lib/pay-methods'
import { doesNotFitSentence, limitedItemsSentence, limitedOrderSentence, limitedReturnsIn, returnsAndExchangesPhrase, sentenceCase } from '@/lib/return-terms'
import { cardImageSizes, lowStockOf, stockLine, type LowStock } from '@/lib/product-display'
import { isOrderNumber } from '@/lib/ids'
import { awaitsConfirming, cashToCollect, customerHasInvoice, OFFICE_PROVIDER, paidOnDelivery } from '@/lib/office-orders'
import { orderReturnTerms } from '@/lib/invoice'
import { shopRules } from '@/lib/shop-rules'
import { updatesPhrase } from '@/lib/updates'
import { derivedSettings } from '@/lib/site/settings'
import { thanksByName } from '@/lib/site/wording'
import { homeSide } from '@/lib/sides'
import { deliveryHeadline, deliveryRow, isComingBack, isDispatched, NOT_DELIVERED, notDeliveredNote } from '@/lib/order-status'
import { outForDeliveryOn } from '@/lib/parcels'
import { railPlan } from '@/lib/rails'
import { istDay } from '@/lib/working-days'
import { getAllProductSlugs, getProduct, getProductSlugs, getStock, listProducts, type ProductCardData } from '@/server/catalog'
import { cancelledBecause, formatMobile, getOrderForViewer, type OrderView } from '@/server/orders'
import { getCompleteTheLook, sideOf } from '@/server/related'
import { deliveredOn, returnsOver } from '@/server/returns'
import { reaches } from '@/server/senders'
import { byMobile, sendsOnWhatsapp } from '@/server/senders/updates'
import { getViewer } from '@/server/session'
import { getSettings } from '@/server/site'
import { getShopScope } from '@/server/site/sides'
import { Button } from '@/ui/Button'
import { InlineText } from '@/ui/ContentPage/InlineText'
import { OrderSummary } from '@/ui/OrderSummary'
import { CourierLine } from '@/ui/ParcelWords'
import { railParts, railSection } from '@/ui/RailForms'
import { Price } from '@/ui/Price'
import { ProductCard } from '@/ui/ProductCard'
import { ProductGrid } from '@/ui/ProductGrid'
import { Selvedge } from '@/ui/Selvedge'
import { signInFor } from '@/ui/SignInForm/start'
import { Skeleton } from '@/ui/Skeleton'
import { Typeset } from '@/ui/Typeset'
import { CreateAccountLink } from './CreateAccountLink'
import { WhatsappUpdates } from './WhatsappUpdates'
import styles from './order.module.css'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings()
  return pageMetadata({
    title: 'Order confirmation',
    description: 'Your order number, delivery details and payment summary.',
    path: '/order',
    noIndex: true,
    store: settings.store,
  })
}

type Params = Promise<{ number: string }>

const PLACED = ['confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered']
const GRID = { phone: 2, tablet: 2, desktop: 4 } as const

/**
 * The order confirmation (OrderConfirmation board): thanks by first name, the order number, the
 * delivery date, address and payment, what happens next, the order summary and "You may also
 * like". Only the shopper who placed the order sees it (signed in, or in the same browser);
 * anyone else gets the 404.
 */
export default function OrderPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<OrderPlaceholder />}>
      <OrderContent params={params} />
    </Suspense>
  )
}

async function OrderContent({ params }: { params: Params }) {
  const { number } = await params
  await connection()
  if (!isOrderNumber(number)) notFound()
  const order = await getOrderForViewer(number)
  if (!order) notFound()

  if (order.status === 'pending_payment') {
    const latest = order.payments[0]
    if (latest) redirect(`/checkout/pay/${latest.id}`)
    notFound()
  }
  // An order staff took, or sent as a replacement, never came through checkout: its page is the account's.
  if (order.source !== 'shop') redirect(`/account/orders/${order.number}`)
  if (order.status === 'cancelled') {
    return <NotCompleted order={order} {...await cancelledBecause(order)} />
  }
  if (!PLACED.includes(order.status)) notFound()

  return <Confirmation order={order} />
}

async function Confirmation({ order }: { order: OrderView }) {
  // The store's promises and contact details now (Settings in the office); the return window is the order's own.
  const settings = await getSettings()
  const { contact } = settings
  // The headings, and a sentence of the owner's own (Site, Standard wording).
  const words = settings.words.order
  const cs = contact.clientServices
  const { phoneHref, whatsappHref, hours } = derivedSettings(settings)
  const rules = shopRules(settings)
  // Once dispatched, the parcel's own courier and delivery code; before then, what the settings say now.
  const parcel = isDispatched(order.status) ? order.shipment : null
  const delivered = order.status === 'delivered'
  // Where its parcel is, when it has one: one coming back to the shop, or back with it, brings no delivery.
  const state = { status: order.status, estimatedDelivery: order.estimatedDelivery, deliveredAt: deliveredOn(order), outOn: outForDeliveryOn(order.shipment?.events), parcel: order.shipment?.state }
  const comingBack = isComingBack(state)
  const codeKind = parcelCodeKind(parcel, settings.delivery.deliveryCode)
  const firstName = givenName(order.customerName) ?? ''
  const mobile = formatMobile(order.mobile)
  const placedAt = order.placedAt ?? order.createdAt
  const dispatchBy = dispatchDay(order, dispatchDate(placedAt, rules, order.deliveryMethod))
  const isCod = order.paymentMethod === 'cod'
  const paid = order.payments.find((p) => p.status === 'captured') ?? null
  const money = orderMoney(order, settings.policies.promises)
  const hasItsInvoice = customerHasInvoice({ ...order, parcel: order.shipment?.state })
  const signedIn = Boolean(order.userId)
  const a = order.shippingAddress
  const limited = limitedReturnsIn(order.lines)
  const terms = orderReturnTerms(order, settings.policies)
  const [rows, active, onSale] = await Promise.all([orderSummaryRows(order.lines), getAllProductSlugs(), getProductSlugs()])
  // Order lines are what was sold and always show; a piece whose side is turned off keeps its
  // photograph, name and price, without a link to a page that is not on the shop (§13.4). (Other
  // lines link as they always did.)
  const hidden = new Set(active.filter((slug) => !onSale.includes(slug)))
  const lines = rows.map((row, index) => (hidden.has(order.lines[index]!.productSlug) ? { ...row, href: undefined } : row))
  const itemCount = order.lines.reduce((n, l) => n + l.quantity, 0)
  // By name, unless there are many or one product is there twice, in two sizes or colours.
  const productNames = [...new Set(order.lines.map((l) => l.name))]
  const names = order.lines.length <= 3 && productNames.length === order.lines.length ? itemNames(productNames) : `Your ${itemCount} items`
  // Where its messages go: the email address, and the mobile number by SMS, or on WhatsApp when the
  // customer asked for that. A way no message goes is not named (src/server/senders/updates.ts).
  const toMobile = byMobile(settings, order.whatsappUpdates)
  const email = (reaches('email') && order.email) || null
  const trackingBy = updatesPhrase(toMobile, email !== null)
  // Somebody signed in has an account, though the order may not be in it: begun as a guest, with somebody else's details.
  const signsInBy = signedIn || (await getViewer())?.userId ? null : signInFor(order, reaches('sms'))

  const [recommendations, scope] = await Promise.all([
    youMayAlsoLike(order, lowStockOf(settings.policies)),
    getShopScope(),
  ])
  // While the shop sells one side a short rail takes the short-row rule's forms (SIDES.md §7.1, §13.4).
  const railDesigned = scope.only !== null
  const lone = railDesigned && recommendations.length === 1 ? await getProduct(recommendations[0]!.product.slug, scope) : null
  const loneSecond = lone?.images.find((i) => i.role === 'gallery') ?? null
  const railPlanned = railPlan('alsoLike', recommendations.length, { designed: railDesigned, secondPhoto: Boolean(loneSecond) })
  const railForm = railSection(railPlanned)

  const paymentLines: string[] = []
  if (paid?.upiId) paymentLines.push(`UPI ID ${paid.upiId}`)
  if (paid?.method === 'upi' && !paid.upiId && paid.provider !== OFFICE_PROVIDER) paymentLines.push('Paid by scanning a UPI QR code')
  if (paid?.cardLast4) paymentLines.push(`Card ending ${paid.cardLast4}`)
  if (paid?.providerRef) paymentLines.push(`Payment reference ${paid.providerRef}`)
  if (order.gstin) paymentLines.push(`Business invoice for GSTIN ${order.gstin}`)

  // What to keep ready for the courier: nothing when the order is paid, or a discount covers it all.
  const due = cashToCollect(order)
  const cash = due ? formatINR(due) : null
  const phoneNumber = <span className="num">{mobile}</span>
  // The shop's delivery code goes to the mobile number alone, and by email while no message reaches that.
  const codeTo = toMobile ? phoneNumber : email
  const steps: { title: string; body: ReactNode }[] = comingBack
    ? [{ title: NOT_DELIVERED, body: notDeliveredNote(parcel !== null) }]
    : parcel
    ? [
        {
          title: delivered ? 'Your order has been delivered' : 'Your order is on its way',
          body: <CourierLine parcel={parcelCourier(parcel, settings.delivery)} status={order.status} />,
        },
      ]
    : [
        {
          title: 'We prepare your order',
          body: `${names} will be dispatched ${dispatchBy ? `on ${arrivalLabel(dispatchBy)}` : 'as soon as your order is ready'}.${awaitsConfirming(order) ? ` ${COD_CHECK_NOTE}` : ''}`,
        },
        {
          title: 'Track your order',
          body: trackingBy ? (
            `We will send your tracking number ${trackingBy} as soon as ${usualCourier(settings.delivery)} collects your parcel.`
          ) : (
            <>
              You will find your tracking number in <Link href="/track">Track an order</Link> as soon as {usualCourier(settings.delivery)} collects your parcel.
            </>
          ),
        },
      ]
  if (!delivered && !comingBack) {
    steps.push(
      codeKind === 'none' || (codeKind === 'shop' && !codeTo)
        ? {
            title: 'Receive your parcel',
            body: cash ? `Please keep ${cash} ready in cash for the courier.` : <>The courier may call {phoneNumber} on the day of delivery.</>,
          }
        : {
            title: 'Share the delivery code with the courier',
            body:
              codeKind === 'courier' ? (
                <>
                  The courier may send a delivery code to {phoneNumber}. Please share it only when your parcel arrives
                  {cash ? `, and pay ${cash} in cash` : ''}.
                </>
              ) : parcel ? (
                <>
                  We have sent a delivery code to {codeTo}. Please share it with the courier only when your parcel arrives
                  {cash ? `, and pay ${cash} in cash` : ''}.
                </>
              ) : (
                <>
                  We will send a delivery code to {codeTo} when your order is dispatched. Please share it with the courier
                  {cash ? ` and pay ${cash} in cash` : ''} to receive your parcel.
                </>
              ),
          },
    )
  }
  const over = await returnsOver(order)
  steps.push(
    over
      ? { title: 'Returns', body: over }
      : {
          title: limited?.all ? (limited.exchange ? 'Exchanges' : 'If an item is faulty') : sentenceCase(returnsAndExchangesPhrase(terms)),
          body: `${
            limited?.all
              ? `${limitedOrderSentence(limited)} ${signedIn ? `Request a return${limited.exchange ? ' or exchange' : ''} from your account` : 'Please contact customer care'} within ${terms.days} days of delivery.`
              : doesNotFitSentence(terms, signedIn)
          }${limited && !limited.all ? ` ${limitedItemsSentence(limited)}` : ''}`,
        },
  )

  return (
    <div className={styles.page}>
      <div className={styles.intro}>
        <p className={styles.confirmed}>
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" className={styles.tick}>
            <circle cx="10" cy="10" r="9" />
            <path d="M6.2 10.2 8.7 12.6 13.8 7.6" />
          </svg>
          Order confirmed
        </p>
        <h1 className={styles.title}>
          <Typeset text={thanksByName(words.heading, firstName)} />
        </h1>
        <p className={styles.lead}>
          Your order number is <span className="unbroken" translate="no">{order.number}</span>.{' '}
          {email ? (
            <>
              We have emailed your order confirmation to {email} and will send delivery updates {toMobile ? <>{toMobile} to {phoneNumber}</> : 'to the same address'}.
            </>
          ) : toMobile ? (
            <>
              We will send delivery updates {toMobile} to {phoneNumber}.
            </>
          ) : (
            'You can track your order at any time with this number and your mobile number.'
          )}
        </p>
        {words.text ? (
          <p className={styles.lead}>
            <InlineText text={words.text} />
          </p>
        ) : null}
      </div>

      <div className={styles.facts}>
        <Selvedge />
        <div className={styles.factsGrid}>
          <section aria-labelledby="f-delivery" className={styles.fact}>
            <h2 id="f-delivery" className={styles.factLabel}>
              Delivery
            </h2>
            <p className={styles.factValue}>{deliveryHeadline(state)}</p>
            <p className={styles.factLine}>
              {order.deliveryMethod === 'express' ? 'Express delivery' : 'Standard delivery'} with{' '}
              {courierInSentence(parcel?.carrier ?? usualCourier(settings.delivery))}
            </p>
          </section>
          <section aria-labelledby="f-address" className={styles.fact}>
            <h2 id="f-address" className={styles.factLabel}>
              Delivery address
            </h2>
            <p className={styles.factValue}>{a.fullName}</p>
            <p className={styles.factLine}>
              {a.line1}
              <br />
              {a.line2}
              <br />
              {a.city}, {a.stateName} <span className="num">{a.pin}</span>
              {a.landmark ? (
                <>
                  <br />
                  Landmark: {a.landmark}
                </>
              ) : null}
            </p>
          </section>
          <section aria-labelledby="f-payment" className={styles.fact}>
            <h2 id="f-payment" className={styles.factLabel}>
              Payment
            </h2>
            <p className={styles.factValue}>
              {isCod ? (
                <>
                  {paid ? 'Paid' : 'Pay'} <Price amount={paid ? money.paid : order.total} className={styles.inherit} /> on delivery
                </>
              ) : (
                <>
                  Paid <Price amount={money.paid} className={styles.inherit} /> {paidBy(order.paymentMethod)}
                </>
              )}
            </p>
            <p className={styles.factLine}>
              {isCod ? (
                <>
                  Cash on delivery
                  {order.codFee ? (
                    <>
                      , including the <Price amount={order.codFee} size="sm" className={styles.inherit} /> fee
                    </>
                  ) : null}
                  .{delivered ? '' : ' Please keep the amount ready for the courier.'}
                </>
              ) : null}
              {paymentLines.map((line) => (
                <span key={line} className={styles.block}>
                  {line}
                </span>
              ))}
              {money.notes.map((sentence, index) => (
                <span key={index} className={styles.block}>
                  <Typeset text={sentence} />
                </span>
              ))}
            </p>
          </section>
        </div>
      </div>

      <div className={styles.layout}>
        <div className={styles.main}>
          <section aria-labelledby="h-next" className={styles.next}>
            <h2 id="h-next" className={styles.h2}>
              <Typeset text={words.stepsHeading} />
            </h2>
            <ol className={styles.steps}>
              {steps.map((step, index) => (
                <li key={step.title} className={styles.step}>
                  <span className={`${styles.stepNumber} num`} aria-hidden="true">
                    {index + 1}
                  </span>
                  <div className={styles.stepText}>
                    <span className={styles.stepTitle}>
                      <Typeset text={step.title} />
                    </span>
                    <div className={styles.stepBody}>{step.body}</div>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <div className={styles.ctas}>
            <div className={styles.buttons}>
              <Button href={signedIn ? `/account/orders/${order.number}` : '/track'}>Track your order</Button>
              <Button href="/" variant="secondary">
                Continue shopping
              </Button>
            </div>
            {signedIn ? (
              <p className={styles.small}>
                Your GST invoice {hasItsInvoice ? 'is' : 'will be'} available to download from <Link href="/account">Orders &amp; returns</Link>
                {hasItsInvoice ? '' : ' once your order is dispatched'}.
              </p>
            ) : (
              <p className={styles.small}>
                You can track your order at any time with your order number and mobile number.
              </p>
            )}
          </div>

          {!sendsOnWhatsapp(settings) || order.whatsappUpdates || order.status === 'delivered' || order.status === 'cancelled' ? null : (
            <WhatsappUpdates orderNumber={order.number} mobile={mobile} dispatched={parcel !== null} codeUsed={codeKind === 'shop'} sms={reaches('sms')} />
          )}

          {signsInBy && (
            <section aria-labelledby="h-account" className={styles.account}>
              <h2 id="h-account" className={styles.smallHeading}>
                <Typeset text={words.accountHeading} />
              </h2>
              <p className={styles.muted}>
                Create an account with {signsInBy.way === 'mobile' ? <span className="num">{mobile}</span> : signsInBy.address} to view this order at any time, check out faster and access
                your wishlist on any device. We will send you a 6-digit code to sign in, so no password is required.
              </p>
              <CreateAccountLink {...signsInBy} className={styles.textLink} />
            </section>
          )}

          <p className={styles.small}>
            Questions about your order?{' '}
            {whatsappHref ? (
              <>
                <a href={whatsappHref}>Chat with us on WhatsApp</a>, or call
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

        <aside aria-label="Your order" className={styles.aside}>
          <OrderSummary
            lines={lines}
            totals={orderTotals(order, rules)}
            discountLabel={orderDiscountLabel(order)}
            deliveryLabel={deliveryRow({ ...state, deliveryMethod: order.deliveryMethod })}
            note={isCod ? (delivered ? `Paid ${paidOnDelivery(order.payments)}` : 'Payable in cash on delivery') : `Paid in full ${paidBy(order.paymentMethod)}`}
          />
        </aside>
      </div>

      {recommendations.length ? (
        <section aria-labelledby="h-also" className={[styles.also, railForm.className].filter(Boolean).join(' ')} style={railForm.style}>
          {railForm.className ? (
            <div className={railParts.head}>
              <h2 id="h-also" className={styles.h2}>
                You may also like
              </h2>
            </div>
          ) : (
            <h2 id="h-also" className={styles.h2}>
              You may also like
            </h2>
          )}
          {railPlanned.desktop === 'single' && lone && loneSecond ? (
            <Link href={`/products/${lone.slug}`} className={railParts.feature} tabIndex={-1} aria-hidden="true">
              <Image src={loneSecond.src} width={loneSecond.width} height={loneSecond.height} alt="" sizes={railPlanned.featureSizes ?? undefined} className={railParts.featureImage} />
            </Link>
          ) : null}
          <ProductGrid columns={GRID} label="You may also like" className={railForm.className ? railParts.cards : undefined}>
            {recommendations.map(({ product, stock }, index) => (
              <ProductCard
                key={product.id}
                product={product}
                stockLine={stock}
                sizes={railForm.className ? (index === 0 ? railPlanned.firstSizes : railPlanned.sizes) : cardImageSizes(GRID)}
              />
            ))}
          </ProductGrid>
        </section>
      ) : null}
    </div>
  )
}

/**
 * The day the order leaves the shop, for "will be dispatched on …": the one it was promised for
 * (an order placed before that was kept with it: the day worked out now, when it comes before the
 * delivery date it was given). Null once that day has passed and the order has not been dispatched.
 */
function dispatchDay(order: OrderView, worked: Date): string | null {
  const earlier = istDay(worked)
  const day = order.dispatchBy ?? (earlier < order.estimatedDelivery ? earlier : null)
  return day && day >= istDay(new Date()) ? day : null
}

/**
 * Four pieces to go with the order: first those chosen to wear with what was bought ("Complete the
 * look" on their product pages), then others from the same side, never anything already ordered.
 */
async function youMayAlsoLike(order: OrderView, low: LowStock): Promise<{ product: ProductCardData; stock: string | null }[]> {
  const slugs = [...new Set(order.lines.map((l) => l.productSlug))]
  const [ordered, looks, scope] = await Promise.all([listProducts({ slugs }), Promise.all(slugs.map((slug) => getCompleteTheLook(slug))), getShopScope()])
  // The side of the pieces bought while it is open; with one side open, always that side (an order
  // of the closed side's pieces is followed by the open side's newest, §13.4).
  const bought = ordered.find((p) => p.side !== 'unisex')?.side
  const side = homeSide(scope, bought && bought !== 'unisex' ? sideOf(bought) : null)
  const sameSide = await listProducts({ side, limit: 16 })
  const seen = new Set(slugs)
  const candidates: ProductCardData[] = []
  for (const product of [...looks.flat(), ...sameSide]) {
    if (seen.has(product.slug) || candidates.length === 4) continue
    seen.add(product.slug)
    candidates.push(product)
  }
  return Promise.all(
    candidates.map(async (product) => {
      const [detail, stock] = await Promise.all([getProduct(product.slug), getStock(product.id)])
      const rows = detail ? detail.variants.map((v) => ({ size: v.size, stock: stock[v.id] ?? 0 })) : []
      return { product, stock: stockLine(rows, low, { oneSize: detail?.sizeSystem === 'one-size' }) }
    }),
  )
}

/**
 * An order that will not be delivered: its payment window closed or the shopper checked out the
 * same bag again (nothing was charged and the items went back on sale; a payment received too late
 * is refunded), or it was cancelled after it was placed.
 */
async function NotCompleted({ order, reason, newer }: { order: OrderView; reason: 'expired' | 'replaced' | 'cancelled'; newer: string | null }) {
  const { number } = order
  const settings = await getSettings()
  const cs = settings.contact.clientServices
  const { phoneHref, hours } = derivedSettings(settings)
  const { promises } = settings.policies
  const money = orderMoney(order, promises)
  return (
    <div className={styles.page}>
      <div className={styles.intro}>
        <h1 className={styles.title}>{reason === 'cancelled' ? 'This order has been cancelled' : 'This order was not completed'}</h1>
        <p className={styles.lead}>
          {reason === 'cancelled' ? (
            <>
              Order <span className="unbroken" translate="no">{number}</span> has been cancelled. {cancelledRefund(order, money, promises)}{' '}
              If you have any questions, please call customer care on <a href={phoneHref}><Typeset text={cs.phone} /></a>, <Typeset text={hours} />.
            </>
          ) : money.late ? (
            <>
              We received your payment of <Price amount={money.late} className={styles.inherit} /> after{' '}
              {reason === 'replaced' ? 'you had placed a new order' : 'your payment session had expired'}, so order <span className="unbroken" translate="no">{number}</span> has been cancelled.{' '}
              {money.refundedInFull ? 'The full amount has been refunded.' : `The full amount will be refunded to your original payment method ${money.refundTime}.`}
              {reason === 'replaced' ? '' : ' You can place your order again from your bag.'}
            </>
          ) : (
            <>
              {reason === 'replaced'
                ? 'You have placed a new order, so this one has been cancelled. You have not been charged for it.'
                : 'Your payment session has expired. You have not been charged, and the items are no longer reserved. You can place your order again from your bag.'}{' '}
              {bankReversal(promises)}
            </>
          )}
        </p>
        <div className={styles.buttons}>
          {/* An order that was placed has taken its items out of the bag; one never paid for has left them there. */}
          {newer ? <Button href={`/order/${newer}`}>View your new order</Button> : reason === 'cancelled' ? null : <Button href="/bag">Go to your bag</Button>}
          <Button href="/" variant={reason === 'cancelled' ? 'primary' : 'secondary'}>
            Continue shopping
          </Button>
        </div>
      </div>
    </div>
  )
}

function OrderPlaceholder() {
  return (
    <div className={`${styles.page} ${styles.placeholder}`} aria-busy="true">
      <div className={styles.intro}>
        <Skeleton width={140} height={18} />
        <Skeleton width="60%" height={64} />
        <Skeleton lines={2} height={16} width="70%" />
      </div>
      <div className={styles.facts}>
        <Skeleton height={180} />
      </div>
    </div>
  )
}
