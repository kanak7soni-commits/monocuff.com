import { Suspense } from 'react'
import { pageMetadata } from '@/lib/metadata'
import { sizeLabel } from '@/lib/sizes'
import { getCart } from '@/server/cart'
import { getProduct, getStock, listProducts } from '@/server/catalog'
import { getWishlist } from '@/server/wishlist'
import { Skeleton } from '@/ui/Skeleton'
import { BagView, type BagWishlistItem } from './BagView'
import styles from './bag.module.css'

export const metadata = pageMetadata({
  title: 'Your bag',
  description: 'The items in your bag, with delivery, gift wrapping and the total including GST.',
  path: '/bag',
  noIndex: true,
})

/**
 * The full-page bag (MBag board): for phones, and for anyone without JavaScript, where the
 * header's Bag (n) leads here instead of opening the drawer. Request-time, inside Suspense.
 */
export default function BagPage() {
  return (
    <div className={styles.page}>
      <Suspense fallback={<BagPageSkeleton />}>
        <BagContents />
      </Suspense>
    </div>
  )
}

async function BagContents() {
  const [cart, wishlist] = await Promise.all([getCart(), wishlistForBag()])
  return <BagView initialCart={cart} wishlist={wishlist} />
}

/** The wishlist under the bag, with the size saved for each piece, so it can move straight to the bag. */
async function wishlistForBag(): Promise<BagWishlistItem[]> {
  const entries = await getWishlist()
  if (!entries.length) return []
  const cards = await listProducts({ limit: 200 })
  const items = await Promise.all(
    entries.map(async (entry): Promise<BagWishlistItem | null> => {
      const card = cards.find((c) => c.id === entry.productId)
      if (!card) return null
      const [product, stock] = await Promise.all([getProduct(card.slug), getStock(card.id)])
      if (!product) return null
      const colour = product.colours.find((c) => c.id === entry.colourId) ?? product.colours[0]
      const variant =
        entry.size && colour ? product.variants.find((v) => v.colourId === colour.id && v.size === entry.size) : undefined
      const size = entry.size ? sizeLabel(product.sizeSystem, entry.size) : null
      return {
        productId: product.id,
        href: card.href,
        name: card.name,
        fabricLine: card.fabricLine,
        detail: [colour?.name, size ? size.charAt(0).toLowerCase() + size.slice(1) : null].filter(Boolean).join(', '),
        price: card.price,
        was: card.compareAtPrice,
        image: card.image,
        variantId: variant ? variant.id : null,
        soldOut: variant ? (stock[variant.id] ?? 0) < 1 : false,
      }
    }),
  )
  return items.filter((item): item is BagWishlistItem => item !== null)
}

function BagPageSkeleton() {
  return (
    <div className={styles.skeleton} aria-busy="true">
      <span role="status" className="visually-hidden">
        Loading your bag
      </span>
      <Skeleton width={220} height={40} />
      {[0, 1].map((row) => (
        <div key={row} className={styles.skeletonRow}>
          <Skeleton width={96} height={144} />
          <Skeleton lines={3} height={14} />
        </div>
      ))}
    </div>
  )
}
