import type { Metadata } from 'next'
import { Suspense } from 'react'
import { productFormOptions } from '@/server/admin/products'
import { requireStaff } from '@/server/admin/session'
import { AdminSection } from '@/ui/admin/AdminSection'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Button } from '@/ui/Button'
import { Skeleton } from '@/ui/Skeleton'
import { FreshVisit } from '@/ui/useWhenHidden'
import { NewProductForm } from '../NewProductForm'

export const metadata: Metadata = { title: 'Add product' }

type Search = Promise<{ category?: string | string[] }>

/**
 * /admin/products/new (owners and managers): a new product's name and category, and its price, first
 * colour and sizes when they are known. It is saved as a draft; its own page lists what is still to
 * come before it can be published. `?category=<id>` opens it with a category chosen. A shop without
 * a category is asked for one first.
 */
export default function NewProductPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Products', href: '/admin/products' }, { label: 'Add product' }]}
        title="Add product"
        description="Enter a name and a category to save a draft. The product’s page then lists what to add before you publish it."
      />
      <Suspense fallback={<Skeleton lines={10} />}>
        <NewProduct searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function NewProduct({ searchParams }: { searchParams: Search }) {
  await requireStaff('products.create', '/admin/products/new')
  const [{ categories, chartSizes, sizeSystems, swatches }, { category }] = await Promise.all([productFormOptions(), searchParams])
  if (!categories.length)
    return (
      <AdminSection title="Add a category first" description="Every product belongs to a category, for example Oxford shirts. Add one, then return here to add the product.">
        <Button href="/admin/categories/new">Add category</Button>
      </AdminSection>
    )
  return (
    <FreshVisit>
      <NewProductForm categories={categories} chartSizes={chartSizes} sizeSystems={sizeSystems} swatches={swatches} categoryId={categories.find((c) => String(c.id) === category)?.id} />
    </FreshVisit>
  )
}
