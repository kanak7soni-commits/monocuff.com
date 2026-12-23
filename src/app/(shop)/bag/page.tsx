import type { Metadata } from 'next'
import { pageMetadata } from '@/lib/metadata'
import { sizeLabel } from '@/lib/size-chart'
import { getCart } from '@/server/cart'
import { orderJustPlaced } from '@/server/orders'
import { getWishlistView } from '@/server/shopper'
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
      <BagView initialCart={cart} wishlist={wishlist} placed={cart.lines.length ? null : await orderJustPlaced()} />
    </div>
  )
}

/** The wishlist under the bag: each piece in the colour and size saved, so it can move straight to the bag. */
async function wishlistForBag(): Promise<BagWishlistItem[]> {
  const [{ pieces }, charts] = await Promise.all([getWishlistView(), getSizeCharts()])
  return pieces.map((piece): BagWishlistItem => {
    const saved = piece.sizes.find((s) => s.size === piece.size)
    const size = saved ? sizeLabel(piece.sizeSystem, saved.size, charts) : null
    return {
      productId: piece.productId,
      colourId: piece.colour.id,
      href: piece.href,
      name: piece.name,
      title: piece.title,
      fabricLine: piece.fabricLine,
      detail: [piece.colour.name, size ? size.charAt(0).toLowerCase() + size.slice(1) : null].filter(Boolean).join(', '),
      price: piece.price,
      was: piece.priorPrice,
      image: piece.image,
      variantId: saved ? saved.variantId : null,
      soldOut: saved ? saved.stock < 1 : false,
    }
  })
}
