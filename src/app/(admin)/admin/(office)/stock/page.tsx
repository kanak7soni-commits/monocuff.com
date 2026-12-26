import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { countLabel } from '@/lib/admin-format'
import { hrefWith, oneOf, pageParam, param, sortParam, type SearchParamsRecord } from '@/lib/admin-query'
import { toPackLine, variantTitle } from '@/lib/admin-products'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { listStock, officeLowStock, STOCK_PAGE_SIZE, STOCK_SORTS, STOCK_STATES, stockCounts, type StockRow, type StockState } from '@/server/admin/stock'
import { Count } from '@/ui/Count'
import { DataTable } from '@/ui/admin/DataTable'
import { FilterSearch, FilterSelect, FiltersBar } from '@/ui/admin/FiltersBar'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Pagination } from '@/ui/admin/Pagination'
import { Chip, StatusChip, stockStatus } from '@/ui/admin/StatusChip'
import { StockAdjust } from '@/ui/admin/StockAdjust'
import { Button } from '@/ui/Button'
import { inSentence } from '@/ui/ShopTheLook/words'
import { Skeleton } from '@/ui/Skeleton'
import { Typeset } from '@/ui/Typeset'
import styles from './stock.module.css'
import { waitingForLine } from '@/lib/admin-sides'
import { getShopScope } from '@/server/site/sides'
import { getShopStatus } from '@/server/shop-status'

export const metadata: Metadata = { title: 'Stock' }

const PATH = '/admin/stock'
const VIEWS: { state: StockState | null; label: string }[] = [
  { state: null, label: 'All sizes' },
  { state: 'low', label: 'Low stock' },
  { state: 'sold_out', label: 'Out of stock' },
  { state: 'waiting', label: 'With Notify me requests' },
]

/**
 * /admin/stock (ADMIN.md, screen 6): every size of the products in the shop with its stock and
 * the Notify me requests waiting for it; views for low stock (Settings, Policies), out of stock and sizes
 * customers are waiting for; an adjustment in place on each row; each size's history one link away.
 */
export default function StockPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <PageHeader
        title="Stock"
        description="Stock for every size. Adjust the quantity when a delivery arrives, after a stock count or when an item is damaged."
        actions={
          <Button href="/admin/stock/movements" variant="secondary">
            Stock changes
          </Button>
        }
      />
      <Suspense fallback={<Skeleton lines={10} />}>
        <StockList searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function StockList({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const params = await searchParams
  const staff = await requireStaff('stock.view', hrefWith(PATH, params, {}))
  const state = oneOf(params, 'state', STOCK_STATES)
  const q = param(params, 'q')
  const product = param(params, 'product')
  const all = param(params, 'all') === '1'
  const sort = sortParam(params, STOCK_SORTS, { key: 'product', dir: 'asc' })
  const page = pageParam(params)
  const [{ rows, total }, counts, scope, low, shop] = await Promise.all([listStock({ q, state, product, all, sort, page }), stockCounts(), getShopScope(), officeLowStock(), getShopStatus()])
  const mayAdjust = can(staff.role, 'stock.adjust')
  const active = [q, all ? 'all' : null].filter(Boolean).length
  const count = (view: StockState | null) => (view ? ` (${counts[view].toLocaleString('en-IN')})` : '')

  return (
    <>
      <nav aria-label="Stock views" className={styles.views}>
        <ul>
          {VIEWS.map((view) => {
            const current = (state ?? null) === view.state
            return (
              <li key={view.label}>
                <Link href={hrefWith(PATH, params, { state: view.state })} aria-current={current ? 'page' : undefined} className={styles.view} prefetch={false}>
                  {view.label}
                  {count(view.state)}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>

      <FiltersBar action={PATH} label="Filter stock" keep={{ state, sort: param(params, 'sort'), dir: param(params, 'dir'), product }} active={active}>
        <FilterSearch name="q" label="Search" hint="Product, colour or SKU" defaultValue={q} />
        <FilterSelect name="all" label="Products" options={[{ value: '1', label: 'Including drafts and archived' }]} defaultValue={all ? '1' : undefined} allLabel="Published" />
      </FiltersBar>

      {product ? (
        <p className={styles.scope}>
          Showing sizes of one product. <Link href={hrefWith(PATH, params, { product: null })}>Show all products</Link>
        </p>
      ) : null}

      <DataTable
        className={styles.adjustable}
        caption={captionFor(state)}
        rows={rows}
        rowKey={(r) => r.variantId}
        sort={{ state: sort, path: PATH, params }}
        isMuted={(r) => r.productStatus !== 'active' || !r.offered}
        columns={[
          {
            key: 'product',
            header: 'Product',
            sort: 'product',
            phone: 'title',
            cell: (r) => (
              <span className={styles.product}>
                <Link href={`/admin/products/${r.productSlug}`}>{r.productName}</Link>
                {r.colours > 1 ? <span className={styles.muted}>{r.colourName}</span> : null}
                {r.productStatus !== 'active' ? <StatusChip kind="product" status={r.productStatus} /> : r.offered ? null : <Chip tone="neutral">Hidden</Chip>}
              </span>
            ),
          },
          { key: 'size', header: 'Size', phone: 'title', cell: (r) => <span className={styles.oneWord}>{r.size}</span> },
          { key: 'sku', header: 'SKU', phone: 'hide', cell: (r) => <span className={styles.oneWord}>{r.sku}</span> },
          {
            key: 'stock',
            header: 'Stock',
            sort: 'stock',
            align: 'end',
            cell: (r) => (
              <>
                <span className={styles.stock}>
                  <Count n={r.stock} />
                  {stockStatus(r.stock, low) === 'in_stock' ? null : <StatusChip kind="stock" status={stockStatus(r.stock, low)} />}
                </span>
                {r.toPack.quantity ? <span className={styles.toPack}><Typeset text={toPackLine(r.toPack)!} /></span> : null}
              </>
            ),
          },
          {
            key: 'waiting',
            header: 'Notify me requests',
            sort: 'waiting',
            firstDir: 'desc',
            align: 'end',
            cell: (r) =>
              r.waiting ? (
                <>
                  <strong className={styles.waiting}>{countLabel(r.waiting, 'request')}</strong>
                  {/* A size of a side that is off waits for the side (spec/SIDES.md §20.7). */}
                  {scope.closed && r.productSide === scope.closed ? <span className={styles.muted}> {waitingForLine(scope.closed)}</span> : null}
                </>
              ) : (
                <span className={styles.muted}>None</span>
              ),
          },
          {
            key: 'history',
            header: 'History',
            cell: (r) => (
              <Link href={`/admin/stock/${r.variantId}`} prefetch={false} className={styles.oneWord}>
                History<span className="visually-hidden"> of {inSentence(variantTitle(r.productName, r.size, r.colours > 1 ? r.colourName : null))}</span>
              </Link>
            ),
          },
          ...(mayAdjust
            ? [
                {
                  key: 'adjust',
                  header: 'Adjust',
                  width: '11rem',
                  cell: (r: StockRow) => (
                    <span className={styles.adjustCell}>
                    <StockAdjust
                      variantId={r.variantId}
                      stock={r.stock}
                      toPack={r.toPack}
                      waiting={r.waiting - r.waitingForSms}
                      inShop={r.productStatus === 'active' && r.offered}
                      shopOpen={shop.mode === 'open'}
                      title={variantTitle(r.productName, r.size, r.colours > 1 ? r.colourName : null)}
                    />
                      <Link href={`/admin/products/${r.productSlug}/stock`} prefetch={false} className={styles.oneWord}>
                        All sizes<span className="visually-hidden"> of {inSentence(r.productName)}</span>
                      </Link>
                    </span>
                  ),
                },
              ]
            : []),
        ]}
        empty={
          <>
            {state === 'waiting'
              ? 'No Notify me requests.'
              : state === 'sold_out'
                ? 'No sizes are out of stock.'
                : state === 'low'
                  ? 'No sizes are low in stock.'
                  : active || product
                    ? 'No sizes match these filters.'
                    : 'No sizes yet. The sizes of each product in the shop are listed here.'}{' '}
            {active || product ? <Link href={hrefWith(PATH, {}, { state })}>Clear filters</Link> : null}
          </>
        }
      />
      <Pagination page={page} pageSize={STOCK_PAGE_SIZE} total={total} path={PATH} params={params} noun={['size', 'sizes']} />
    </>
  )
}

function captionFor(state: StockState | undefined): string {
  if (state === 'low') return 'Sizes with low stock'
  if (state === 'sold_out') return 'Sizes out of stock'
  if (state === 'waiting') return 'Sizes with Notify me requests'
  return 'Stock by size'
}
