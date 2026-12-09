import type { Metadata } from 'next'
import { Suspense } from 'react'
import { productFormOptions } from '@/server/admin/products'
import { requireStaff } from '@/server/admin/session'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Skeleton } from '@/ui/Skeleton'
import { blankValues } from '../form-values'
import { ProductDetailsForm } from '../ProductDetailsForm'

export const metadata: Metadata = { title: 'Add a product' }

/**
 * /admin/products/new (owners and managers): a new product's words, price, first colour and
 * sizes. It is saved as a draft; photographs, stock and publishing follow on its own page.
 */
export default function NewProductPage() {
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Products', href: '/admin/products' }, { label: 'Add a product' }]}
        title="Add a product"
        description="It is saved as a draft. Then add its photographs and stock, and publish it."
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
  return <ProductDetailsForm mode="new" initial={blankValues()} options={options} />
}
