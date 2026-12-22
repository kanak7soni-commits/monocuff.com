import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { usualCourier } from '@/lib/courier'
import { formatDayMonth } from '@/lib/dates'
import { pageMetadata } from '@/lib/metadata'
import { DELIVERY_DELAYED, isDispatched, isInProgress, isInTransit, NOT_DELIVERED, notDeliveredNote, statusName } from '@/lib/order-status'
import { arrivalLabel } from '@/lib/order-summary'
import { listAccountReturns, ordersInAnotherAccount, type SignsInWith } from '@/server/account'
import { formatMobile } from '@/server/auth'
import { listOrdersForUser } from '@/server/orders'
import { getSettings } from '@/server/site'
import { getShopScope } from '@/server/site/sides'
import { shopLink } from '@/server/standing-collections'
import { derivedSettings } from '@/lib/site/settings'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { formatINR } from '@/lib/money'
import { CourierLine, deliveryCodeWords } from '@/ui/ParcelWords'
import { Price } from '@/ui/Price'
import { Selvedge } from '@/ui/Selvedge'
import { Skeleton } from '@/ui/Skeleton'
import { Typeset } from '@/ui/Typeset'
import { TrackingTimeline } from '@/ui/TrackingTimeline'
import { AccountFrame, Greeting } from './AccountFrame'
import { accountOrder, isActiveReturn, type AccountOrder } from './orders-data'
import { ReturnProgress } from './ReturnProgress'
import { helpHref, isSwatchImage, LineItem, placedLabel, requireAccount, shortName } from './shared'
import shared from './account.module.css'
import styles from './overview.module.css'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings()
  return pageMetadata({
    title: 'Orders & returns',
    description: 'Track your orders, returns and refunds, and download GST invoices.',
    path: '/account',
    noIndex: true,
    store: settings.store,
  })
}

/**
 * Orders & returns (Account board): the order on its way with its tracking and delivery code,
 * other orders in progress, returns and refunds, and previous orders with their invoices. The
 * board's Fittings and repairs section is left out: Stitchford offers no fittings, alterations or
 * repairs (STITCHFORD.md §8). Signed-out visitors are sent to sign in and brought back here.
 */
export default function AccountPage() {
  return (
    <AccountFrame current="orders" heading={<Greeting next="/account" />}>
      <Suspense fallback={<OverviewPlaceholder />}>
        <Overview />
      </Suspense>
    </AccountFrame>
  )
}

async function Overview() {
  const user = await requireAccount('/account')
  await connection()
  const now = new Date()
  const [orders, returns] = await Promise.all([listOrdersForUser(user.id), listAccountReturns()])
  const views = await Promise.all(orders.map((o) => accountOrder(o, returns, now)))
  if (!views.length) return <NoOrders />

  const inProgress = views.filter((v) => isInProgress(v.status))
  const featured = inProgress.find((v) => isInTransit(v.status)) ?? inProgress[0] ?? null
  const others = inProgress.filter((v) => v !== featured)
  const earlier = views.filter((v) => !isInProgress(v.status))
  const active = returns.filter((r) => isActiveReturn(r, now))
  // The number given with the order: its delivery code goes there, whoever's account it is.
  const mobile = orders.find((o) => o.number === featured?.number)?.mobile

  return (
    <>
      {featured ? (
        <div className={styles.current}>
          <FeaturedOrder order={featured} mobile={mobile ? formatMobile(mobile) : null} />
          {others.map((order) => (
            <OrderRow key={order.id} order={order} />
          ))}
        </div>
      ) : null}

      {active.length ? (
        <div className={styles.returns} id="returns">
          {active.map((ret) => (
            <ReturnProgress key={ret.id} ret={ret} />
          ))}
        </div>
      ) : null}

      {earlier.length ? <EarlierOrders orders={earlier} now={now} /> : null}
    </>
  )
}

/** The order on its way: delivery date, carrier and AWB, the items, the delivery code and the tracking steps. */
async function FeaturedOrder({ order, mobile }: { order: AccountOrder; mobile: string | null }) {
  const settings = await getSettings()
  const care = derivedSettings(settings)
  const codeWords = deliveryCodeWords({ kind: order.codeKind, code: order.deliveryCode, mobile, byEmail: order.codeByEmail })
  const kickerId = `o-${order.number}-k`
  const headingId = `o-${order.number}`
  return (
    <section aria-labelledby={`${kickerId} ${headingId}`} className={styles.featured}>
      <Selvedge />
      <div className={styles.featuredBody}>
        <div className={styles.featuredHead}>
          <p id={kickerId} className={shared.kicker}>
            Order <span className="unbroken">{order.number}</span>, placed {formatDayMonth(order.placedAt)}
          </p>
          <h2 id={headingId} className={styles.headline}>
            {order.headline}
          </h2>
          {order.parcel.carrier ? (
            <CourierLine parcel={order.parcel} status={order.status} className={styles.shipping} />
          ) : order.headline === NOT_DELIVERED ? null : (
            <p className={styles.shipping}>
              {statusName(order.status)}. We will send your tracking number as soon as {usualCourier(settings.delivery)} collects your parcel.
            </p>
          )}
          {order.headline === NOT_DELIVERED ? <p className={styles.shipping}>{notDeliveredNote(order.parcel.carrier !== null)}</p> : null}
          {order.headline === DELIVERY_DELAYED ? (
            <p className={shared.muted}>
              We are sorry for the delay. Your order was expected on {arrivalLabel(order.estimatedDelivery)}. For an update, please{' '}
              <a href={helpHref(care, order.number)}>{care.whatsappHref ? 'chat with us on WhatsApp' : `call ${settings.contact.clientServices.phone}`}</a>.
            </p>
          ) : null}
        </div>

        {order.timeline ? (
          <TrackingTimeline events={order.timeline.events} upcoming={order.timeline.upcoming} now={new Date()} className={styles.timeline} />
        ) : null}

        <div className={styles.featuredMain}>
          <ul className={styles.lines} aria-label={`Items in order ${order.number}`}>
            {order.lines.map((line) => (
              <li key={line.id}>
                <LineItem line={line} />
              </li>
            ))}
          </ul>

          {isInTransit(order.status) && order.headline !== NOT_DELIVERED && codeWords ? (
            <p className={shared.note}>
              <Icon name="mobile" className={shared.noteIcon} />
              <span>{codeWords}</span>
            </p>
          ) : null}

          <div className={shared.actions}>
            {isDispatched(order.status) ? (
              <Button href={`/invoice/${order.number}`} variant="secondary">
                Download GST invoice
              </Button>
            ) : null}
            <Link href={`/account/orders/${order.number}`} className={shared.textLink}>
              Order details
            </Link>
            <a href={helpHref(care, order.number)} className={shared.textLink}>
              Get help with this order
            </a>
          </div>
        </div>
      </div>
    </section>
  )
}

/** Another order in progress, in one line: "Order SF-0418, placed 25 October. Confirmed. Arrives Thursday 29 October." */
function OrderRow({ order }: { order: AccountOrder }) {
  const id = `o-${order.number}`
  return (
    <section aria-labelledby={id} className={styles.row}>
      <div className={styles.thumbs} aria-hidden="true">
        {order.lines.slice(0, 3).map((line) => (
          <Image
            key={line.id}
            src={line.image.src}
            alt=""
            width={40}
            height={50}
            sizes="40px"
            quality={60}
            className={isSwatchImage(line.image.src) ? `${styles.thumb} ${shared.pinked}` : styles.thumb}
          />
        ))}
      </div>
      <div className={styles.rowText}>
        <h2 id={id} className={styles.rowHeading}>
          Order <span className="unbroken">{order.number}</span>, placed {formatDayMonth(order.placedAt)}
        </h2>
        <span className={shared.muted}>{order.sentence}</span>
      </div>
      <Price amount={order.total} className={styles.rowPrice} />
      <Link href={`/account/orders/${order.number}`} className={shared.textLink}>
        View order<span className="visually-hidden"> {order.number}</span>
      </Link>
    </section>
  )
}

function returnNotes(order: AccountOrder): string[] {
  const notes: string[] = []
  const listed = (lines: AccountOrder['returns'][number]['lines']) => {
    const names = lines.map((l) => shortName(l.name))
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '')
  }
  for (const ret of order.returns) {
    const refused = listed(ret.lines.filter((l) => l.accepted === false))
    const list = listed(ret.lines.filter((l) => l.accepted !== false))
    const booked = ret.status === 'requested' || ret.status === 'pickup_scheduled'
    const kind = ret.resolution === 'exchange' || ret.status === 'exchanged' ? 'exchange' : 'return'
    // As the office moves it on: booked, then done once the courier has called; or called off.
    if (ret.status === 'cancelled') notes.push(`${list} ${kind} cancelled`)
    else if (booked) notes.push(`${list} ${kind} booked`)
    else if (list) notes.push(`${list} ${kind === 'exchange' ? 'exchanged' : 'returned'}`)
    if (refused) notes.push(`${refused} not accepted for return`)
  }
  if (order.status === 'delivered' && !order.returnsOpen && !order.returnsByCare) notes.push('Return window closed')
  return notes
}

/** Previous orders (Account board): a table from 768 px; on phones each order reads as a short block. */
function EarlierOrders({ orders, now }: { orders: AccountOrder[]; now: Date }) {
  return (
    <section aria-labelledby="h-past" className={styles.past}>
      <h2 id="h-past" className={shared.h2}>
        Previous orders
      </h2>
      <table role="table" aria-labelledby="h-past" className={styles.table}>
        <thead role="rowgroup" className={styles.thead}>
          <tr role="row">
            <th role="columnheader" scope="col" className={styles.colOrder}>
              Order
            </th>
            <th role="columnheader" scope="col" className={styles.colPlaced}>
              Placed
            </th>
            <th role="columnheader" scope="col">
              Items
            </th>
            <th role="columnheader" scope="col" className={styles.colTotal}>
              Total
            </th>
            <th role="columnheader" scope="col" className={styles.colStatus}>
              Status
            </th>
            <th role="columnheader" scope="col" className={styles.colActions}>
              <span className="visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {orders.map((order) => {
            const notes = returnNotes(order)
            const one = order.returnable.length === 1 && order.returnable[0]!.quantity === 1 ? order.returnable[0]! : null
            return (
              <tr role="row" key={order.id} className={styles.tr}>
                <th role="rowheader" scope="row" className={styles.cellOrder}>
                  <Link href={`/account/orders/${order.number}`}>{order.number}</Link>
                </th>
                <td role="cell" className={styles.cellPlaced}>
                  <span className={styles.phoneLabel} aria-hidden="true">
                    Placed{' '}
                  </span>
                  {placedLabel(order.placedAt, now)}
                </td>
                <td role="cell" className={styles.cellItems}>
                  {order.lines.map((l) => (
                    <span key={l.id} className={styles.itemName}>
                      {l.name}
                      {l.quantity > 1 ? (
                        <>
                          {' '}
                          (<span className="num">{l.quantity}</span>)
                        </>
                      ) : null}
                    </span>
                  ))}
                </td>
                <td role="cell" className={styles.cellTotal}>
                  <Price amount={order.total} />
                </td>
                <td role="cell" className={styles.cellStatus}>
                  <span>{order.status === 'delivered' ? 'Delivered' : 'Cancelled'}</span>
                  {notes.map((note) => (
                    <span key={note} className={styles.statusNote}>
                      {note}
                    </span>
                  ))}
                </td>
                <td role="cell" className={styles.cellActions}>
                  <span className={styles.actionList}>
                    {order.returnsOpen && order.returnable.length ? (
                      <>
                        <Link href={`/account/orders/${order.number}/return`}>
                          {one ? `Return the ${shortName(one.name)}` : 'Return items'}
                          {one ? null : <span className="visually-hidden"> from order {order.number}</span>}
                        </Link>
                        <span className={styles.statusNote}>Returns accepted until {formatDayMonth(order.returnsCloseOn!)}</span>
                      </>
                    ) : null}
                    {isDispatched(order.status) ? (
                      <Link href={`/invoice/${order.number}`} prefetch={false} className={styles.invoiceLink}>
                        Download GST invoice<span className="visually-hidden"> for order {order.number}</span>
                      </Link>
                    ) : null}
                  </span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}

const SIGN_IN_WORDS: Record<SignsInWith, string> = { mobile: 'mobile number', email: 'email address' }

/** An account without orders: what it will show, and where orders placed another way can be found. */
async function NoOrders() {
  const [{ policies }, scope, elsewhere] = await Promise.all([getSettings(), getShopScope(), ordersInAnotherAccount()])
  const shop = await shopLink(scope.only ?? 'men', scope)
  return (
    <section aria-labelledby="h-none" className={styles.empty}>
      <h2 id="h-none" className={shared.h2}>
        You have no orders yet
      </h2>
      <p className={styles.body}>
        Once you place an order, you can track it here, request a return and download your GST invoice. Delivery is free{' '}
        {policies.freeDeliveryFrom > 0 && policies.standardFee > 0 ? (
          <>
            on orders of <span className="price">{formatINR(policies.freeDeliveryFrom)}</span> or more
          </>
        ) : (
          'across India'
        )}
        ,{' '}
        {policies.returnFee > 0 ? (
          <Typeset text={`and a return within ${policies.returnDays} days costs ${formatINR(policies.returnFee)}, with doorstep pickup.`} />
        ) : (
          `and returns are free within ${policies.returnDays} days, with doorstep pickup.`
        )}
      </p>
      {elsewhere ? (
        <p className={styles.body}>
          Orders placed with this {SIGN_IN_WORDS[elsewhere.placedWith]} are in another account. To see them, sign out, then sign in with the {SIGN_IN_WORDS[elsewhere.signsInWith]} of that account.
        </p>
      ) : null}
      <p className={styles.body}>
        If you placed an order without signing in, you can follow it in <Link href="/track">Track an order</Link>.
      </p>
      <div className={shared.actions}>
        <Link href={shop.href} className={shared.textLink}>
          {shop.label}
        </Link>
      </div>
    </section>
  )
}

function OverviewPlaceholder() {
  return (
    <div className={styles.placeholder} aria-busy="true">
      <span className="visually-hidden">Loading your orders</span>
      <div className={styles.placeholderPanel}>
        <Skeleton width={220} height={16} />
        <Skeleton width="60%" height={44} />
        <Skeleton width={260} height={16} />
        <Skeleton height={108} />
      </div>
      <Skeleton width={200} height={28} />
      <Skeleton lines={3} height={20} />
    </div>
  )
}
