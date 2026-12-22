import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { formatStamp } from '@/lib/admin-format'
import { STOCK_REASON_LABELS, variantTitle } from '@/lib/admin-products'
import { hrefWith, oneOf, pageParam, param, type SearchParamsRecord } from '@/lib/admin-query'
import { requireStaff } from '@/server/admin/session'
import { listMovements, STOCK_PAGE_SIZE, stockStaff } from '@/server/admin/stock'
import type { StockReason } from '@/server/db/schema'
import { DataTable } from '@/ui/admin/DataTable'
import { FilterSearch, FilterSelect, FiltersBar } from '@/ui/admin/FiltersBar'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Pagination } from '@/ui/admin/Pagination'
import { Skeleton } from '@/ui/Skeleton'
import { movementColumns } from '../movement-columns'
import styles from '../stock.module.css'

export const metadata: Metadata = { title: 'Stock changes' }

const PATH = '/admin/stock/movements'
const REASONS = Object.keys(STOCK_REASON_LABELS) as StockReason[]

/** /admin/stock/movements: every change to the stock of every size, newest first, with why and by whom. */
export default function StockMovementsPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Stock', href: '/admin/stock' }, { label: 'Stock changes' }]}
        title="Stock changes"
        description="Every sale, return, delivery, count and adjustment, newest first."
      />
      <Suspense fallback={<Skeleton lines={10} />}>
        <Movements searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function Movements({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const params = await searchParams
  await requireStaff('stock.view', hrefWith(PATH, params, {}))
  const people = await stockStaff()
  const q = param(params, 'q')
  const reason = oneOf(params, 'reason', REASONS)
  const by = oneOf(params, 'by', people.map((p) => p.id))
  const page = pageParam(params)
  const { rows, total } = await listMovements({ q, reason, staffId: by, page })
  const active = [q, reason, by].filter(Boolean).length
  return (
    <>
      <FiltersBar action={PATH} label="Filter stock changes" active={active}>
        <FilterSearch name="q" label="Search" hint="Product, colour or SKU" defaultValue={q} />
        <FilterSelect name="reason" label="Reason" options={REASONS.map((value) => ({ value, label: STOCK_REASON_LABELS[value]! }))} defaultValue={reason} />
        <FilterSelect name="by" label="Changed by" options={people.map((p) => ({ value: p.id, label: p.name }))} defaultValue={by} allLabel="Everyone" />
      </FiltersBar>
      <DataTable
        caption="Stock changes"
        rows={rows}
        rowKey={(m) => m.id}
        columns={[
          {
            key: 'product',
            header: 'Product',
            phone: 'title',
            cell: (m) => (
              <Link href={`/admin/stock/${m.variantId}`} prefetch={false}>
                {variantTitle(m.productName, m.size, m.colours > 1 ? m.colourName : null)}
              </Link>
            ),
          },
          // The product heads each change on a phone; the rest follows as lines.
          ...movementColumns(new Date()).map((column) => ({ ...column, phone: undefined })),
        ]}
        empty={
          <>
            {active ? 'No stock changes match these filters.' : 'No stock changes yet.'} {active ? <Link href={PATH}>Clear filters</Link> : null}
          </>
        }
      />
      <Pagination page={page} pageSize={STOCK_PAGE_SIZE} total={total} path={PATH} params={params} noun={['change', 'changes']} />
    </>
  )
}
