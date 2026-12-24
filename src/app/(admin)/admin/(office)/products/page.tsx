import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { Suspense } from 'react'
import { countLabel, formatStamp } from '@/lib/admin-format'
import { hrefWith, oneOf, pageParam, param, sortParam, type SearchParamsRecord } from '@/lib/admin-query'
import { can } from '@/server/admin/permissions'
import { listOfficeProducts, PRODUCT_SORTS, PRODUCTS_PAGE_SIZE, productFormOptions, type ProductListRow } from '@/server/admin/products'
import { getStaff, requireStaff } from '@/server/admin/session'
import { Count } from '@/ui/Count'
import { DataTable } from '@/ui/admin/DataTable'
import { FilterSearch, FilterSelect, FiltersBar } from '@/ui/admin/FiltersBar'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Pagination } from '@/ui/admin/Pagination'
import { StatusChip, statusOptions } from '@/ui/admin/StatusChip'
import { Button } from '@/ui/Button'
import { Price } from '@/ui/Price'
import { inSentence } from '@/ui/ShopTheLook/words'
import { Skeleton } from '@/ui/Skeleton'
import { BulkActions, PickBox, type BulkChoice } from './BulkActions'
import { DownloadProducts } from './DownloadProducts'
import styles from './products.module.css'
import { notOnSaleLine } from '@/lib/admin-sides'
import { listPickedCollections } from '@/server/admin/site/picked-collections'
import { officeLowStock } from '@/server/admin/stock'
import { getShopScope } from '@/server/site/sides'

export const metadata: Metadata = { title: 'Products' }

const PATH = '/admin/products'
const stockChoices = (low: number) =>
  [
    { value: 'sold_out', label: 'Has sizes out of stock' },
    { value: 'low', label: `Low stock (${low} or fewer in total)` },
  ] as const

const NEW_IN_CHOICES = [
  { value: 'in', label: 'Shown in New in' },
  { value: 'out', label: 'Not shown in New in' },
] as const

/**
 * /admin/products (ADMIN.md, screen 5): the catalogue as a table, with its side and category,
 * status, price (and sale price), stock across its sizes, and search by name, style code or SKU.
 * Owners and managers add products from here, and change several at once by ticking them (./BulkActions.tsx).
 */
export default function ProductsPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <PageHeader
        title="Products"
        description="Manage your products, prices, photographs, colours and sizes."
        actions={
          <Suspense fallback={null}>
            <ProductActions />
          </Suspense>
        }
      />
      <Suspense fallback={<Skeleton lines={10} />}>
        <ProductsList searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function ProductActions() {
  const staff = await getStaff()
  if (!staff) return null
  return (
    <>
      {can(staff.role, 'products.price') ? (
        <Button href="/admin/products/spreadsheet" variant="text">
          Upload prices and stock
        </Button>
      ) : null}
      {can(staff.role, 'products.create') ? <Button href="/admin/products/new">Add product</Button> : null}
    </>
  )
}

async function ProductsList({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const params = await searchParams
  const staff = await requireStaff('products.view', hrefWith(PATH, params, {}))
  const q = param(params, 'q')
  const status = oneOf(params, 'status', ['draft', 'active', 'archived'] as const)
  const stock = oneOf(params, 'stock', ['sold_out', 'low'] as const)
  const newIn = oneOf(params, 'new-in', ['in', 'out'] as const)
  const categoryParam = Number(param(params, 'category'))
  const sort = sortParam(params, PRODUCT_SORTS, { key: 'name', dir: 'asc' })
  const page = pageParam(params)
  const options = await productFormOptions()
  const categoryId = options.categories.some((c) => c.id === categoryParam) ? categoryParam : undefined
  const [{ rows, total }, scope, low, picked] = await Promise.all([listOfficeProducts({ q, status, stock, newIn, categoryId, sort, page }), getShopScope(), officeLowStock(), can(staff.role, 'content.edit') ? listPickedCollections() : []])
  const active = [q, status, stock, newIn, categoryId].filter(Boolean).length
  const now = new Date()
  const choices: BulkChoice[] = [
    ...(can(staff.role, 'products.price') ? (['price', 'sale'] as const) : []),
    ...(can(staff.role, 'products.edit') ? (['new-in', 'not-new-in'] as const) : []),
    ...(picked.length ? (['collection'] as const) : []),
    ...(can(staff.role, 'products.edit') ? (['category', 'badge', 'returns'] as const) : []),
    ...(can(staff.role, 'products.publish') ? (['publish', 'draft', 'archive'] as const) : []),
  ]
  const hiddenToo = ({ name, hidden }: { name: string; hidden: boolean }) => (hidden ? `${name} (hidden)` : name)
  const categoryChoices = options.categories.map((c) => ({ value: String(c.id), label: hiddenToo(c) }))

  return (
    <>
      <FiltersBar action={PATH} label="Filter products" keep={{ sort: param(params, 'sort'), dir: param(params, 'dir') }} active={active}>
        <FilterSearch name="q" label="Search" hint="Name, style code or SKU" defaultValue={q} />
        <FilterSelect
          name="category"
          label="Category"
          options={categoryChoices}
          defaultValue={categoryId ? String(categoryId) : undefined}
        />
        <FilterSelect name="status" label="Status" options={statusOptions('product')} defaultValue={status} />
        <FilterSelect name="stock" label="Stock" options={stockChoices(low)} defaultValue={stock} allLabel="Any" />
        <FilterSelect name="new-in" label="New in" options={NEW_IN_CHOICES} defaultValue={newIn} />
      </FiltersBar>
      <BulkActions
        products={rows.map(({ slug, name, isNew, label }) => ({ slug, name, isNew, badge: label }))}
        choices={choices}
        categories={categoryChoices}
        collections={picked.map((c) => ({ value: c.slug, label: hiddenToo(c) }))}
        badges={options.labels}
      >
      <DataTable<ProductListRow>
        caption="Products"
        rows={rows}
        rowKey={(p) => p.id}
        rowHeader="name"
        sort={{ state: sort, path: PATH, params }}
        isMuted={(p) => p.status === 'archived'}
        columns={[
          ...(choices.length ? [{ key: 'pick', header: 'Choose', width: '4.5rem', phone: 'start' as const, cell: (p: ProductListRow) => <PickBox slug={p.slug} name={p.name} /> }] : []),
          {
            key: 'name',
            header: 'Product',
            sort: 'name',
            phone: 'title',
            cell: (p) => (
              <span className={styles.productCell}>
                <span className={styles.thumb}>
                  {p.image ? <Image src={p.image.src} alt="" width={40} height={50} sizes="40px" className={styles.thumbImage} /> : null}
                </span>
                <span className={styles.names}>
                  <Link href={`/admin/products/${p.slug}`} className={styles.name}>
                    {p.name}
                  </Link>
                  <span className={styles.fabric}>{p.fabricLine}</span>
                </span>
              </span>
            ),
          },
          {
            key: 'status',
            header: 'Status',
            phone: 'title',
            cell: (p) => (
              <>
                <StatusChip kind="product" status={p.status} />
                {/* While a side is off its products keep their status, and are not on sale (spec/SIDES.md §20.7). */}
                {scope.closed && p.side === scope.closed ? (
                  <span className={styles.offLine}>{notOnSaleLine(scope.closed)}</span>
                ) : p.status === 'active' && p.categoryHidden ? (
                  <span className={styles.offLine}>Not in the shop: its category is hidden</span>
                ) : null}
              </>
            ),
          },
          { key: 'category', header: 'Category', cell: (p) => p.category },
          { key: 'price', header: 'Price', sort: 'price', firstDir: 'desc', align: 'end', cell: (p) => (p.price ? <Price amount={p.price} was={p.priorPrice} size="sm" /> : <span className={styles.fabric}>Not set</span>) },
          {
            key: 'stock',
            header: 'Stock',
            sort: 'stock',
            align: 'end',
            cell: (p) => (
              <span className={styles.stock}>
                <Link href={hrefWith('/admin/stock', {}, { product: p.slug })} prefetch={false}>
                  <Count n={p.stockTotal} /> in stock<span className="visually-hidden"> of {inSentence(p.name)}</span>
                </Link>
                {p.soldOutSizes ? (
                  <span className={styles.soldOut}>
                    {p.soldOutSizes === p.sizes ? 'Out of stock' : `${countLabel(p.soldOutSizes, 'size')} out of stock`}
                  </span>
                ) : null}
              </span>
            ),
          },
          { key: 'updated', header: 'Last updated', sort: 'updated', firstDir: 'desc', phone: 'hide', cell: (p) => formatStamp(p.updatedAt, now) },
        ]}
        empty={
          active ? (
            <>
              No products match these filters. <Link href={PATH}>Clear filters</Link>
            </>
          ) : (
            <>
              No products yet.{can(staff.role, 'products.create') ? <> <Link href="/admin/products/new">Add your first product</Link></> : null}
            </>
          )
        }
      />
      </BulkActions>
      {total ? <DownloadProducts label={active ? 'Download these products as a spreadsheet' : 'Download all products as a spreadsheet'} filters={{ q, category: categoryId, status, stock, 'new-in': newIn }} /> : null}
      <Pagination page={page} pageSize={PRODUCTS_PAGE_SIZE} total={total} path={PATH} params={params} noun={['product', 'products']} />
    </>
  )
}
