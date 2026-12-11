import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { formatDayMonth } from '@/lib/dates'
import { pageMetadata } from '@/lib/metadata'
import { isDispatched, isInProgress, isInTransit, statusName } from '@/lib/order-status'
import { arrivalLabel } from '@/lib/order-summary'
import { listAccountReturns } from '@/server/account'
import { formatMobile } from '@/server/auth'
import { listOrdersForUser } from '@/server/orders'
import { getSettings } from '@/server/site'
import { getShopScope } from '@/server/site/sides'
import { derivedSettings } from '@/lib/site/settings'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { PatternPaper } from '@/ui/PatternPaper'
import { formatINR } from '@/lib/money'
import { Price } from '@/ui/Price'
import { Selvedge } from '@/ui/Selvedge'
import { Skeleton } from '@/ui/Skeleton'
import { TrackingTimeline } from '@/ui/TrackingTimeline'
import { AccountFrame, Greeting } from './AccountFrame'
import { CoatFlat } from './CoatFlat'
import { accountOrder, isActiveReturn, type AccountOrder } from './orders-data'
import { ReturnProgress } from './ReturnProgress'
import { helpHref, isSwatchImage, LineItem, placedLabel, requireAccount, shortName } from './shared'
import shared from './account.module.css'
import styles from './overview.module.css'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings()
  return pageMetadata({
    title: 'Orders & returns',
    description: 'Track your orders, follow returns and refunds, and download GST invoices.',
    path: '/account',
    noIndex: true,
    siteName: settings.store.name,
  })
}

/**
 * Orders & returns (Account board): the order on its way with its tracking and delivery code,
 * other orders in progress, returns and refunds, earlier orders with their invoices, and
 * alterations. Signed-out visitors are sent to sign in and brought back here.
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
  const fitting = views.find((v) => v.sleeveAndHem && v.alterationsOpen && v.status !== 'cancelled') ?? null
  const mobile = user.mobile ? formatMobile(user.mobile) : null

  return (
    <>
      {featured ? (
        <div className={styles.current}>
          <FeaturedOrder order={featured} mobile={mobile} />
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

      <Fittings piece={fitting?.sleeveAndHem ?? null} />
    </>
  )
}

/** The order on its way: delivery date, carrier and AWB, the items, the delivery code and the tracking steps. */
async function FeaturedOrder({ order, mobile }: { order: AccountOrder; mobile: string | null }) {
  const settings = await getSettings()
  const { whatsappHref } = derivedSettings(settings)
  const kickerId = `o-${order.number}-k`
  const headingId = `o-${order.number}`
  return (
    <section aria-labelledby={`${kickerId} ${headingId}`} className={styles.featured}>
      <Selvedge />
      <div className={styles.featuredBody}>
        <div className={styles.featuredHead}>
          <p id={kickerId} className={shared.kicker}>
            Order {order.number}, placed {formatDayMonth(order.placedAt)}
          </p>
          <h2 id={headingId} className={styles.headline}>
            {order.headline}
          </h2>
          <p className={styles.shipping}>
            {order.carrier && order.awb ? (
              <>
                {order.status === 'out_for_delivery' ? 'Out for delivery' : 'Shipped'} with {order.carrier}, AWB{' '}
                <span className="num">{order.awb}</span>
              </>
            ) : (
              `${statusName(order.status)}. We send the tracking number as soon as ${settings.delivery.carrier} collects your parcel.`
            )}
          </p>
          {order.headline === 'Running late' ? (
            <p className={shared.muted}>
              We expected to deliver it on {arrivalLabel(order.estimatedDelivery)}. For the latest news,{' '}
              <a href={helpHref(whatsappHref, order.number)}>chat with a client advisor</a>.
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

          {isInTransit(order.status) ? (
            <p className={shared.note}>
              <Icon name="mobile" className={shared.noteIcon} />
              <span>
                {order.deliveryCode ? (
                  <>
                    Your delivery code is <strong className="num">{order.deliveryCode}</strong>. Share it with the courier to receive your parcel
                    {mobile ? (
                      <>
                        ; we also send it to <span className="num">{mobile}</span> on the day of delivery.
                      </>
                    ) : (
                      '.'
                    )}
                  </>
                ) : (
                  <>
                    On the day of delivery we send a one-time code{mobile ? <> to <span className="num">{mobile}</span></> : null}. Share it with the
                    courier to receive your parcel.
                  </>
                )}
              </span>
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
            <a href={helpHref(whatsappHref, order.number)} className={shared.textLink}>
              Get help with this order
            </a>
          </div>
        </div>
      </div>
    </section>
  )
}

/** Another order in progress, in one line: "Order MC-0418, placed 25 October. Confirmed. Arrives Thursday 29 October." */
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
          Order {order.number}, placed {formatDayMonth(order.placedAt)}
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
  for (const ret of order.returns) {
    const names = ret.lines.map((l) => shortName(l.name))
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '')
    const booked = ret.status === 'requested' || ret.status === 'pickup_scheduled'
    const kind = ret.resolution === 'exchange' ? 'exchange' : 'return'
    // As the office moves it on: booked, then done once the courier has called; or called off.
    if (ret.status === 'cancelled') notes.push(`${list} ${kind} cancelled`)
    else if (booked) notes.push(`${list} ${kind} booked`)
    else notes.push(`${list} ${kind === 'exchange' ? 'exchanged' : 'returned'}`)
  }
  if (order.status === 'delivered' && !order.returnsOpen) notes.push('Return window closed')
  return notes
}

/** Earlier orders (Account board): a table from 768 px; on phones each order reads as a short block. */
function EarlierOrders({ orders, now }: { orders: AccountOrder[]; now: Date }) {
  return (
    <section aria-labelledby="h-past" className={styles.past}>
      <h2 id="h-past" className={shared.h2}>
        Earlier orders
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
                        <span className={styles.statusNote}>Returns open until {formatDayMonth(order.returnsCloseOn!)}</span>
                      </>
                    ) : order.status === 'delivered' && order.alterable ? (
                      <Link href="/services/fittings#repairs">
                        Book a repair<span className="visually-hidden"> for order {order.number}</span>
                      </Link>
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

/** Fittings and repairs (Account board), for the latest piece that can still be altered at no charge. */
async function Fittings({ piece }: { piece: string | null }) {
  const { policies, contact } = await getSettings()
  const name = piece ? shortName(piece) : null
  return (
    <section aria-labelledby="h-fit" className={styles.fit}>
      <PatternPaper className={styles.fitArt}>
        <CoatFlat />
      </PatternPaper>
      <div className={styles.fitText}>
        <p className={shared.kicker}>Fittings and repairs</p>
        <h2 id="h-fit" className={shared.h2}>
          {name ? `Alterations for your ${name}` : 'We alter and repair what we make'}
        </h2>
        <p className={styles.body}>
          {name
            ? `Your ${name} comes with complimentary sleeve and hem alterations within ${policies.alterationDays} days of delivery. Book a fitting at our atelier in ${contact.atelier.area}, or by video from anywhere in India.`
            : `Sleeve and hem alterations are complimentary within ${policies.alterationDays} days of delivery. Book a fitting at our atelier in ${contact.atelier.area}, or by video from anywhere in India.`}
        </p>
        <p className={styles.small}>Relining, new buttons and other repairs are booked the same way.</p>
        <div className={styles.fitButtons}>
          <Button href="/services/fittings#book">Book a fitting</Button>
          <Button href="/services/fittings#repairs" variant="secondary">
            Book a repair
          </Button>
        </div>
      </div>
    </section>
  )
}

async function NoOrders() {
  const [{ policies }, scope] = await Promise.all([getSettings(), getShopScope()])
  return (
    <section aria-labelledby="h-none" className={styles.empty}>
      <h2 id="h-none" className={shared.h2}>
        You have not placed an order yet
      </h2>
      <p className={styles.body}>
        Your orders, deliveries, returns and GST invoices will appear here. Delivery is free{' '}
        {policies.freeDeliveryFrom > 0 && policies.standardFee > 0 ? (
          <>
            on orders of <span className="price">{formatINR(policies.freeDeliveryFrom)}</span> or more
          </>
        ) : (
          'across India'
        )}
        , and returns are free within {policies.returnDays} days, with doorstep pickup.
      </p>
      <div className={shared.actions}>
        {/* One link while the shop sells one side: the side's name only told the sides apart (SIDES.md §3, §15). */}
        {scope.only ? (
          <Link href={`/${scope.only}/new-in`} className={shared.textLink}>
            Shop new in
          </Link>
        ) : (
          <>
            <Link href="/women/new-in" className={shared.textLink}>
              Shop women&rsquo;s new in
            </Link>
            <Link href="/men/new-in" className={shared.textLink}>
              Shop men&rsquo;s new in
            </Link>
          </>
        )}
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
