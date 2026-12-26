import type { Metadata } from 'next'
import { Suspense } from 'react'
import { countLabel } from '@/lib/admin-format'
import type { SearchParamsRecord } from '@/lib/admin-query'
import { streetLines, townAndState } from '@/lib/address'
import { labelFits } from '@/lib/label-fit'
import { formatINR } from '@/lib/money'
import { cashToCollect, isReplacement, numbersFrom } from '@/lib/office-orders'
import { returnLabel } from '@/lib/site/parcels'
import { orderPapers, type OrderPaper } from '@/server/admin/order-papers'
import { requireStaff } from '@/server/admin/session'
import { formatMobile } from '@/server/auth'
import { getSettings } from '@/server/site'
import { LabelSheets, LabelSize } from '@/ui/admin/LabelSheets'
import { Skeleton } from '@/ui/Skeleton'
import { LeftOut, NothingToPrint, PaperBar, PostalAddress } from '../../_papers'
import styles from '../../_papers/papers.module.css'

export const metadata: Metadata = { title: 'Address labels' }

/**
 * /admin/orders/labels?orders=SF-0419,SF-0421: an address label for each parcel, four to a sheet of
 * A4 (A6 each) or one to a 100 × 150 mm label, as chosen beside Print (LabelSize): where it goes, the
 * cash to collect, the order, and where it returns to, which is the shop's address for parcels today,
 * whatever address the order was sold from.
 */
export default function LabelsPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <Suspense fallback={<Skeleton lines={14} />}>
      <Labels searchParams={searchParams} />
    </Suspense>
  )
}

async function Labels({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  await requireStaff('orders.view', '/admin/orders')
  const numbers = numbersFrom((await searchParams).orders) ?? []
  const [read, settings] = await Promise.all([orderPapers(numbers), getSettings()])
  // One handed over at a stall has no address to send to.
  const papers = read.papers.filter((p) => p.order.shippingAddress.line1)
  const leftOut = numbers.filter((n) => !papers.some((p) => p.order.number === n))
  return (
    <>
      <PaperBar numbers={numbers} what={papers.length ? countLabel(papers.length, 'label') : ''} printable={papers.length > 0} choice={papers.length ? <LabelSize /> : null} />
      <LeftOut numbers={leftOut} why="A label is available for a confirmed order with a delivery address." />
      {papers.length ? <h1 className="visually-hidden">Address labels</h1> : null}
      {papers.length ? (
        <LabelSheets className={styles.labels}>
          {papers.map((paper) => (
            <Label key={paper.order.id} paper={paper} from={returnLabel(settings)} />
          ))}
        </LabelSheets>
      ) : (
        <NothingToPrint title="No address labels">Tick the orders on the Orders list, then choose Address labels.</NothingToPrint>
      )}
    </>
  )
}

function Label({ paper: { order, lines, shipment }, from }: { paper: OrderPaper; from: ReturnType<typeof returnLabel> }) {
  const collect = cashToCollect(order)
  const address = order.shippingAddress
  const mobile = address.mobile || order.mobile
  const items = countLabel(lines.reduce((t, l) => t + l.quantity, 0), 'item')
  const instructions = order.deliveryInstructions && `Delivery instructions: ${order.deliveryInstructions}`
  const returnTo = `${from.legalName ? `${from.legalName}, ` : ''}${from.address}. Telephone ${from.phone}.`
  // A long address, or an ordinary one in capitals, prints smaller, so that nothing is cut off.
  const fits = labelFits({
    name: address.fullName,
    address: [...streetLines(address), ...(address.landmark ? [`Landmark: ${address.landmark}`] : []), `Mobile ${formatMobile(mobile)}`],
    town: `${townAndState(address)} ${address.pin}`,
    collect: collect ? `Cash on delivery: collect ${formatINR(collect)}` : 'Replacement. Do not collect cash.',
    instructions,
    facts: [`Order ${order.number}`, items, ...(order.deliveryMethod === 'express' ? ['Express'] : []), ...(shipment ? [`${shipment.carrier}, AWB ${shipment.awb ?? ''}`] : [])],
    from: [from.name, returnTo],
  })
  return (
    <article className={styles.parcel} data-long={!fits || undefined} aria-label={`Address label for order ${order.number}`}>
      <div>
        <h2 className={styles.label}>Deliver to</h2>
        <PostalAddress address={address} mobile={mobile} large />
      </div>
      <p className={styles.collect}>
        {collect ? (
          <>
            Cash on delivery: collect <span className="price">{formatINR(collect)}</span>
          </>
        ) : isReplacement(order) ? (
          'Replacement. Do not collect cash.'
        ) : (
          'Prepaid. Do not collect cash.'
        )}
      </p>
      {instructions ? <p>{instructions}</p> : null}
      <p className={styles.parcelFacts}>
        <span>
          Order <strong className="num">{order.number}</strong>
        </span>
        <span>{items}</span>
        {order.deliveryMethod === 'express' ? <strong>Express</strong> : null}
        {shipment ? (
          <span>
            {shipment.carrier}
            {shipment.awb ? (
              <>
                , AWB <span className="num">{shipment.awb}</span>
              </>
            ) : null}
          </span>
        ) : null}
      </p>
      <div className={styles.from}>
        <h2 className={styles.label}>If undelivered, return to</h2>
        <p>
          <strong>{from.name}</strong>
          <br />
          {returnTo}
        </p>
      </div>
    </article>
  )
}
