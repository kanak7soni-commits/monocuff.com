import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { countLabel, formatDay, formatStamp } from '@/lib/admin-format'
import { STOCK_REASON_LABELS, variantTitle } from '@/lib/admin-products'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { getStockVariant, type StockMovementEntry } from '@/server/admin/stock'
import { AdminSection } from '@/ui/admin/AdminSection'
import { DataTable } from '@/ui/admin/DataTable'
import { KeyValue } from '@/ui/admin/KeyValue'
import { PageHeader } from '@/ui/admin/PageHeader'
import { StatusChip, stockStatus } from '@/ui/admin/StatusChip'
import { StockAdjust } from '@/ui/admin/StockAdjust'
import { Skeleton } from '@/ui/Skeleton'
import styles from '../stock.module.css'

type Params = Promise<{ variantId: string }>

export const metadata: Metadata = { title: 'Stock history' }

/**
 * /admin/stock/<variant id>: one size of one product, its stock and the Notify me requests waiting
 * for it, an adjustment, and its history from the stock ledger (sales, cancelled and unpaid
 * orders, returns, deliveries, counts), newest first, with who made each change and why.
 */
export default function StockVariantPage({ params }: { params: Params }) {
  return (
    <Suspense
      fallback={
        <>
          <Skeleton width="40%" height={36} />
          <Skeleton lines={8} />
        </>
      }
    >
      <StockVariant params={params} />
    </Suspense>
  )
}

async function StockVariant({ params }: { params: Params }) {
  const { variantId: raw } = await params
  const staff = await requireStaff('stock.view', `/admin/stock/${encodeURIComponent(raw)}`)
  const variantId = /^\d{1,9}$/.test(raw) ? Number(raw) : null
  const variant = variantId ? await getStockVariant(variantId) : null
  if (!variant) notFound()
  const title = variantTitle(variant.productName, variant.size, variant.colours > 1 ? variant.colourName : null)
  const now = new Date()

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Stock', href: '/admin/stock' }, { label: title }]}
        title={title}
        status={
          <>
            <StatusChip kind="stock" status={stockStatus(variant.stock)} />
            {variant.productStatus !== 'active' ? <StatusChip kind="product" status={variant.productStatus} /> : null}
          </>
        }
        description={
          <>
            <span className="num">{variant.stock.toLocaleString('en-IN')}</span> in stock.{' '}
            <Link href={`/admin/products/${variant.productSlug}`}>View product</Link>
          </>
        }
      />
      <div className={styles.columns}>
        <div>
          <KeyValue
            className={styles.facts}
            items={[
              { label: 'SKU', value: variant.sku },
              { label: 'Colour', value: variant.colourName },
              { label: 'Size', value: variant.size },
              {
                label: 'Sold and not yet packed',
                value: variant.toPack.quantity ? <span className="num">{variant.toPack.quantity.toLocaleString('en-IN')}</span> : null,
                hint: variant.toPack.quantity ? (
                  <>
                    On the shelf, and no longer for sale. Orders:{' '}
                    {variant.toPack.orders.map((number, index) => (
                      <span key={number}>
                        {index ? ', ' : ''}
                        <Link href={`/admin/orders/${number}`} prefetch={false}>
                          {number}
                        </Link>
                      </span>
                    ))}
                    .
                  </>
                ) : undefined,
              },
              {
                label: 'Notify me requests',
                value: variant.waiting ? countLabel(variant.waiting, 'customer waiting', 'customers waiting') : null,
                hint: variant.waitingSince ? `First request: ${formatDay(variant.waitingSince, now)}. Customers are notified when the size is back in stock.` : undefined,
              },
            ]}
          />
          {can(staff.role, 'stock.adjust') ? (
            <AdminSection title="Adjust stock">
              <StockAdjust variant="open" variantId={variant.variantId} stock={variant.stock} toPack={variant.toPack} waiting={variant.waiting} inShop={variant.productStatus === 'active'} title={title} />
            </AdminSection>
          ) : null}
        </div>
        <AdminSection title="History" description="Every change to this size’s stock, newest first.">
          <DataTable<StockMovementEntry>
            caption={`Stock history of ${title}`}
            rows={variant.movements}
            rowKey={(m) => m.id}
            columns={[
              { key: 'when', header: 'When', phone: 'title', cell: (m) => formatStamp(m.createdAt, now) },
              {
                key: 'change',
                header: 'Change',
                align: 'end',
                phone: 'title',
                cell: (m) => (
                  <span className={styles.change}>
                    {m.delta > 0 ? '+' : '−'}
                    <span className="num">{Math.abs(m.delta).toLocaleString('en-IN')}</span>
                  </span>
                ),
              },
              { key: 'after', header: 'Stock after', align: 'end', cell: (m) => <span className="num">{m.stockAfter.toLocaleString('en-IN')}</span> },
              {
                key: 'why',
                header: 'Reason',
                cell: (m) => (
                  <>
                    {STOCK_REASON_LABELS[m.reason] ?? m.reason}
                    {m.orderNumber ? (
                      <>
                        {', '}
                        <Link href={`/admin/orders/${m.orderNumber}`}>order {m.orderNumber}</Link>
                      </>
                    ) : null}
                    {m.returnNumber ? (
                      <>
                        {', '}
                        <Link href={`/admin/returns/${m.returnNumber}`}>return {m.returnNumber}</Link>
                      </>
                    ) : null}
                  </>
                ),
              },
              { key: 'by', header: 'By', cell: (m) => m.staff ?? (m.orderNumber ? 'Online order' : <span className={styles.muted}>Not recorded</span>) },
              { key: 'note', header: 'Note', cell: (m) => m.note ?? <span className={styles.muted}>None</span> },
            ]}
            empty="No changes yet."
          />
          {variant.moreMovements ? <p className={styles.more}>{countLabel(variant.moreMovements, 'earlier change')} not shown.</p> : null}
        </AdminSection>
      </div>
    </>
  )
}
