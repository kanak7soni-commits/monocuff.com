import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { isDrawing } from '@/lib/images'
import { getOfficeProduct, productFormOptions } from '@/server/admin/products'
import { requireStaff } from '@/server/admin/session'
import { titleOf } from '@/server/admin/titles'
import { pickedProducts } from '@/server/admin/site/products'
import { PageHeader } from '@/ui/admin/PageHeader'
import { StatusChip } from '@/ui/admin/StatusChip'
import { inSentence } from '@/ui/ShopTheLook/words'
import { Skeleton } from '@/ui/Skeleton'
import { valuesFor } from '../../form-values'
import { ProductDetailsForm } from '../../ProductDetailsForm'

type Params = Promise<{ slug: string }>

/** Named in the browser tab, so several open at once can be told apart. */
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  return titleOf('product', (await params).slug, 'Product details', (name) => `Details of ${inSentence(name)}`)
}

/**
 * /admin/products/<slug>/details (owners and managers): the product's words and settings, the
 * same form as a new product's without the price, first colour and sizes (on the product's page).
 */
export default function ProductDetailsPage({ params }: { params: Params }) {
  return (
    <Suspense
      fallback={
        <>
          <Skeleton width="35%" height={36} />
          <Skeleton lines={14} />
        </>
      }
    >
      <Details params={params} />
    </Suspense>
  )
}

async function Details({ params }: { params: Params }) {
  const { slug: raw } = await params
  const slug = decodeURIComponent(raw)
  await requireStaff('products.edit', `/admin/products/${raw}/details`)
  const [product, options] = await Promise.all([getOfficeProduct(slug), productFormOptions()])
  if (!product) notFound()
  const [look, alsoLike] = await Promise.all([pickedProducts(product.details.completeTheLook ?? []), pickedProducts(product.details.alsoLike ?? [])])
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Products', href: '/admin/products' }, { label: product.name, href: `/admin/products/${product.slug}` }, { label: 'Details' }]}
        title={product.name}
        status={<StatusChip kind="product" status={product.status} />}
        description={product.status === 'active' ? 'Changes appear in the shop as soon as you save.' : 'You can save at any time. Changes appear in the shop once the product is published.'}
      />
      {/* A version saved since (here, or by someone else once this page is opened again) starts the form afresh. */}
      <ProductDetailsForm
        key={product.version}
        version={product.version}
        slug={product.slug}
        sizes={product.sizes}
        images={product.images.flatMap(({ id, alt, src }, index) => (isDrawing(src) ? [] : [{ id, label: `${index + 1}. ${alt}` }]))}
        look={look}
        alsoLike={alsoLike}
        slugEditable={!product.everPublished}
        initial={valuesFor(product)}
        options={options}
      />
    </>
  )
}
