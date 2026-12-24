import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { streetLines, townAndState } from '@/lib/address'
import { returnsThroughCare } from '@/lib/office-orders'
import { returnRefundTiming } from '@/lib/refund-account'
import { refundCall, refundWithin } from '@/lib/refunds'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { usualCourier } from '@/lib/courier'
import { formatDate, formatDayMonth, formatShortDate, formatWeekdayDate } from '@/lib/dates'
import { pageMetadata } from '@/lib/metadata'
import { sizeLabel } from '@/lib/size-chart'
import { isOrderNumber } from '@/lib/ids'
import { inSize } from '@/lib/no-longer-available'
import { packingFor, returnsSentence, returnTerms, sendingSentences } from '@/lib/return-terms'
import { addressee, parcelAddress } from '@/lib/site/parcels'
import { derivedSettings, type Promises } from '@/lib/site/settings'
import { forNewSize } from '@/lib/sizes'
import { listAccountReturns, type AccountReturn, type PaidWith } from '@/server/account'
import { formatMobile } from '@/server/auth'
import { getProductForOrder, getStock } from '@/server/catalog'
import { customerReach } from '@/server/customer-reach'
import { deliveredOn, getReturnable, type ReturnableLine } from '@/server/returns'
import { getSettings, getSizeCharts } from '@/server/site'
import { Breadcrumbs } from '@/ui/Breadcrumbs'
import { Button } from '@/ui/Button'
import { Skeleton } from '@/ui/Skeleton'
import { Typeset } from '@/ui/Typeset'
import { nothingToReturn } from '../../../orders-data'
import { helpHref, isSwatchImage, requireAccount, shortName } from '../../../shared'
import { ReturnRequest, type RefundRoute, type ReturnLineOption } from './ReturnRequest'
import styles from './return.module.css'

type Params = Promise<{ number: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { number } = await params
  const valid = isOrderNumber(number)
  const { store, policies } = await getSettings()
  const terms = returnTerms(policies)
  const outcome = terms.exchanges ? 'a refund or an exchange' : 'a reason'
  return pageMetadata({
    store,
    title: valid ? `Return items from order ${number}` : 'Return items',
    description: `Choose the items you would like to return${terms.by === 'pickup' ? `, ${outcome}, and a pickup date` : ` and ${outcome}`}. ${returnsSentence(terms)}`,
    path: valid ? `/account/orders/${number}/return` : '/account',
    noIndex: true,
  })
}

/**
 * Return items (ReturnRequest board): choose the pieces and how many, a reason for each, a refund
 * or another size, and a doorstep pickup date, or read where to send the parcel when the order was
 * sold so; then the return number and what follows are confirmed in place. Before delivery, after the order's return window and when everything is already on its way back,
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
  await requireAccount(`/account/orders/${number}/return`)
  if (!isOrderNumber(number)) notFound()
  await connection()
  const now = new Date()
  const [info, settings] = await Promise.all([getReturnable(number, now), getSettings()])
  if (!info) notFound()
  const { order } = info
  // The store's promises now (Settings, Policies); the return window is the one promised with the order.
  const { promises } = settings.policies
  const care = derivedSettings(settings)
  const help = helpHref(care, order.number)
  const helpLabel = care.whatsappHref ? 'Chat with us on WhatsApp' : `Call ${settings.contact.clientServices.phone}`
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
  const exchange = info.terms.exchanges ? 'or exchange ' : ''

  if (order.status === 'cancelled' || !delivered || !info.closesOn) {
    return (
      <div className={styles.page}>
        {crumbs}
        <div className={styles.intro}>
          <h1 className={styles.title}>Return items</h1>
          <p className={styles.lead}>
            {order.status === 'cancelled'
              ? <>Order <span className="unbroken" translate="no">{order.number}</span> was cancelled, so no return is required.</>
              : (
                  <>
                    Order <span className="unbroken" translate="no">{order.number}</span> has not been delivered yet.{' '}
                    {returnsThroughCare(order) ? (
                      `To return ${exchange}an item after delivery, please contact customer care.`
                    ) : (
                      <>
                        You can return {exchange}items within {info.terms.days} days of delivery
                        {info.terms.by === 'pickup' ? `, with ${info.terms.fee ? '' : 'free '}doorstep pickup.` : <>. <Typeset text={sendingSentences(info.terms)} /></>}
                      </>
                    )}
                  </>
                )}
          </p>
        </div>
        <div className={styles.closedActions}>
          <Button href={`/account/orders/${order.number}`}>{order.status === 'cancelled' ? 'View order' : 'Track your order'}</Button>
          <a href={help} className={styles.textLink}>
            <Typeset text={helpLabel} />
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
            {returnsThroughCare(order) ? (
              <>To return {exchange}an item from order <span className="unbroken" translate="no">{order.number}</span>, please contact customer care.</>
            ) : (
              <>
                Order <span className="unbroken" translate="no">{order.number}</span> was delivered on {formatShortDate(delivered)}. The {info.terms.days}-day return window closed on{' '}
                {formatDate(info.closesOn)}, so these items can no longer be returned.
              </>
            )}
          </p>
          <p className={styles.body}>
            If a manufacturing defect appears within {promises.faultMonths} {promises.faultMonths === 1 ? 'month' : 'months'} of delivery, we will
            replace the item or refund you. Please contact customer care.
          </p>
        </div>
        <div className={styles.closedActions}>
          <a href={help} className={styles.textLink}>
            <Typeset text={helpLabel} />
          </a>
        </div>
      </div>
    )
  }

  const [returns, lines] = await Promise.all([listAccountReturns(), lineOptions(info.lines, order.lines)])
  const paid = order.payments.find((p) => p.status === 'captured') ?? null
  const a = order.shippingAddress
  const mobile = formatMobile(order.mobile)
  // A return's messages go to the order's email address and by SMS, whether or not its updates go on WhatsApp.
  const reach = customerReach({ email: order.email, whatsapp: false }, settings)

  return (
    <div className={styles.page}>
      {crumbs}
      <div className={styles.intro}>
        <h1 className={styles.title}>Return items</h1>
        <p className={styles.lead}>
          Order <span className="unbroken" translate="no">{order.number}</span>, delivered on {formatShortDate(delivered)}. Returns are accepted until {formatDayMonth(info.closesOn)}.
        </p>
      </div>
      <ReturnRequest
        orderNumber={order.number}
        lines={[...lines]
          .sort((a, b) => Number(b.available > 0) - Number(a.available > 0))
          .map((line) => ({ ...line, note: noteFor(line, returns, order.number) }))}
        nothingLeft={nothingToReturn(returns.filter((r) => r.orderNumber === order.number))}
        reasons={info.reasons}
        pickupDates={info.pickupDates.map((value) => ({ value, label: formatWeekdayDate(new Date(`${value}T12:00:00+05:30`)) }))}
        address={{
          fullName: a.fullName,
          lines: [...streetLines(a), `${townAndState(a)} ${a.pin}`],
          landmark: a.landmark ?? null,
          mobile,
        }}
        sendTo={{ name: addressee(settings), ...parcelAddress(settings.contact) }}
        careEmail={settings.contact.clientServices.email}
        refund={refundRoute(paid, promises)}
        account={
          info.needsAccount
            ? {
                times: { upi: `Within ${promises.fastRefundWindow} ${AFTER}`, bank: `Within ${promises.refundWindow} ${AFTER}` },
                call: refundCall(mobile, info.terms.by === 'pickup' ? ' before the pickup' : ''),
              }
            : null
        }
        contact={{ mobile, byMobile: reach.mobile, email: reach.email ? order.email : null }}
        pickupHours={promises.pickupHours}
        checkDays={promises.returnCheckDays}
        packing={packingFor(settings.policies, info.terms.by)}
        terms={info.terms}
        exchangeAt={info.exchangeAt}
        carrier={usualCourier(settings.delivery)}
        helpHref={help}
        helpLabel={helpLabel}
        fees={info.fees}
        refundable={info.refundable}
      />
    </div>
  )
}

type OrderLine = NonNullable<Awaited<ReturnType<typeof getReturnable>>>['order']['lines'][number]

/** Each line with the sizes it could be exchanged for: the same colour, in stock now. The size bought is among them, for an item we got wrong. */
async function lineOptions(lines: ReturnableLine[], orderLines: OrderLine[]): Promise<Omit<ReturnLineOption, 'note'>[]> {
  const charts = await getSizeCharts()
  const alone = (name: string) => lines.filter((line) => line.name === name).length === 1
  return Promise.all(
    lines.map(async (line) => {
      const ordered = orderLines.find((l) => l.id === line.orderLineId)
      let exchangeSizes: ReturnLineOption['exchangeSizes'] = []
      let sizeOrder: string[] = []
      let exchangeNote = 'This item is no longer available, so it cannot be exchanged.'
      if (ordered?.productId && ordered.variantId) {
        // The after-sales read: an item bought keeps its exchange sizes whether or not it is still sold (spec/SIDES.md §15).
        const [product, stock] = await Promise.all([getProductForOrder(ordered.productSlug), getStock(ordered.productId, { exchange: true })])
        const variant = product?.variants.find((v) => v.id === ordered.variantId)
        if (product && variant) {
          const inColour = product.variants.filter((v) => v.colourId === variant.colourId)
          sizeOrder = inColour.map((v) => v.size)
          exchangeSizes = inColour
            .map((v) => ({ size: v.size, label: sizeLabel(product.sizeSystem, v.size, charts), stock: stock[v.id] ?? 0 }))
            .filter((s) => s.stock > 0)
          exchangeNote =
            product.sizeSystem === 'one-size'
              ? 'This item is available in one size only, so it cannot be exchanged.'
              : `Other sizes in ${line.colourName} are currently sold out.`
        }
      }
      return {
        orderLineId: line.orderLineId,
        name: line.name,
        shortName: shortName(line.name),
        called: alone(line.name) ? shortName(line.name) : shortName(inSize({ title: `${line.name} in ${line.colourName}`, sizeLabel: line.sizeLabel })),
        fabricLine: line.fabricLine,
        colourName: line.colourName,
        size: line.size,
        sizeLabel: line.sizeLabel,
        paid: line.paid,
        refunds: line.refunds,
        available: line.quantity,
        ordered: ordered?.quantity ?? line.quantity,
        image: { src: line.imageSrc, alt: line.imageAlt, swatch: isSwatchImage(line.imageSrc) },
        sizeOrder,
        exchangeSizes,
        exchangeNote,
        noReturns: line.noReturns,
        exchangeOnly: line.exchangeOnly,
      }
    }),
  )
}

/** Why a line cannot be chosen: it is already part of a return, said by where that return has got to. */
function noteFor(line: Omit<ReturnLineOption, 'note'>, returns: AccountReturn[], orderNumber: string): ReturnLineOption['note'] {
  if (line.available > 0) return null
  const ret = returns.find((r) => r.orderNumber === orderNumber && r.status !== 'cancelled' && r.lines.some((l) => l.orderLineId === line.orderLineId))
  if (!ret) return { text: 'Already returned.', link: null }
  const pickup = ret.pickupDate && !ret.pickupPassed ? formatWeekdayDate(new Date(`${ret.pickupDate}T12:00:00+05:30`)) : null
  const returned = ret.lines.find((l) => l.orderLineId === line.orderLineId)
  const exchanged = returned?.exchangeSize
  if (returned?.accepted === false) return { text: 'Not accepted for return.', link: { label: 'View your return', href: `/account/orders/${orderNumber}` } }
  // An item exchanged, refunded before another of the same return, or not refunded with the others: what became of this one.
  if (exchanged && ret.status === 'refunded') return { text: ret.exchangeAt === 'after' && !ret.newSize ? 'Return received.' : `Exchanged${forNewSize(exchanged)}.`, link: { label: 'Track your return', href: `/account/orders/${orderNumber}` } }
  if (returned?.refunded && ret.status === 'received') return { text: 'Returned. Refund issued.', link: { label: 'Track your refund', href: `/account/orders/${orderNumber}` } }
  if (!returned?.refunded && ret.status === 'refunded') return { text: 'Returned. No refund was due for this item.', link: { label: 'View your return', href: `/account/orders/${orderNumber}` } }
  switch (ret.status) {
    case 'refunded':
      return { text: `Returned. Refund issued${ret.refundedAt ? ` on ${formatShortDate(ret.refundedAt)}` : ''}.`, link: { label: 'Track your refund', href: `/account/orders/${orderNumber}` } }
    case 'exchanged':
      return { text: exchanged ? `Exchanged${forNewSize(exchanged)}.` : 'Returned.', link: null }
    case 'closed':
      return { text: 'Returned. This return is closed.', link: { label: 'View your return', href: `/account/orders/${orderNumber}` } }
    case 'received':
      return { text: exchanged || !ret.refundAmount ? 'Return received.' : 'Return received. We are checking the item and will then issue your refund.', link: { label: 'Track your return', href: `/account/orders/${orderNumber}` } }
    case 'picked_up':
      return { text: 'Picked up by the courier and on its way to us.', link: { label: 'Track your return', href: `/account/orders/${orderNumber}` } }
    default:
      return {
        text: `Return ${ret.number} booked${pickup ? `, with pickup on ${pickup}` : ''}.`,
        link: { label: 'Track your return', href: `/account/orders/${orderNumber}` },
      }
  }
}

const AFTER = 'after we receive your return'

/** Where a refund goes and how soon, from how the order was paid (Returns & exchanges page). */
function refundRoute(paid: PaidWith | null | undefined, promises: Pick<Promises, 'refundWindow' | 'fastRefundWindow'>): RefundRoute {
  const timing = `${refundWithin(returnRefundTiming(null, paid?.method), promises)} ${AFTER}`
  const detail = `Your refund will arrive ${timing}.`
  switch (paid?.method) {
    case 'upi':
      return { destination: 'the UPI account you paid from', detail: `${paid.upiId ? `UPI ID ${paid.upiId}. ` : ''}${detail}`, timing }
    case 'card':
      return { destination: paid.cardLast4 ? `your card ending ${paid.cardLast4}` : 'the card you paid with', detail, timing }
    case 'netbanking':
      return { destination: 'the bank account you paid from', detail, timing }
    case 'cod':
    case 'cash':
      // The return form asks for the account in place of the detail; the times are both, until it is given.
      return { destination: 'a UPI ID or bank account in your name', detail, timing }
    default:
      return { destination: 'your original payment method', detail, timing }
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

