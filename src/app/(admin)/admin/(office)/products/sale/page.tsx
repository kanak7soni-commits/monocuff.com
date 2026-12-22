import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { SLUG_PATTERN } from '@/lib/admin-products'
import { hrefWith, param, type SearchParamsRecord } from '@/lib/admin-query'
import { saleCandidates } from '@/server/admin/sales'
import { requireStaff } from '@/server/admin/session'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Skeleton } from '@/ui/Skeleton'
import { FreshVisit } from '@/ui/useWhenHidden'
import { SaleForm } from './SaleForm'

export const metadata: Metadata = { title: 'Set a sale' }

const PATH = '/admin/products/sale'

/**
 * /admin/products/sale?products=the-oxford-shirt,the-linen-shirt (owners and managers): one sale for
 * the products ticked in the list, a percentage or a price, now or from a date, with each product's
 * price today, its sale price and what customers will see, worked out as it is typed.
 */
export default function SetSalePage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'Products', href: '/admin/products' }, { label: 'Set a sale' }]} title="Set a sale" description="One sale for the products listed below. Check each sale price before you save." />
      <Suspense fallback={<Skeleton lines={10} />}>
        <SetSale searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function SetSale({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const params = await searchParams
  await requireStaff('products.price', hrefWith(PATH, params, {}))
  const slugs = [...new Set((param(params, 'products') ?? '').split(',').filter((slug) => SLUG_PATTERN.test(slug)))].slice(0, 200)
  const products = await saleCandidates(slugs)
  if (!products.length) {
    return (
      <p>
        Choose the products in <Link href="/admin/products">Products</Link>, then Set a sale.
      </p>
    )
  }
  return (
    <FreshVisit>
      <SaleForm key={slugs.join()} products={products} now={new Date()} />
    </FreshVisit>
  )
}
