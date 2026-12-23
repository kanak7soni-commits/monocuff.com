import type { Metadata } from 'next'
import { Suspense } from 'react'
import { countLabel } from '@/lib/admin-format'
import type { SearchParamsRecord } from '@/lib/admin-query'
import { formatFullDate } from '@/lib/dates'
import { isReplacement, numbersFrom, returnsFromAccount } from '@/lib/office-orders'
import { itemReturnsNote, limitedReturnsIn } from '@/lib/return-terms'
import { brandOf, type SiteSettings } from '@/lib/site/settings'
import { orderPapers, type OrderPaper } from '@/server/admin/order-papers'
import { requireStaff } from '@/server/admin/session'
import { returnHelp } from '@/server/messages'
import { getSettings } from '@/server/site'
import { Selvedge } from '@/ui/Selvedge'
import { Skeleton } from '@/ui/Skeleton'
import { Typeset } from '@/ui/Typeset'
import { Wordmark } from '@/ui/Wordmark'
import { LeftOut, NothingToPrint, PaperBar, PostalAddress } from '../../_papers'
import styles from '../../_papers/papers.module.css'

export const metadata: Metadata = { title: 'Packing slips' }

/**
 * /admin/orders/packing-slips?orders=SF-0419,SF-0421: the slip that goes in each parcel, one to a
 * page: the items with their sizes and SKUs, where they go, and how to return them. No amounts, so it
 * can go in a gift; the GST invoice has those.
 */
export default function PackingSlipsPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <Suspense fallback={<Skeleton lines={14} />}>
      <PackingSlips searchParams={searchParams} />
    </Suspense>
  )
}

async function PackingSlips({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  await requireStaff('orders.view', '/admin/orders')
  const numbers = numbersFrom((await searchParams).orders) ?? []
  const [{ papers, leftOut }, settings] = await Promise.all([orderPapers(numbers), getSettings()])
  return (
    <>
      <PaperBar numbers={numbers} what={papers.length ? countLabel(papers.length, 'packing slip') : ''} printable={papers.length > 0} />
      <LeftOut numbers={leftOut} why="A packing slip is available once an order is confirmed, and not after it is cancelled." />
      {papers.length ? (
        papers.map((paper) => <Slip key={paper.order.id} paper={paper} settings={settings} />)
      ) : (
        <NothingToPrint title="No packing slips">Tick the orders on the Orders list, then choose Packing slips.</NothingToPrint>
      )}
    </>
  )
}

function Slip({ paper: { order, lines, replaces }, settings }: { paper: OrderPaper; settings: SiteSettings }) {
  const care = settings.contact.clientServices
  const pieces = lines.reduce((t, l) => t + l.quantity, 0)
  return (
    <article className={styles.sheet} aria-label={`Packing slip for order ${order.number}`}>
      <Selvedge />
      <header className={styles.head}>
        <div>
          <p className={styles.wordmark}>
            <Wordmark brand={brandOf(settings)} named />
          </p>
          <h1 className={styles.title}>Packing slip</h1>
          <dl className={styles.facts}>
            <div>
              <dt>Order number</dt>
              <dd className="num">{order.number}</dd>
            </div>
            <div>
              <dt>Order date</dt>
              <dd>{formatFullDate(order.placedAt ?? order.createdAt)}</dd>
            </div>
            <div>
              <dt>Items</dt>
              <dd className="num">{pieces}</dd>
            </div>
          </dl>
        </div>
        <div>
          <h2 className={styles.label}>{order.shippingAddress.line1 ? 'Delivery address' : 'Customer'}</h2>
          <PostalAddress address={order.shippingAddress} />
        </div>
      </header>
      <div className={styles.body}>
        {isReplacement(order) ? <p className={styles.detail}>{replaces ? `Replacement for order ${replaces}, free of charge.` : 'Replacement, free of charge.'}</p> : null}
        <table className={styles.table}>
          <caption className="visually-hidden">Items in order {order.number}</caption>
          <thead>
            <tr>
              <th scope="col">Item</th>
              <th scope="col">SKU</th>
              <th scope="col" className={styles.end}>
                Quantity
              </th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.id}>
                <th scope="row">
                  <span className={styles.item}>{line.name}</span>
                  <span className={styles.detail}>
                    {line.colourName}, {line.sizeLabel.charAt(0).toLowerCase()}
                    {line.sizeLabel.slice(1)}
                  </span>
                  {itemReturnsNote(line) ? <span className={styles.detail}>{itemReturnsNote(line)}</span> : null}
                </th>
                <td className={`${styles.nowrap} num`}>{line.sku}</td>
                <td className={`${styles.end} ${styles.quantity} num`}>{line.quantity}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <footer className={styles.foot}>
        {settings.contact.packingNote ? (
          <p className={styles.slipNote}>
            <Typeset text={settings.contact.packingNote} />
          </p>
        ) : null}
        <h2 className={styles.label}>{settings.policies.exchangesOn ? 'Returns and exchanges' : 'Returns'}</h2>
        <p>{returnHelp(settings, { orderNumber: order.number, hasAccount: returnsFromAccount(order), returns: { limited: limitedReturnsIn(lines), fee: order.returnFee, courierCap: order.returnCourierCap, noAddress: !order.shippingAddress.line1 } })}</p>
        <p className={styles.small}>
          Customer care {care.phone}, {care.email}.
        </p>
      </footer>
    </article>
  )
}
