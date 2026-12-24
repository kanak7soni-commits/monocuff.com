import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { ProductView } from '@/app/(shop)/products/[slug]/ProductView'
import { requireStaff } from '@/server/admin/session'
import { getProductPreview } from '@/server/catalog'
import { getPreviewRails } from '@/server/related'
import { getSettings, getSizeCharts } from '@/server/site'
import { getShopScope } from '@/server/site/sides'
import { PreviewFrame } from '@/ui/admin/PreviewFrame'
import { inSentence } from '@/ui/ShopTheLook/words'
import { Skeleton } from '@/ui/Skeleton'

export const metadata: Metadata = { title: 'Preview' }

type Params = Promise<{ slug: string }>
type SearchParams = Promise<Record<string, string | string[] | undefined>>

/**
 * /admin/preview/products/<slug>: the shop's own product page for any product, whatever its status,
 * with buying switched off. `?changes=1` (Preview changes in the details form) shows the details as
 * this member of staff last typed them there in place of the saved ones; hidden colours, sizes and photographs are left out,
 * as customers will find it. Any staff member may open it (products.view).
 */
export default function ProductPreview({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <Suspense fallback={<Skeleton lines={14} />}>
      <Preview params={params} searchParams={searchParams} />
    </Suspense>
  )
}

async function Preview({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ slug: raw }, query] = await Promise.all([params, searchParams])
  const changes = query.changes === '1'
  const staff = await requireStaff('products.view', `/admin/preview/products/${raw}${changes ? '?changes=1' : ''}`)
  const [found, settings, charts, scope] = await Promise.all([getProductPreview(decodeURIComponent(raw), changes ? staff.id : null), getSettings(), getSizeCharts(), getShopScope()])
  if (!found) notFound()
  const { product, status } = found
  const { look, alsoLike } = await getPreviewRails(product, scope)
  const live = status === 'active'
  const name = inSentence(product.name)
  const where = changes
    ? `You are viewing ${name} with your unsaved changes. Customers will see them once you save${live ? '' : ' and publish'}.`
    : live
      ? `You are viewing ${name}, as saved.`
      : `You are viewing ${name}, as saved. Customers cannot see it until it is published.`
  return (
    <PreviewFrame
      what={name}
      text={`${where} Items cannot be ordered from the preview.`}
      backHref={`/admin/products/${product.slug}`}
      backLabel="Back to product"
      shopHref={live && product.category.shown && scope.closed !== product.side ? `/products/${product.slug}` : null}
    >
      <ProductView product={product} look={look} alsoLike={alsoLike} settings={settings} charts={charts} scope={scope} preview />
    </PreviewFrame>
  )
}
