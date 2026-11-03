import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { countLabel } from '@/lib/admin-format'
import { hrefWith, oneOf, pageParam, param, sortParam, type SearchParamsRecord } from '@/lib/admin-query'
import { variantTitle } from '@/lib/admin-products'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { listStock, STOCK_PAGE_SIZE, STOCK_SORTS, STOCK_STATES, stockCounts, type StockRow, type StockState } from '@/server/admin/stock'
import { DataTable } from '@/ui/admin/DataTable'
import { FilterSearch, FilterSelect, FiltersBar } from '@/ui/admin/FiltersBar'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Pagination } from '@/ui/admin/Pagination'
import { StatusChip, stockStatus } from '@/ui/admin/StatusChip'
import { StockAdjust } from '@/ui/admin/StockAdjust'
import { Skeleton } from '@/ui/Skeleton'
import styles from './stock.module.css'
import { waitingForLine } from '@/lib/admin-sides'
import { getShopScope } from '@/server/site/sides'

export const metadata: Metadata = { title: 'Stock' }

const PATH = '/admin/stock'
const SIDES = [
  { value: 'women', label: 'Women' },
  { value: 'men', label: 'Men' },
  { value: 'unisex', label: 'Women and men' },
] as const
const VIEWS: { state: StockState | null; label: string }[] = [
  { state: null, label: 'All sizes' },
  { state: 'low', label: 'Low stock' },
  { state: 'sold_out', label: 'Sold out' },
  { state: 'waiting', label: 'With Notify me requests' },
]

/**
 * /admin/stock (ADMIN.md, screen 6): every size of the products in the shop with its stock and
 * the Notify me requests waiting for it; views for low stock (3 or fewer), sold out and sizes
 * customers are waiting for; an adjustment in place on each row; each size's history one link away.
 */
export default function StockPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <PageHeader title="Stock" description="Every size in the shop. Adjust a size when a delivery arrives, after a count, or when a piece is damaged." />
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
  const side = oneOf(params, 'side', ['women', 'men', 'unisex'] as const)
  const product = param(params, 'product')
  const all = param(params, 'all') === '1'
  const sort = sortParam(params, STOCK_SORTS, { key: 'product', dir: 'asc' })
  const page = pageParam(params)
  const [{ rows, total }, counts, scope] = await Promise.all([listStock({ q, state, side, product, all, sort, page }), stockCounts(), getShopScope()])
  const mayAdjust = can(staff.role, 'stock.adjust')
  const active = [q, side, all ? 'all' : null].filter(Boolean).length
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
        <FilterSelect name="side" label="Side" options={SIDES} defaultValue={side} allLabel="Any side" />
        <FilterSelect name="all" label="Products" options={[{ value: '1', label: 'Also drafts and archived' }]} defaultValue={all ? '1' : undefined} allLabel="In the shop" />
      </FiltersBar>

      {product ? (
        <p className={styles.scope}>
          Showing one product’s sizes. <Link href={hrefWith(PATH, params, { product: null })}>Show every product</Link>
        </p>
      ) : null}

      <DataTable
        className={styles.adjustable}
        caption={captionFor(state)}
        rows={rows}
        rowKey={(r) => r.variantId}
        sort={{ state: sort, path: PATH, params }}
        isMuted={(r) => r.productStatus !== 'active'}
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
                {r.productStatus !== 'active' ? <StatusChip kind="product" status={r.productStatus} /> : null}
              </span>
            ),
          },
          { key: 'size', header: 'Size', phone: 'title', cell: (r) => r.size },
          { key: 'sku', header: 'SKU', phone: 'hide', cell: (r) => r.sku },
          {
            key: 'stock',
            header: 'Stock',
            sort: 'stock',
            align: 'end',
            cell: (r) => (
              <span className={styles.stock}>
                <span className="num">{r.stock.toLocaleString('en-IN')}</span>
                {stockStatus(r.stock) === 'in_stock' ? null : <StatusChip kind="stock" status={stockStatus(r.stock)} />}
              </span>
            ),
          },
          {
            key: 'waiting',
            header: 'Notify me',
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
                History<span className="visually-hidden"> of {variantTitle(r.productName, r.size, r.colours > 1 ? r.colourName : null)}</span>
              </Link>
            ),
          },
          ...(mayAdjust
            ? [
                {
                  key: 'adjust',
                  header: 'Adjust',
                  width: '13rem',
                  cell: (r: StockRow) => (
                    <StockAdjust
                      variantId={r.variantId}
                      stock={r.stock}
                      waiting={r.waiting}
                      inShop={r.productStatus === 'active'}
                      title={variantTitle(r.productName, r.size, r.colours > 1 ? r.colourName : null)}
                    />
                  ),
                },
              ]
            : []),
        ]}
        empty={
          <>
            {state === 'waiting' ? 'No customers are waiting for a size.' : state === 'sold_out' ? 'No size is sold out.' : state === 'low' ? 'No size is low.' : 'No sizes match these filters.'}{' '}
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
  if (state === 'sold_out') return 'Sizes sold out'
  if (state === 'waiting') return 'Sizes with Notify me requests'
  return 'Stock by size'
}
