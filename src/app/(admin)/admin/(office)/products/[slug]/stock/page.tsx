import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { getOfficeProduct } from '@/server/admin/products'
import { requireStaff } from '@/server/admin/session'
import { titleOf } from '@/server/admin/titles'
import { PageHeader } from '@/ui/admin/PageHeader'
import { StatusChip } from '@/ui/admin/StatusChip'
import { inSentence } from '@/ui/ShopTheLook/words'
import { Skeleton } from '@/ui/Skeleton'
import { ProductStockForm } from './ProductStockForm'

type Params = Promise<{ slug: string }>

/** Named in the browser tab, so several open at once can be told apart. */
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  return titleOf('product', (await params).slug, 'Update stock', (name) => `Stock of ${inSentence(name)}`)
}

/** /admin/products/<slug>/stock: the stock of every colour and size of one product, changed together with one reason and one note. */
export default function ProductStockPage({ params }: { params: Params }) {
  return (
    <Suspense
      fallback={
        <>
          <Skeleton width="35%" height={36} />
          <Skeleton lines={12} />
        </>
      }
    >
      <ProductStock params={params} />
    </Suspense>
  )
}

async function ProductStock({ params }: { params: Params }) {
  const { slug: raw } = await params
  await requireStaff('stock.adjust', `/admin/products/${raw}/stock`)
  const product = await getOfficeProduct(decodeURIComponent(raw))
  if (!product) notFound()
  const colours = product.colours
    .map(({ id, name, hidden }) => ({
      id,
      name,
      hidden,
      sizes: product.variants
        .filter((v) => v.colourId === id)
        .sort((a, b) => a.sort - b.sort)
        .map(({ id: variantId, size, stock, toPack, offered }) => ({ variantId, size, stock, toPack: toPack.quantity, hidden: !offered && !hidden })),
    }))
    .filter((colour) => colour.sizes.length)
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Products', href: '/admin/products' }, { label: product.name, href: `/admin/products/${product.slug}` }, { label: 'Update stock' }]}
        title={`Stock of ${inSentence(product.name)}`}
        status={<StatusChip kind="product" status={product.status} />}
        description="Enter a quantity for each size to change, and leave the others blank. All sizes are saved together."
      />
      {colours.length ? <ProductStockForm slug={product.slug} colours={colours} /> : <p>This product has no sizes yet. Add a colour and its sizes on the product’s page.</p>}
    </>
  )
}
