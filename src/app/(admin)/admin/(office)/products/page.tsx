import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { Suspense } from 'react'
import { countLabel, formatStamp } from '@/lib/admin-format'
import { hrefWith, oneOf, pageParam, param, sortParam, type SearchParamsRecord } from '@/lib/admin-query'
import { SIDE_LABELS } from '@/lib/admin-products'
import { can } from '@/server/admin/permissions'
import { listOfficeProducts, PRODUCT_SORTS, PRODUCTS_PAGE_SIZE, productFormOptions, type ProductListRow } from '@/server/admin/products'
import { getStaff, requireStaff } from '@/server/admin/session'
import { DataTable } from '@/ui/admin/DataTable'
import { FilterSearch, FilterSelect, FiltersBar } from '@/ui/admin/FiltersBar'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Pagination } from '@/ui/admin/Pagination'
import { StatusChip, statusOptions } from '@/ui/admin/StatusChip'
import { Button } from '@/ui/Button'
import { Price } from '@/ui/Price'
import { Skeleton } from '@/ui/Skeleton'
import styles from './products.module.css'
import { notOnSaleLine } from '@/lib/admin-sides'
import { getShopScope } from '@/server/site/sides'

export const metadata: Metadata = { title: 'Products' }

const PATH = '/admin/products'
const SIDES = [
  { value: 'women', label: 'Women' },
  { value: 'men', label: 'Men' },
  { value: 'unisex', label: 'Women and men' },
] as const
const STOCK = [
  { value: 'sold_out', label: 'A size sold out' },
  { value: 'low', label: 'Low stock (3 or fewer in all)' },
] as const

/**
 * /admin/products (ADMIN.md, screen 5): the catalogue as a table, with its side and category,
 * status, price (and sale price), stock across its sizes, and search by name, style code or SKU.
 * Owners and managers add products from here.
 */
export default function ProductsPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <PageHeader
        title="Products"
        description="Everything in the catalogue, in the shop or not. Open a product to change its price, photographs, colours and sizes."
        actions={
          <Suspense fallback={null}>
            <AddProduct />
          </Suspense>
        }
      />
      <Suspense fallback={<Skeleton lines={10} />}>
        <ProductsList searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function AddProduct() {
  const staff = await getStaff()
  if (!staff || !can(staff.role, 'products.create')) return null
  return <Button href="/admin/products/new">Add a product</Button>
}

async function ProductsList({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const params = await searchParams
  await requireStaff('products.view', hrefWith(PATH, params, {}))
  const q = param(params, 'q')
  const side = oneOf(params, 'side', ['women', 'men', 'unisex'] as const)
  const status = oneOf(params, 'status', ['draft', 'active', 'archived'] as const)
  const stock = oneOf(params, 'stock', ['sold_out', 'low'] as const)
  const categoryParam = Number(param(params, 'category'))
  const sort = sortParam(params, PRODUCT_SORTS, { key: 'name', dir: 'asc' })
  const page = pageParam(params)
  const options = await productFormOptions()
  const categoryId = options.categories.some((c) => c.id === categoryParam) ? categoryParam : undefined
  const [{ rows, total }, scope] = await Promise.all([listOfficeProducts({ q, side, status, stock, categoryId, sort, page }), getShopScope()])
  const active = [q, side, status, stock, categoryId].filter(Boolean).length
  const now = new Date()

  return (
    <>
      <FiltersBar action={PATH} label="Filter products" keep={{ sort: param(params, 'sort'), dir: param(params, 'dir') }} active={active}>
        <FilterSearch name="q" label="Search" hint="Name, style code or SKU" defaultValue={q} />
        <FilterSelect name="side" label="Side" options={SIDES} defaultValue={side} allLabel="Any side" />
        <FilterSelect
          name="category"
          label="Category"
          options={options.categories.map((c) => ({ value: String(c.id), label: `${c.name} (${SIDE_LABELS[c.side].toLowerCase()}${c.hidden ? ', hidden from the shop' : ''})` }))}
          defaultValue={categoryId ? String(categoryId) : undefined}
        />
        <FilterSelect name="status" label="Status" options={statusOptions('product')} defaultValue={status} />
        <FilterSelect name="stock" label="Stock" options={STOCK} defaultValue={stock} allLabel="Any" />
      </FiltersBar>
      <DataTable<ProductListRow>
        caption="Products"
        rows={rows}
        rowKey={(p) => p.id}
        sort={{ state: sort, path: PATH, params }}
        isMuted={(p) => p.status === 'archived'}
        columns={[
          {
            key: 'name',
            header: 'Product',
            sort: 'name',
            phone: 'title',
            cell: (p) => (
              <span className={styles.productCell}>
                <span className={styles.thumb}>
                  {p.image ? <Image src={p.image.src} alt="" width={40} height={60} sizes="40px" className={styles.thumbImage} /> : null}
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
                {scope.closed && p.side === scope.closed ? <span className={styles.offLine}>{notOnSaleLine(scope.closed)}</span> : null}
              </>
            ),
          },
          { key: 'category', header: 'Category', cell: (p) => `${SIDE_LABELS[p.side]}, ${p.category.toLowerCase()}` },
          { key: 'price', header: 'Price', sort: 'price', firstDir: 'desc', align: 'end', cell: (p) => <Price amount={p.price} was={p.compareAtPrice} size="sm" /> },
          {
            key: 'stock',
            header: 'Stock',
            sort: 'stock',
            align: 'end',
            cell: (p) => (
              <span className={styles.stock}>
                <Link href={hrefWith('/admin/stock', {}, { product: p.slug })} prefetch={false}>
                  <span className="num">{p.stockTotal.toLocaleString('en-IN')}</span> in stock<span className="visually-hidden"> of {p.name}</span>
                </Link>
                {p.soldOutSizes ? (
                  <span className={styles.soldOut}>
                    {p.soldOutSizes === p.sizes ? 'Every size sold out' : `${countLabel(p.soldOutSizes, 'size')} sold out`}
                  </span>
                ) : null}
              </span>
            ),
          },
          { key: 'updated', header: 'Last changed', sort: 'updated', firstDir: 'desc', phone: 'hide', cell: (p) => formatStamp(p.updatedAt, now) },
        ]}
        empty={
          <>
            No products match these filters. <Link href={PATH}>Clear filters</Link>
          </>
        }
      />
      <Pagination page={page} pageSize={PRODUCTS_PAGE_SIZE} total={total} path={PATH} params={params} noun={['product', 'products']} />
    </>
  )
}
