import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { countLabel, formatDay } from '@/lib/admin-format'
import { rowIdIn } from '@/lib/ids'
import { variantTitle } from '@/lib/admin-products'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { titleOf } from '@/server/admin/titles'
import { getStockVariant, officeLowStock, type StockMovementEntry } from '@/server/admin/stock'
import { getShopStatus } from '@/server/shop-status'
import { Count } from '@/ui/Count'
import { AdminSection } from '@/ui/admin/AdminSection'
import { DataTable } from '@/ui/admin/DataTable'
import { KeyValue } from '@/ui/admin/KeyValue'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Chip, StatusChip, stockStatus } from '@/ui/admin/StatusChip'
import { StockAdjust } from '@/ui/admin/StockAdjust'
import { inSentence } from '@/ui/ShopTheLook/words'
import { Skeleton } from '@/ui/Skeleton'
import { movementColumns } from '../movement-columns'
import styles from '../stock.module.css'

type Params = Promise<{ variantId: string }>

/** Named in the browser tab, so several open at once can be told apart. */
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  return titleOf('size', (await params).variantId, 'Stock history', (name) => `Stock of ${inSentence(name)}`)
}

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
  const variantId = rowIdIn(raw)
  const variant = variantId ? await getStockVariant(variantId) : null
  if (!variant) notFound()
  const title = variantTitle(variant.productName, variant.size, variant.colours > 1 ? variant.colourName : null)
  const now = new Date()
  const shopOpen = (await getShopStatus()).mode === 'open'

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Stock', href: '/admin/stock' }, { label: title }]}
        title={title}
        status={
          <>
            <StatusChip kind="stock" status={stockStatus(variant.stock, await officeLowStock())} />
            {variant.productStatus !== 'active' ? <StatusChip kind="product" status={variant.productStatus} /> : null}
            {variant.offered ? null : <Chip tone="neutral">Hidden</Chip>}
          </>
        }
        description={
          <>
            <Count n={variant.stock} /> in stock.{' '}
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
                value: variant.toPack.quantity ? <Count n={variant.toPack.quantity} /> : null,
                hint: variant.toPack.quantity ? (
                  <>
                    Still on the shelf, but not included in the stock figure. Orders:{' '}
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
                hint: variant.waitingSince
                  ? [
                      `First request: ${formatDay(variant.waitingSince, now)}.`,
                      variant.waiting > variant.waitingForSms ? `A message is queued for each customer when the size is back in stock${shopOpen ? '' : ' and the shop is open'}.` : null,
                      variant.waitingForSms ? `${countLabel(variant.waitingForSms, 'customer')} gave a mobile number and will be notified once an SMS provider is connected.` : null,
                    ]
                      .filter(Boolean)
                      .join(' ')
                  : undefined,
              },
            ]}
          />
          {can(staff.role, 'stock.adjust') ? (
            <AdminSection title="Adjust stock">
              <StockAdjust variant="open" variantId={variant.variantId} stock={variant.stock} toPack={variant.toPack} waiting={variant.waiting - variant.waitingForSms} inShop={variant.productStatus === 'active' && variant.offered} shopOpen={shopOpen} title={title} />
            </AdminSection>
          ) : null}
        </div>
        <AdminSection title="History" description="Every change to this size’s stock, newest first.">
          <DataTable<StockMovementEntry>
            caption={`Stock history of ${inSentence(title)}`}
            rows={variant.movements}
            rowKey={(m) => m.id}
            columns={movementColumns(now)}
            empty="No changes yet."
          />
          {variant.moreMovements ? <p className={styles.more}>{countLabel(variant.moreMovements, 'earlier change')} not shown.</p> : null}
        </AdminSection>
      </div>
    </>
  )
}
