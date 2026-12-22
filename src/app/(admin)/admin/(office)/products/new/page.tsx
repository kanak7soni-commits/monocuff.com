import type { Metadata } from 'next'
import { Suspense } from 'react'
import { productFormOptions } from '@/server/admin/products'
import { requireStaff } from '@/server/admin/session'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Skeleton } from '@/ui/Skeleton'
import { FreshVisit } from '@/ui/useWhenHidden'
import { blankValues } from '../form-values'
import { ProductDetailsForm } from '../ProductDetailsForm'

export const metadata: Metadata = { title: 'Add product' }

/**
 * /admin/products/new (owners and managers): a new product's words, price, first colour and
 * sizes. It is saved as a draft; photographs, stock and publishing follow on its own page.
 */
export default function NewProductPage() {
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Products', href: '/admin/products' }, { label: 'Add product' }]}
        title="Add product"
        description="The product is saved as a draft. Add photographs and stock before you publish it."
      />
      <Suspense fallback={<Skeleton lines={14} />}>
        <NewProductForm />
      </Suspense>
    </>
  )
}

async function NewProductForm() {
  await requireStaff('products.create', '/admin/products/new')
  const options = await productFormOptions()
  return (
    <FreshVisit>
      <ProductDetailsForm mode="new" initial={blankValues()} options={options} />
    </FreshVisit>
  )
}
