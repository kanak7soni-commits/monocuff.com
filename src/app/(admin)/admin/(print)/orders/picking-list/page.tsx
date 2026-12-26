import type { Metadata } from 'next'
import { Fragment, Suspense } from 'react'
import { countLabel, formatStamp } from '@/lib/admin-format'
import { inSentence } from '@/lib/admin-orders'
import type { SearchParamsRecord } from '@/lib/admin-query'
import { numbersFrom } from '@/lib/office-orders'
import { pickingList } from '@/server/admin/order-papers'
import { requireStaff } from '@/server/admin/session'
import { Skeleton } from '@/ui/Skeleton'
import { LeftOut, NothingToPrint, PaperBar } from '../../_papers'
import styles from '../../_papers/papers.module.css'

export const metadata: Metadata = { title: 'Picking list' }

/**
 * /admin/orders/picking-list: everything in the orders waiting to be packed, gathered by product and
 * size, with a box to tick and the orders each is for. `?orders=` narrows it to those ticked. Orders
 * on hold are left out.
 */
export default function PickingListPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <Suspense fallback={<Skeleton lines={14} />}>
      <PickingList searchParams={searchParams} />
    </Suspense>
  )
}

async function PickingList({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  await requireStaff('orders.view', '/admin/orders')
  const numbers = numbersFrom((await searchParams).orders)
  const { orders, more, rows } = await pickingList(numbers)
  const pieces = rows.reduce((t, r) => t + r.quantity, 0)
  return (
    <>
      <PaperBar numbers={numbers ?? []} what="" printable={rows.length > 0} />
      <LeftOut numbers={numbers?.filter((n) => !orders.includes(n)) ?? []} why="Only orders waiting to be packed, and not on hold, are on the picking list." />
      {rows.length ? (
        <article className={styles.sheet} aria-labelledby="picking-title">
          <header className={styles.head}>
            <div>
              <h1 id="picking-title" className={styles.title}>
                Picking list
              </h1>
              <p className={styles.detail}>
                {countLabel(pieces, 'item')} for {countLabel(orders.length, 'order')} to pack. Printed {inSentence(formatStamp(new Date()))}.
              </p>
              {more > 0 ? <p className={styles.detail}>The first {orders.length} orders. {countLabel(more, 'more order')} to pack.</p> : null}
            </div>
          </header>
          <div className={styles.body}>
            <table className={styles.table}>
              <caption className="visually-hidden">Items to pick</caption>
              <thead>
                <tr>
                  <th scope="col">
                    <span className="visually-hidden">Picked</span>
                  </th>
                  <th scope="col">Item</th>
                  <th scope="col">SKU</th>
                  <th scope="col">Quantity</th>
                  <th scope="col">Orders</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key}>
                    <td>
                      <span className={styles.box} />
                    </td>
                    <th scope="row">
                      <span className={styles.item}>{row.name}</span>
                      <span className={styles.detail}>
                        {row.colourName}, {row.sizeLabel.charAt(0).toLowerCase()}
                        {row.sizeLabel.slice(1)}
                      </span>
                    </th>
                    <td className={`${styles.nowrap} num`}>{row.sku}</td>
                    <td className={`${styles.quantity} num`}>{row.quantity}</td>
                    <td>
                      {row.orders.map((o, index) => (
                        <Fragment key={o.number}>
                          {index ? ', ' : null}
                          <span className="unbroken">{o.quantity > 1 ? `${o.number} (${o.quantity})` : o.number}</span>
                        </Fragment>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      ) : (
        <NothingToPrint title="Nothing to pick">There are no orders waiting to be packed.</NothingToPrint>
      )}
    </>
  )
}
