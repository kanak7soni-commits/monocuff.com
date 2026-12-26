import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { isDrawing } from '@/lib/images'
import { pageMetadata } from '@/lib/metadata'
import { nameWithFabric } from '@/lib/product-display'
import { slugParams } from '@/lib/static-params'
import { getAllProductSlugs, getProduct } from '@/server/catalog'
import { getCompleteTheLook, getYouMayAlsoLike } from '@/server/related'
import { getSettings, getSizeCharts } from '@/server/site'
import { getShopScope } from '@/server/site/sides'
import { ProductView } from './ProductView'

/*
 * A product page: /products/the-oxford-shirt (Product and MProduct boards).
 *
 * Every product is prerendered. The static shell holds the gallery, the name and price, the buy
 * box (sizes without stock notes), the delivery and returns rows, the accordions and both rails.
 * Live stock and the viewer's wishlist stream into the buy box, with the Product structured data
 * (its availability needs stock); the PIN code of a signed-in customer's saved address streams
 * into the delivery check. An unknown product is answered with a real 404 by src/proxy.ts, before
 * the shared shell could go out with a 200 (streaming guide, "Status codes"); the check here
 * covers a product withdrawn within the proxy's minute.
 */
export const instant = false

export async function generateStaticParams() {
  // Every active product's address, whatever the sides open: a shell exists for a side that is off
  // too, so turning it on again needs no rebuild (SIDES.md §2.5, §18.3).
  // With none active (every product archived), one address that answers 404 (src/lib/static-params.ts).
  return slugParams(await getAllProductSlugs())
}

type Params = Promise<{ slug: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params
  const [product, settings] = await Promise.all([getProduct(slug), getSettings()])
  if (!product) return {}
  const { sharing } = product.details
  const photographs = product.images.filter((i) => !isDrawing(i.src))
  const shared = photographs.find((i) => i.id === sharing?.imageId) ?? photographs.find((i) => i.role === 'main') ?? photographs[0]
  return pageMetadata({
    title: sharing?.title ?? nameWithFabric(product.name, product.fabricLine),
    description: sharing?.description ?? product.summary,
    path: `/products/${product.slug}`,
    image: shared ? { src: shared.src, width: shared.width, height: shared.height, alt: shared.alt } : undefined,
    store: settings.store,
  })
}

export default async function ProductPage({ params }: { params: Params }) {
  // The size charts are read together with the address, not after it, so the route's shared shell
  // (/products/[slug]) carries their tag too and a change in Catalogue, Size guide shows in the
  // drawer on the first visit after it (src/server/site/README.md, "the route's shared shell").
  // The shop's scope is read with it too, so the shell carries `site:sides` and a side turned off or
  // on shows on the first visit after it.
  const [{ slug }, charts, scope] = await Promise.all([params, getSizeCharts(), getShopScope()])
  const [product, settings] = await Promise.all([getProduct(slug), getSettings()])
  if (!product) notFound()
  const [look, alsoLike] = await Promise.all([getCompleteTheLook(product.slug), getYouMayAlsoLike(product.slug)])
  return <ProductView product={product} look={look} alsoLike={alsoLike} settings={settings} charts={charts} scope={scope} />
}
