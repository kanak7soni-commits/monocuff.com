import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { usualCourier } from '@/lib/courier'
import { formatWeekdayDate } from '@/lib/dates'
import { dispatchDate } from '@/lib/delivery'
import { pageMetadata } from '@/lib/metadata'
import { formatINR } from '@/lib/money'
import {
  arrivalLabel,
  deliveryRowLabel,
  itemNames,
  orderDiscountLabel,
  orderSummaryRows,
  orderTotals,
  paymentMethodName,
  REPLACED_BY_NEW_ORDER,
} from '@/lib/order-summary'
import { NO_RETURNS_ORDER, noReturnsIn } from '@/lib/refunds'
import { cardImageSizes, lowStockOf, stockLine, type LowStock } from '@/lib/product-display'
import { signInHref } from '@/lib/sign-in'
import { isOrderNumber } from '@/lib/ids'
import { orderReturnDays } from '@/lib/invoice'
import { shopRules } from '@/lib/shop-rules'
import { derivedSettings } from '@/lib/site/settings'
import { homeSide } from '@/lib/sides'
import { railPlan } from '@/lib/rails'
import { getAllProductSlugs, getProduct, getProductSlugs, getStock, listProducts, type ProductCardData } from '@/server/catalog'
import { formatMobile, getOrderForViewer, type OrderView } from '@/server/orders'
import { getCompleteTheLook, sideOf } from '@/server/related'
import { getSettings } from '@/server/site'
import { getShopScope } from '@/server/site/sides'
import { Button } from '@/ui/Button'
import { OrderSummary } from '@/ui/OrderSummary'
import { railParts, railSection } from '@/ui/RailForms'
import { Price } from '@/ui/Price'
import { ProductCard } from '@/ui/ProductCard'
import { ProductGrid } from '@/ui/ProductGrid'
import { Selvedge } from '@/ui/Selvedge'
import { Skeleton } from '@/ui/Skeleton'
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
  if (order.status === 'cancelled') {
    const reason = order.placedAt
      ? 'cancelled'
      : order.payments.some((p) => p.failureReason === REPLACED_BY_NEW_ORDER)
        ? 'replaced'
        : 'expired'
    return <NotCompleted number={order.number} reason={reason} />
  }
  if (!PLACED.includes(order.status)) notFound()

  return <Confirmation order={order} />
}

async function Confirmation({ order }: { order: OrderView }) {
  // The store's promises and contact details now (Settings in the office); the return window is the order's own.
  const settings = await getSettings()
  const { contact } = settings
  const cs = contact.clientServices
  const { phoneHref, whatsappHref } = derivedSettings(settings)
  const rules = shopRules(settings)
  const codeKind = settings.delivery.deliveryCode
  const firstName = order.shippingAddress.fullName.trim().split(/\s+/)[0] ?? ''
  const mobile = formatMobile(order.mobile)
  const arrives = arrivalLabel(order.estimatedDelivery)
  const placedAt = order.placedAt ?? order.createdAt
  const dispatch = formatWeekdayDate(dispatchDate(placedAt, rules, order.deliveryMethod))
  const isCod = order.paymentMethod === 'cod'
  const paid = order.payments.find((p) => p.status === 'captured') ?? null
  const signedIn = Boolean(order.userId)
  const a = order.shippingAddress
  const noReturns = noReturnsIn(order.lines)
  const [rows, active, onSale] = await Promise.all([orderSummaryRows(order.lines), getAllProductSlugs(), getProductSlugs()])
  // Order lines are what was sold and always show; a piece whose side is turned off keeps its
  // photograph, name and price, without a link to a page that is not on the shop (§13.4). (Other
  // lines link as they always did.)
  const hidden = new Set(active.filter((slug) => !onSale.includes(slug)))
  const lines = rows.map((row, index) => (hidden.has(order.lines[index]!.productSlug) ? { ...row, href: undefined } : row))
  const itemCount = order.lines.reduce((n, l) => n + l.quantity, 0)
  const names = order.lines.length <= 3 ? itemNames(order.lines.map((l) => l.name)) : `Your ${itemCount} items`
  // Updates follow the customer's choice while WhatsApp is offered; otherwise they go by SMS (src/server/messages.ts).
  const onWhatsapp = order.whatsappUpdates && whatsappHref !== null
  const updatesBy = onWhatsapp ? 'on WhatsApp' : 'by SMS'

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
  if (paid?.method === 'upi' && !paid.upiId) paymentLines.push('Paid by scanning a UPI QR code')
  if (paid?.cardLast4) paymentLines.push(`Card ending ${paid.cardLast4}`)
  if (paid?.providerRef) paymentLines.push(`Payment reference ${paid.providerRef}`)
  if (order.gstin) paymentLines.push(`Business invoice for GSTIN ${order.gstin}`)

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
        <h1 className={styles.title}>{firstName ? `Thank you, ${firstName}` : 'Thank you'}</h1>
        <p className={styles.lead}>
          Your order number is {order.number}. We have emailed your order confirmation to {order.email} and will send delivery updates{' '}
          {updatesBy} to <span className="num">{mobile}</span>.
        </p>
      </div>

      <div className={styles.facts}>
        <Selvedge />
        <div className={styles.factsGrid}>
          <section aria-labelledby="f-delivery" className={styles.fact}>
            <h2 id="f-delivery" className={styles.factLabel}>
              Delivery
            </h2>
            <p className={styles.factValue}>Arrives {arrives}</p>
            <p className={styles.factLine}>
              {order.deliveryMethod === 'express' ? 'Express delivery' : 'Standard delivery'} with {usualCourier(settings.delivery)}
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
                  Pay <Price amount={order.total} className={styles.inherit} /> on delivery
                </>
              ) : (
                <>
                  Paid <Price amount={order.total} className={styles.inherit} /> by {paymentMethodName(order.paymentMethod)}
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
                  . Please keep the amount ready for the courier.
                </>
              ) : null}
              {paymentLines.map((line) => (
                <span key={line} className={styles.block}>
                  {line}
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
              What happens next
            </h2>
            <ol className={styles.steps}>
              <li className={styles.step}>
                <span className={`${styles.stepNumber} num`} aria-hidden="true">
                  1
                </span>
                <span className={styles.stepText}>
                  <span className={styles.stepTitle}>We prepare your order</span>
                  <span className={styles.stepBody}>
                    {names} will be dispatched on {dispatch}.
                  </span>
                </span>
              </li>
              <li className={styles.step}>
                <span className={`${styles.stepNumber} num`} aria-hidden="true">
                  2
                </span>
                <span className={styles.stepText}>
                  <span className={styles.stepTitle}>Track your order</span>
                  <span className={styles.stepBody}>
                    We will send your tracking number {onWhatsapp ? 'on WhatsApp and by email' : 'by SMS and email'} as soon as{' '}
                    {usualCourier(settings.delivery)} collects your parcel.
                  </span>
                </span>
              </li>
              <li className={styles.step}>
                <span className={`${styles.stepNumber} num`} aria-hidden="true">
                  3
                </span>
                <span className={styles.stepText}>
                  <span className={styles.stepTitle}>{codeKind === 'none' ? 'Receive your parcel' : 'Share the delivery code with the courier'}</span>
                  <span className={styles.stepBody}>
                    {codeKind === 'none' ? (
                      isCod ? (
                        `Please keep ${formatINR(order.total)} ready in cash for the courier.`
                      ) : (
                        <>
                          The courier may call <span className="num">{mobile}</span> on the day of delivery.
                        </>
                      )
                    ) : codeKind === 'courier' ? (
                      <>
                        The courier may send a delivery code to <span className="num">{mobile}</span>. Please share it only when your parcel
                        arrives{isCod ? `, and pay ${formatINR(order.total)} in cash` : ''}.
                      </>
                    ) : (
                      <>
                        We will send a delivery code to <span className="num">{mobile}</span> when your order is dispatched. Please share it with the
                        courier{isCod ? ` and pay ${formatINR(order.total)} in cash` : ''} to receive your parcel.
                      </>
                    )}
                  </span>
                </span>
              </li>
              <li className={styles.step}>
                <span className={`${styles.stepNumber} num`} aria-hidden="true">
                  4
                </span>
                <span className={styles.stepText}>
                  <span className={styles.stepTitle}>{noReturns === 'all' ? 'If an item is faulty' : `Free returns and exchanges within ${orderReturnDays(order)} days`}</span>
                  <span className={styles.stepBody}>
                    {noReturns === 'all'
                      ? `${NO_RETURNS_ORDER} ${signedIn ? 'Request a return from your account' : 'Please contact customer care'} within ${orderReturnDays(order)} days of delivery.`
                      : signedIn
                        ? 'If an item does not fit, request an exchange or a refund from your account and choose a date for doorstep pickup.'
                        : 'If an item does not fit, contact customer care to arrange an exchange or a refund, with doorstep pickup.'}
                    {noReturns === 'some' ? ' Items marked as not returnable can be returned only if they are faulty or not what you ordered.' : ''}
                  </span>
                </span>
              </li>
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
                Your GST invoice will be available to download from <Link href="/account">Orders &amp; returns</Link> once your order is
                dispatched.
              </p>
            ) : (
              <p className={styles.small}>
                You can track your order at any time with your order number and mobile number.
              </p>
            )}
          </div>

          {whatsappHref === null || order.whatsappUpdates || order.status === 'delivered' || order.status === 'cancelled' ? null : (
            <WhatsappUpdates orderNumber={order.number} mobile={mobile} codeUsed={codeKind === 'shop'} />
          )}

          {signedIn ? null : (
            <section aria-labelledby="h-account" className={styles.account}>
              <h2 id="h-account" className={styles.smallHeading}>
                Save your details for next time
              </h2>
              <p className={styles.muted}>
                Create an account with <span className="num">{mobile}</span> to view this order at any time, check out faster and access
                your wishlist on any device. We will send you a 6-digit code to sign in, so no password is required.
              </p>
              <Link href={signInHref()} className={styles.textLink}>
                Create an account
              </Link>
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
            <a href={phoneHref}>{cs.phone}</a>, {cs.hours}.
          </p>
        </div>

        <aside aria-label="Your order" className={styles.aside}>
          <OrderSummary
            lines={lines}
            totals={orderTotals(order, rules)}
            discountLabel={orderDiscountLabel(order)}
            deliveryLabel={deliveryRowLabel(order.deliveryMethod, arrives)}
            note={isCod ? 'Payable in cash on delivery' : `Paid in full by ${paymentMethodName(order.paymentMethod)}`}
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
 * same bag again (nothing was charged and the items went back on sale), or it was cancelled
 * after it was placed.
 */
async function NotCompleted({ number, reason }: { number: string; reason: 'expired' | 'replaced' | 'cancelled' }) {
  const settings = await getSettings()
  const cs = settings.contact.clientServices
  const { phoneHref } = derivedSettings(settings)
  const { refundWindow } = settings.policies.promises
  return (
    <div className={styles.page}>
      <div className={styles.intro}>
        <h1 className={styles.title}>{reason === 'cancelled' ? 'This order has been cancelled' : 'This order was not completed'}</h1>
        <p className={styles.lead}>
          {reason === 'cancelled' ? (
            <>
              Order {number} has been cancelled. Any payment made will be refunded to your original payment method within {refundWindow}.
              If you have any questions, please call customer care on <a href={phoneHref}>{cs.phone}</a>, {cs.hours}.
            </>
          ) : (
            <>
              {reason === 'replaced'
                ? 'You have placed a new order, so this one has been cancelled. You have not been charged for it.'
                : 'Your payment session has expired. You have not been charged, and the items are no longer reserved. You can place your order again from your bag.'}{' '}
              If your bank shows a deduction, it will be reversed within {refundWindow}.
            </>
          )}
        </p>
        <div className={styles.buttons}>
          <Button href="/bag">Go to your bag</Button>
          <Button href="/" variant="secondary">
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
