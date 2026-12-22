import type { Metadata } from 'next'
import { pageMetadata } from '@/lib/metadata'
import { sizeLabel } from '@/lib/size-chart'
import { getCart } from '@/server/cart'
import { getProduct, getStock, listProducts } from '@/server/catalog'
import { getWishlist } from '@/server/wishlist'
import { getSettings, getSizeCharts } from '@/server/site'
import { BagView, type BagWishlistItem } from './BagView'
import styles from './bag.module.css'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings()
  return pageMetadata({
    title: 'Your bag',
    description: 'Review the items in your bag, the delivery charge and your order total, including GST.',
    path: '/bag',
    noIndex: true,
    store: settings.store,
  })
}

/*
 * The bag is read before anything streams, so this route blocks on the server (instant = false)
 * instead of streaming the bag into a Suspense placeholder. This page is the bag for anyone
 * without JavaScript (Bag (n) in the header leads here), and content streamed into a Suspense
 * boundary is only revealed by a script: inside one, a shopper without JavaScript would see the
 * placeholder for ever. The read is two small queries, so the wait is short. The header's own
 * request-time parts keep their Suspense boundaries.
 */
export const instant = false

/**
 * The full-page bag (MBag board): for phones, and for anyone without JavaScript, where the
 * header's Bag (n) leads here instead of opening the drawer.
 */
export default async function BagPage() {
  const [cart, wishlist] = await Promise.all([getCart(), wishlistForBag()])
  return (
    <div className={styles.page}>
      <BagView initialCart={cart} wishlist={wishlist} />
    </div>
  )
}

/** The wishlist under the bag, with the size saved for each piece, so it can move straight to the bag. */
async function wishlistForBag(): Promise<BagWishlistItem[]> {
  const entries = await getWishlist()
  if (!entries.length) return []
  const [cards, charts] = await Promise.all([listProducts({ ids: entries.map((entry) => entry.productId), limit: entries.length }), getSizeCharts()])
  const items = await Promise.all(
    entries.map(async (entry): Promise<BagWishlistItem | null> => {
      const card = cards.find((c) => c.id === entry.productId)
      if (!card) return null
      const [product, stock] = await Promise.all([getProduct(card.slug), getStock(card.id)])
      if (!product) return null
      const colour = product.colours.find((c) => c.id === entry.colourId) ?? product.colours[0]
      const variant =
        entry.size && colour ? product.variants.find((v) => v.colourId === colour.id && v.size === entry.size) : undefined
      const size = entry.size ? sizeLabel(product.sizeSystem, entry.size, charts) : null
      return {
        productId: product.id,
        href: card.href,
        name: card.name,
        fabricLine: card.fabricLine,
        detail: [colour?.name, size ? size.charAt(0).toLowerCase() + size.slice(1) : null].filter(Boolean).join(', '),
        price: card.price,
        was: card.priorPrice,
        image: card.image,
        variantId: variant ? variant.id : null,
        soldOut: variant ? (stock[variant.id] ?? 0) < 1 : false,
      }
    }),
  )
  return items.filter((item): item is BagWishlistItem => item !== null)
}
