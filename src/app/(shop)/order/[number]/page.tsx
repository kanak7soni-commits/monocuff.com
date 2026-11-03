import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { formatWeekdayDate } from '@/lib/dates'
import { dispatchDate } from '@/lib/delivery'
import { pageMetadata } from '@/lib/metadata'
import { formatINR } from '@/lib/money'
import {
  arrivalLabel,
  deliveryRowLabel,
  itemNames,
  orderSummaryRows,
  orderTotals,
  paymentMethodName,
  REPLACED_BY_NEW_ORDER,
} from '@/lib/order-summary'
import { cardImageSizes, stockLine } from '@/lib/product-display'
import { offersSleeveAndHemAlterations } from '@/lib/product-page'
import { signInHref } from '@/lib/sign-in'
import { isOrderNumber } from '@/lib/ids'
import { orderReturnDays } from '@/lib/invoice'
import { shopRules } from '@/lib/shop-rules'
import { derivedSettings } from '@/lib/site/settings'
import { homeSide } from '@/lib/sides'
import { railPlan } from '@/lib/rails'
import { getAllProductSlugs, getProduct, getProductForOrder, getProductSlugs, getStock, listProducts, type ProductCardData } from '@/server/catalog'
import { formatMobile, getOrderForViewer, type OrderView } from '@/server/orders'
import { getCompleteTheLook, sideOf } from '@/server/related'
import { getSettings } from '@/server/site'
import { getShopScope } from '@/server/site/sides'
import { Button } from '@/ui/Button'
import { OrderSummary } from '@/ui/OrderSummary'
import { PatternPaper } from '@/ui/PatternPaper'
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
    description: 'Your order number, delivery date, address, payment and what happens next.',
    path: '/order',
    noIndex: true,
    siteName: settings.store.name,
    sides: settings.sides,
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
  const { store, policies, contact } = settings
  const cs = contact.clientServices
  const { phoneHref, whatsappHref } = derivedSettings(settings)
  const rules = shopRules(settings)
  const firstName = order.shippingAddress.fullName.trim().split(/\s+/)[0] ?? ''
  const mobile = formatMobile(order.mobile)
  const arrives = arrivalLabel(order.estimatedDelivery)
  const placedAt = order.placedAt ?? order.createdAt
  const dispatch = formatWeekdayDate(dispatchDate(placedAt, rules))
  const isCod = order.paymentMethod === 'cod'
  const paid = order.payments.find((p) => p.status === 'captured') ?? null
  const signedIn = Boolean(order.userId)
  const a = order.shippingAddress
  const [rows, active, onSale] = await Promise.all([orderSummaryRows(order.lines), getAllProductSlugs(), getProductSlugs()])
  // Order lines are what was sold and always show; a piece whose side is turned off keeps its
  // photograph, name and price, without a link to a page that is not on the shop (§13.4). (Other
  // lines link as they always did.)
  const hidden = new Set(active.filter((slug) => !onSale.includes(slug)))
  const lines = rows.map((row, index) => (hidden.has(order.lines[index]!.productSlug) ? { ...row, href: undefined } : row))
  const itemCount = order.lines.reduce((n, l) => n + l.quantity, 0)
  const names = order.lines.length <= 3 ? itemNames(order.lines.map((l) => l.name)) : `Your ${itemCount} items`
  const plural = itemCount > 1 || order.lines.length > 1
  const updatesBy = order.whatsappUpdates ? 'on WhatsApp' : 'by SMS'

  const [products, recommendations, scope] = await Promise.all([
    // What was bought, whatever the sides open: the alterations it offers stay (the after-sales read, §15).
    Promise.all([...new Set(order.lines.map((l) => l.productSlug))].map((slug) => getProductForOrder(slug))),
    youMayAlsoLike(order),
    getShopScope(),
  ])
  // While the shop sells one side a short rail takes the short-row rule's forms (SIDES.md §7.1, §13.4).
  const railDesigned = scope.only !== null
  const lone = railDesigned && recommendations.length === 1 ? await getProduct(recommendations[0]!.product.slug, scope) : null
  const loneSecond = lone?.images.find((i) => i.role === 'gallery') ?? null
  const railPlanned = railPlan('alsoLike', recommendations.length, { designed: railDesigned, secondPhoto: Boolean(loneSecond) })
  const railForm = railSection(railPlanned)
  const alterable = products.some((p) => p && offersSleeveAndHemAlterations(p.category.slug, p.sizeSystem))

  const paymentLines: string[] = []
  if (paid?.upiId) paymentLines.push(`UPI ID ${paid.upiId}`)
  if (paid?.method === 'upi' && !paid.upiId) paymentLines.push('Paid by scanning a UPI QR code')
  if (paid?.cardLast4) paymentLines.push(`${paid.method === 'emi' ? 'Credit card' : 'Card'} ending ${paid.cardLast4}`)
  if (paid?.method === 'emi' && paid.emiBank && paid.emiMonths) {
    paymentLines.push(`${paid.emiBank}, ${paid.emiMonths} monthly payments`)
  }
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
          Your order number is {order.number}. We have emailed your confirmation to {order.email} and will send delivery updates{' '}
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
              {order.deliveryMethod === 'express' ? 'Express delivery' : 'Standard delivery'} with {settings.delivery.carrier}
              {order.giftWrap ? (
                <>
                  <br />
                  {order.giftNote ? 'Gift-wrapped, with your note written by hand on the card:' : 'Gift-wrapped, with a handwritten card'}
                </>
              ) : null}
            </p>
            {order.giftWrap && order.giftNote ? <p className={styles.note}>{order.giftNote}</p> : null}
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
              {isCod ? 'Cash on delivery. Please keep the amount ready when your parcel arrives.' : null}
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
                  <span className={styles.stepTitle}>{order.giftWrap ? 'We pack and gift-wrap your order' : 'We pack your order'}</span>
                  <span className={styles.stepBody}>
                    {names} {plural ? 'are' : 'is'} folded in tissue and packed in a {store.name} box
                    {order.giftWrap ? ', with your card on top' : ''}. We dispatch {plural ? 'them' : 'it'} on {dispatch}.
                  </span>
                </span>
              </li>
              <li className={styles.step}>
                <span className={`${styles.stepNumber} num`} aria-hidden="true">
                  2
                </span>
                <span className={styles.stepText}>
                  <span className={styles.stepTitle}>Your tracking number arrives {order.whatsappUpdates ? 'on WhatsApp' : 'by SMS'} and by email</span>
                  <span className={styles.stepBody}>We send it as soon as {settings.delivery.carrier} collects your parcel.</span>
                </span>
              </li>
              <li className={styles.step}>
                <span className={`${styles.stepNumber} num`} aria-hidden="true">
                  3
                </span>
                <span className={styles.stepText}>
                  <span className={styles.stepTitle}>Share the delivery code with the courier</span>
                  <span className={styles.stepBody}>
                    On the day of delivery we send a one-time code to <span className="num">{mobile}</span>. The courier hands over the parcel once you
                    share it{isCod ? ` and pay ${formatINR(order.total)} in cash` : ''}.
                  </span>
                </span>
              </li>
              <li className={styles.step}>
                <span className={`${styles.stepNumber} num`} aria-hidden="true">
                  4
                </span>
                <span className={styles.stepText}>
                  <span className={styles.stepTitle}>Free returns within {orderReturnDays(order)} days, with doorstep pickup</span>
                  <span className={styles.stepBody}>
                    {signedIn
                      ? 'If something is not right, request a return from your account and choose a pickup date that suits you.'
                      : 'If something is not right, call or message client services and we will arrange a pickup on a day that suits you.'}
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
                Your GST invoice will be ready to download from <Link href="/account">Orders &amp; returns</Link> once your order is
                dispatched.
              </p>
            ) : (
              <p className={styles.small}>
                To follow your parcel at any time, use Track an order with your order number and mobile number.
              </p>
            )}
          </div>

          {order.whatsappUpdates || order.status === 'delivered' || order.status === 'cancelled' ? null : (
            <WhatsappUpdates orderNumber={order.number} mobile={mobile} />
          )}

          {signedIn ? null : (
            <section aria-labelledby="h-account" className={styles.account}>
              <h2 id="h-account" className={styles.smallHeading}>
                Save your details for next time
              </h2>
              <p className={styles.muted}>
                Create an account with <span className="num">{mobile}</span> to keep this order in your account, check out faster next
                time and keep your wishlist on every device. We send a 6-digit code; there is no password to remember.
              </p>
              <Link href={signInHref()} className={styles.textLink}>
                Create an account
              </Link>
            </section>
          )}

          <p className={styles.small}>
            Questions about your order? <a href={whatsappHref}>Chat with a client advisor on WhatsApp</a>, or call{' '}
            <a href={phoneHref}>{cs.phone}</a>, {cs.hours}.
          </p>
        </div>

        <aside aria-label="Your order" className={styles.aside}>
          <OrderSummary
            lines={lines}
            totals={orderTotals(order, rules)}
            deliveryLabel={deliveryRowLabel(order.deliveryMethod, arrives)}
            giftWrap={order.giftWrap}
            note={isCod ? 'To pay in cash on delivery' : `Paid in full by ${paymentMethodName(order.paymentMethod)}`}
          />
          {alterable ? (
            <section aria-labelledby="h-alterations" className={styles.alterations}>
              <PatternPaper className={styles.alterationsArt}>
                <CoatFlat />
              </PatternPaper>
              <div className={styles.alterationsText}>
                <h2 id="h-alterations" className={styles.smallHeading}>
                  Complimentary sleeve and hem alterations within {policies.alterationDays} days
                </h2>
                <p className={styles.muted}>Book a fitting at our {contact.atelier.city} atelier, or by video from anywhere in India.</p>
                <Link href="/services/fittings" className={styles.textLink}>
                  Book a fitting
                </Link>
              </div>
            </section>
          ) : null}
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
async function youMayAlsoLike(order: OrderView): Promise<{ product: ProductCardData; stock: string | null }[]> {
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
      return { product, stock: stockLine(rows, { oneSize: detail?.sizeSystem === 'one-size' }) }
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
              Order {number} has been cancelled. Anything you paid is refunded to your original payment method within {refundWindow}.
              Questions? Call client services on <a href={phoneHref}>{cs.phone}</a>,{' '}
              {cs.hours}.
            </>
          ) : (
            <>
              {reason === 'replaced'
                ? 'You placed this order again, so we cancelled this one and no money was taken for it.'
                : 'The time to pay ran out, so no money was taken and we released the items we were holding.'}{' '}
              Anything still in your bag is ready to check out. If your bank shows a deduction, it will be reversed within{' '}
              {refundWindow}.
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

/** The coat's technical flat with the sleeve and hem lines in chalk, from the OrderConfirmation board. */
function CoatFlat() {
  return (
    <svg viewBox="0 0 340 440" width="84" height="109" aria-hidden="true" className={styles.flat}>
      <path d="M146 34 C152 40 188 40 194 34 L232 52 C248 58 256 70 260 92 L284 262 L254 268 L238 140 L240 404 L100 404 L102 140 L86 268 L56 262 L80 92 C84 70 92 58 108 52 Z" />
      <path d="M146 34 L136 46 L128 74 L142 78 L166 132 L170 404" />
      <path d="M194 34 L204 46 L212 74 L198 78 L172 132" />
      <path d="M112 262 L150 262 L152 312 L114 312 Z" />
      <path d="M188 262 L226 262 L228 312 L190 312 Z" />
      <g className={styles.flatChalk}>
        <path d="M56 246 L90 253" />
        <path d="M284 246 L250 253" />
        <path d="M96 386 L244 386" />
      </g>
    </svg>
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
