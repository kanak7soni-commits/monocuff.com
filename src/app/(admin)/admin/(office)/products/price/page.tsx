import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { SLUG_PATTERN } from '@/lib/admin-products'
import { hrefWith, param, type SearchParamsRecord } from '@/lib/admin-query'
import { clothingRatesOn } from '@/lib/gst'
import { saleCandidates } from '@/server/admin/sales'
import { requireStaff } from '@/server/admin/session'
import { getSettings } from '@/server/site'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Skeleton } from '@/ui/Skeleton'
import { FreshVisit } from '@/ui/useWhenHidden'
import { PriceChangeForm } from './PriceChangeForm'

export const metadata: Metadata = { title: 'Change price' }

const PATH = '/admin/products/price'

/**
 * /admin/products/price?products=the-oxford-shirt,the-linen-shirt (owners and managers): the prices of
 * the products ticked in the list raised or lowered together, by a percentage or an amount, with each
 * product's price now, its new one and what follows from it, worked out as it is typed.
 */
export default function ChangePricePage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'Products', href: '/admin/products' }, { label: 'Change price' }]} title="Change price" description="Raise or lower the prices of the products listed below. Check each new price before you save." />
      <Suspense fallback={<Skeleton lines={10} />}>
        <ChangePrice searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function ChangePrice({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const params = await searchParams
  await requireStaff('products.price', hrefWith(PATH, params, {}))
  const slugs = [...new Set((param(params, 'products') ?? '').split(',').filter((slug) => SLUG_PATTERN.test(slug)))].slice(0, 200)
  const [products, settings] = await Promise.all([saleCandidates(slugs), getSettings()])
  if (!products.length) {
    return (
      <p>
        Choose the products in <Link href="/admin/products">Products</Link>, then Change price.
      </p>
    )
  }
  const now = new Date()
  return (
    <FreshVisit>
      <PriceChangeForm key={slugs.join()} products={products} clothing={clothingRatesOn(settings.contact.clothingGst, now)} now={now} />
    </FreshVisit>
  )
}
