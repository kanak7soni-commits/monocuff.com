import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { formatDayMonth, formatWeekdayDate } from '@/lib/dates'
import { pageMetadata } from '@/lib/metadata'
import { sizeLabel } from '@/lib/sizes'
import { isOrderNumber } from '@/lib/ids'
import { derivedSettings, type Promises } from '@/lib/site/settings'
import { listAccountReturns, type AccountReturn, type PaidWith } from '@/server/account'
import { formatMobile } from '@/server/auth'
import { getProductForOrder, getStock } from '@/server/catalog'
import { deliveredOn, getReturnable, RETURN_REASONS, type ReturnableLine } from '@/server/returns'
import { getSettings } from '@/server/site'
import { Breadcrumbs } from '@/ui/Breadcrumbs'
import { Button } from '@/ui/Button'
import { Skeleton } from '@/ui/Skeleton'
import { helpHref, isSwatchImage, requireAccount, shortName } from '../../../shared'
import { ReturnRequest, type RefundRoute, type ReturnLineOption } from './ReturnRequest'
import styles from './return.module.css'

type Params = Promise<{ number: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { number } = await params
  const valid = isOrderNumber(number)
  const { store, policies, sides } = await getSettings()
  return pageMetadata({
    siteName: store.name,
    sides,
    title: valid ? `Return items from order ${number}` : 'Return items',
    description: `Free returns within ${policies.returnDays} days, with doorstep pickup: choose the items, a refund or another size, and a pickup date.`,
    path: valid ? `/account/orders/${number}/return` : '/account',
    noIndex: true,
  })
}

/**
 * Return items (ReturnRequest board): choose the pieces and how many, a reason for each, a refund
 * or another size, and a doorstep pickup date; then the return number and pickup are confirmed in
 * place. Before delivery, after the 30-day window and when everything is already on its way back,
 * the page says so and offers what can be done instead.
 */
export default function ReturnPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<ReturnPlaceholder />}>
      <ReturnContent params={params} />
    </Suspense>
  )
}

async function ReturnContent({ params }: { params: Params }) {
  const { number } = await params
  const user = await requireAccount(`/account/orders/${number}/return`)
  if (!isOrderNumber(number)) notFound()
  await connection()
  const now = new Date()
  const [info, settings] = await Promise.all([getReturnable(number, now), getSettings()])
  if (!info) notFound()
  const { order } = info
  // The store's promises now (Settings, Policies); the return window is the one promised with the order.
  const { promises } = settings.policies
  const { whatsappHref } = derivedSettings(settings)
  const help = helpHref(whatsappHref, order.number)
  if (order.status === 'pending_payment') redirect(`/order/${number}`)

  const crumbs = (
    <Breadcrumbs
      items={[
        { label: 'Orders & returns', href: '/account' },
        { label: `Order ${order.number}`, href: `/account/orders/${order.number}` },
        { label: 'Return items' },
      ]}
    />
  )
  const delivered = deliveredOn(order)

  if (order.status === 'cancelled' || !delivered || !info.closesOn) {
    return (
      <div className={styles.page}>
        {crumbs}
        <div className={styles.intro}>
          <h1 className={styles.title}>Return items</h1>
          <p className={styles.lead}>
            {order.status === 'cancelled'
              ? `Order ${order.number} was cancelled, so there is nothing to return.`
              : `Order ${order.number} is on its way. Once it has been delivered, you have ${info.returnDays} days to return or exchange anything, with free doorstep pickup.`}
          </p>
        </div>
        <div className={styles.closedActions}>
          <Button href={`/account/orders/${order.number}`}>{order.status === 'cancelled' ? 'View the order' : 'Track your order'}</Button>
          <a href={help} className={styles.textLink}>
            Chat with a client advisor on WhatsApp
          </a>
        </div>
      </div>
    )
  }

  if (!info.open) {
    return (
      <div className={styles.page}>
        {crumbs}
        <div className={styles.intro}>
          <h1 className={styles.title}>Return items</h1>
          <p className={styles.lead}>
            Order {order.number} was delivered on {formatDayMonth(delivered)}. The {info.returnDays}-day return window closed on{' '}
            {formatWeekdayDate(info.closesOn)}, so these items can no longer be returned.
          </p>
          <p className={styles.body}>
            We alter and repair what we make for as long as you wear it, charging only for materials and the tailor&rsquo;s time. If an
            item has a fault in the making, it is covered for {promises.faultMonths} months from delivery: please chat with a client advisor.
          </p>
        </div>
        <div className={styles.closedActions}>
          <Button href="/services/fittings#repairs">Book a repair</Button>
          <a href={help} className={styles.textLink}>
            Chat with a client advisor on WhatsApp
          </a>
        </div>
      </div>
    )
  }

  const [returns, lines] = await Promise.all([listAccountReturns(), lineOptions(info.lines, order.lines)])
  const paid = order.payments.find((p) => p.status === 'captured') ?? null
  const a = order.shippingAddress
  const mobile = formatMobile(order.mobile)

  return (
    <div className={styles.page}>
      {crumbs}
      <div className={styles.intro}>
        <h1 className={styles.title}>Return items</h1>
        <p className={styles.lead}>
          From order {order.number}, delivered {formatDayMonth(delivered)}. Returns are open until {formatDayMonth(info.closesOn)}.
        </p>
      </div>
      <ReturnRequest
        orderNumber={order.number}
        lines={[...lines]
          .sort((a, b) => Number(b.available > 0) - Number(a.available > 0))
          .map((line) => ({ ...line, note: noteFor(line, returns, order.number) }))}
        reasons={[...RETURN_REASONS]}
        pickupDates={info.pickupDates.map((value) => ({ value, label: formatWeekdayDate(new Date(`${value}T12:00:00+05:30`)) }))}
        address={{
          fullName: a.fullName,
          lines: [a.line1, a.line2, `${a.city}, ${a.stateName} ${a.pin}`],
          landmark: a.landmark ?? null,
          mobile,
        }}
        refund={refundRoute(paid, mobile, promises)}
        contact={{ mobile, email: order.email || user.email || null }}
        pickupHours={promises.pickupHours}
        checkDays={promises.returnCheckDays}
        returnDays={info.returnDays}
        carrier={settings.delivery.carrier}
        helpHref={help}
      />
    </div>
  )
}

type OrderLine = NonNullable<Awaited<ReturnType<typeof getReturnable>>>['order']['lines'][number]

/** Each line with the sizes it could be exchanged for: the same colour, in stock now, other than the size bought. */
async function lineOptions(lines: ReturnableLine[], orderLines: OrderLine[]): Promise<Omit<ReturnLineOption, 'note'>[]> {
  return Promise.all(
    lines.map(async (line) => {
      const ordered = orderLines.find((l) => l.id === line.orderLineId)
      let exchangeSizes: ReturnLineOption['exchangeSizes'] = []
      let exchangeNote: string | null = 'This piece is no longer made, so it can be refunded but not exchanged.'
      if (ordered?.productId && ordered.variantId) {
        // The after-sales read: a piece bought keeps its exchange sizes whatever the sides open (spec/SIDES.md §15).
        const [product, stock] = await Promise.all([getProductForOrder(ordered.productSlug), getStock(ordered.productId)])
        const variant = product?.variants.find((v) => v.id === ordered.variantId)
        if (product && variant) {
          exchangeSizes = product.variants
            .filter((v) => v.colourId === variant.colourId && v.size !== ordered.size && (stock[v.id] ?? 0) > 0)
            .map((v) => ({ size: v.size, label: sizeLabel(product.sizeSystem, v.size) }))
          exchangeNote =
            product.sizeSystem === 'one-size'
              ? 'This piece comes in one size, so it can be refunded but not exchanged.'
              : exchangeSizes.length
                ? null
                : `No other size in ${line.colourName} is in stock just now, so it can be refunded.`
          if (product.sizeSystem === 'one-size') exchangeSizes = []
        }
      }
      return {
        orderLineId: line.orderLineId,
        name: line.name,
        shortName: shortName(line.name),
        fabricLine: line.fabricLine,
        colourName: line.colourName,
        size: line.size,
        sizeLabel: line.sizeLabel,
        unitPrice: line.unitPrice,
        available: line.quantity,
        ordered: ordered?.quantity ?? line.quantity,
        image: { src: line.imageSrc, alt: line.imageAlt, swatch: isSwatchImage(line.imageSrc) },
        exchangeSizes,
        exchangeNote,
      }
    }),
  )
}

/** Why a line cannot be chosen: it is already part of a return, said by where that return has got to. */
function noteFor(line: Omit<ReturnLineOption, 'note'>, returns: AccountReturn[], orderNumber: string): ReturnLineOption['note'] {
  if (line.available > 0) return null
  const ret = returns.find((r) => r.orderNumber === orderNumber && r.status !== 'cancelled' && r.lines.some((l) => l.orderLineId === line.orderLineId))
  if (!ret) return { text: 'Already returned.', link: null }
  const pickup = ret.pickupDate ? formatWeekdayDate(new Date(`${ret.pickupDate}T12:00:00+05:30`)) : null
  const exchanged = ret.lines.find((l) => l.orderLineId === line.orderLineId)?.exchangeSize
  switch (ret.status) {
    case 'refunded':
      return { text: `Returned. Refund issued${ret.refundedAt ? ` on ${formatDayMonth(ret.refundedAt)}` : ''}.`, link: { label: 'Track your refund', href: `/account/orders/${orderNumber}` } }
    case 'exchanged':
      return { text: `Exchanged${exchanged ? ` for size ${exchanged}` : ''}.`, link: null }
    case 'received':
      return { text: 'Returned. We are checking it before your refund.', link: { label: 'Track your return', href: `/account/orders/${orderNumber}` } }
    case 'picked_up':
      return { text: 'Collected from your door and on its way to us.', link: { label: 'Track your return', href: `/account/orders/${orderNumber}` } }
    default:
      return {
        text: `Return ${ret.number} booked${pickup ? `, with pickup on ${pickup}` : ''}.`,
        link: { label: 'Track your return', href: `/account/orders/${orderNumber}` },
      }
  }
}

/** Where a refund goes and how soon, from how the order was paid (Returns & exchanges page). */
function refundRoute(paid: PaidWith | null | undefined, mobile: string, promises: Pick<Promises, 'refundWindow' | 'fastRefundWindow'>): RefundRoute {
  const after = 'of the item reaching us'
  const slow = `within ${promises.refundWindow} ${after}`
  const fast = `within ${promises.fastRefundWindow} ${after}`
  switch (paid?.method) {
    case 'upi':
      return { destination: 'the UPI account you paid from', detail: `${paid.upiId ? `UPI ID ${paid.upiId}. ` : ''}Arrives ${fast}.`, timing: fast }
    case 'card':
      return {
        destination: paid.cardLast4 ? `your card ending ${paid.cardLast4}` : 'the card you paid with',
        detail: `${paid.cardLast4 ? `Card ending ${paid.cardLast4}. ` : ''}Arrives ${slow}.`,
        timing: slow,
      }
    case 'emi':
      return {
        destination: paid.cardLast4 ? `your credit card ending ${paid.cardLast4}` : 'the credit card you paid with',
        detail: `Your bank closes the EMI plan and refunds any interest under its own terms. Arrives ${slow}.`,
        timing: slow,
      }
    case 'netbanking':
      return { destination: 'the bank account you paid from', detail: `Arrives ${slow}.`, timing: slow }
    case 'cod':
      return {
        destination: 'a UPI ID or bank account in your name',
        detail: `A client advisor will call you on ${mobile} for the details before the pickup. Arrives ${fast} to a UPI ID.`,
        timing: fast,
      }
    default:
      return { destination: 'your original payment method', detail: `Arrives ${slow}.`, timing: slow }
  }
}

function ReturnPlaceholder() {
  return (
    <div className={styles.page} aria-busy="true">
      <span className="visually-hidden">Loading your order</span>
      <Skeleton width={260} height={16} />
      <div className={styles.intro}>
        <span className={styles.titlePlaceholder} aria-hidden="true" />
        <Skeleton width="50%" height={20} />
      </div>
      <div className={styles.placeholderColumns}>
        <Skeleton height={420} />
        <Skeleton height={320} />
      </div>
    </div>
  )
}

