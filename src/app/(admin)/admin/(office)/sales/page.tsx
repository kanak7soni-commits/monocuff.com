import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { countLabel } from '@/lib/admin-format'
import { ordersPlacedHref } from '@/lib/admin-overview'
import { dateParam, hrefWith, type SearchParamsRecord } from '@/lib/admin-query'
import { istDateValue } from '@/lib/admin-orders'
import { formatINR } from '@/lib/money'
import { FIGURES_COUNT, dateLabel, excludedLine, nearestRupee, periodLabel, salesPeriod, usualPeriods, type DatedTally, type Period } from '@/lib/sales-figures'
import { salesByDate, salesByProduct } from '@/server/admin/figures'
import { requireStaff } from '@/server/admin/session'
import { Count } from '@/ui/Count'
import { AdminSection } from '@/ui/admin/AdminSection'
import { DataTable } from '@/ui/admin/DataTable'
import { FigureList } from '@/ui/admin/FigureList'
import { FilterDate, FiltersBar } from '@/ui/admin/FiltersBar'
import { PageHeader } from '@/ui/admin/PageHeader'
import { QueueLinks } from '@/ui/admin/QueueLinks'
import { Skeleton } from '@/ui/Skeleton'
import { ProductsSold } from './ProductsSold'
import styles from './sales.module.css'

export const metadata: Metadata = { title: 'Sales figures' }

const PATH = '/admin/sales'

const rupees = (amount: number) => <span className="price">{formatINR(nearestRupee(amount))}</span>
const figuresHref = ({ from, to }: Period) => hrefWith(PATH, {}, { from, to })

/**
 * /admin/sales?from=2026-10-01&to=2026-10-31: orders, sales and refunds between two days in India, what
 * each product sold with its colours and sizes, and the same by day, or by month for more than 31 days.
 * This month to start with. What is counted is decided in src/server/admin/figures.ts, for Overview too.
 */
export default function SalesPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <PageHeader title="Sales figures" description="Orders, sales and refunds for the dates you choose, and what each product sold." />
      <Suspense fallback={<Skeleton lines={12} />}>
        <Sales searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function Sales({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const params = await searchParams
  await requireStaff('figures.view', hrefWith(PATH, params, {}))
  const now = new Date()
  const period = salesPeriod({ from: dateParam(params, 'from'), to: dateParam(params, 'to') }, now)
  const [{ by, total, rows, otherRefunds }, products] = await Promise.all([salesByDate(period), salesByProduct(period)])
  const excluded = excludedLine(total)
  const today = istDateValue(now)
  const download = (part: 'product' | 'date') => hrefWith(`${PATH}/export`, {}, { ...period, part })

  return (
    <>
      <QueueLinks label="Usual dates" links={usualPeriods(now).map(({ label, ...dates }) => ({ label, href: figuresHref(dates), current: dates.from === period.from && dates.to === period.to }))} />
      <div className={styles.dates}>
        <FiltersBar action={PATH} label="Choose the dates" submitLabel="View figures">
          <FilterDate name="from" label="From" defaultValue={period.from} max={today} />
          <FilterDate name="to" label="To" defaultValue={period.to} max={today} />
        </FiltersBar>
      </div>

      <AdminSection
        title={periodLabel(period)}
        found={periodLabel(period)}
        actions={
          <Link href={ordersPlacedHref(period.from, period.to)} prefetch={false}>
            View these orders
          </Link>
        }
      >
        <FigureList
          items={[
            { label: 'Sales, including GST', amount: total.sales },
            { label: 'Sales, excluding GST', amount: total.net },
            { label: 'Refunds paid', amount: total.refunds },
            { label: 'Sales less refunds', amount: total.kept },
            { label: 'Orders', count: total.orders },
            { label: 'Items sold', count: total.items },
            { label: 'Average order value', amount: total.average },
            { label: 'GST included', amount: total.tax },
          ]}
        />
        <div className={styles.notes}>
          {excluded ? <p>{excluded}</p> : null}
          <p>{FIGURES_COUNT} Refunds count on the day they were paid, whenever the order was placed.</p>
          {otherRefunds ? (
            <p>
              Another {rupees(otherRefunds)} was refunded for cancelled orders, cancelled items or payments made twice. It is not deducted, because these amounts are not included in the sales above.
            </p>
          ) : null}
        </div>
      </AdminSection>

      <AdminSection
        title="By product"
        description={products.length ? 'Open a product for its colours and sizes.' : undefined}
        actions={
          products.length ? (
            <a href={download('product')}>
              Download sales by product
            </a>
          ) : null
        }
      >
        {products.length ? (
          <>
            <ProductsSold products={products} />
            <div className={styles.notes}>
              <p>
                Amounts are after discounts and include GST. {total.fees ? <>Delivery and cash on delivery fees, {rupees(total.fees)} in all, are not included. </> : null}Returned shows the
                items from these orders that customers have sent back for a refund or an exchange. Refunds are not deducted from the amounts.
              </p>
            </div>
          </>
        ) : (
          <p className={styles.empty}>Nothing was sold on these dates.</p>
        )}
      </AdminSection>

      {rows.length > 1 ? (
        <AdminSection
          title={by === 'day' ? 'By day' : 'By month'}
          actions={
            <a href={download('date')}>
              Download sales by {by}
            </a>
          }
        >
          <DataTable<DatedTally>
            caption={`Orders, sales and refunds by ${by}, ${periodLabel(period)}`}
            rows={[...rows].reverse()}
            rowKey={(row) => row.key}
            isMuted={(row) => row.orders === 0 && row.refunds === 0}
            columns={[
              {
                key: 'date',
                header: by === 'day' ? 'Date' : 'Month',
                phone: 'title',
                cell: (row) => (
                  <>
                    <Link href={figuresHref(row)} prefetch={false}>
                      {row.key === today ? 'Today' : dateLabel(row)}
                    </Link>
                    <span className={styles.under}>
                      {countLabel(row.orders, 'order')}, {countLabel(row.items, 'item')}
                      {row.refunds ? <>, {rupees(row.refunds)} refunded</> : null}
                    </span>
                  </>
                ),
              },
              { key: 'orders', header: 'Orders', align: 'end', phone: 'hide', cell: (row) => <Count n={row.orders} /> },
              { key: 'items', header: 'Items sold', align: 'end', phone: 'hide', cell: (row) => <Count n={row.items} /> },
              { key: 'sales', header: 'Sales, including GST', align: 'end', phone: 'title', cell: (row) => rupees(row.sales) },
              { key: 'net', header: 'Sales, excluding GST', align: 'end', phone: 'hide', cell: (row) => rupees(row.sales - row.tax) },
              { key: 'refunds', header: 'Refunds paid', align: 'end', phone: 'hide', cell: (row) => rupees(row.refunds) },
              { key: 'kept', header: 'Sales less refunds', align: 'end', phone: 'hide', cell: (row) => rupees(row.sales - row.refunds) },
            ]}
          />
        </AdminSection>
      ) : null}
    </>
  )
}
