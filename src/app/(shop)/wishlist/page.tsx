import { cookies } from 'next/headers'
import Link from 'next/link'
import { Suspense } from 'react'
import { pageMetadata } from '@/lib/metadata'
import { cardImageSizes } from '@/lib/product-display'
import { listProducts, type ProductCardData } from '@/server/catalog'
import { getYouMayAlsoLike } from '@/server/related'
import { getWishlistView } from '@/server/shopper'
import type { Side } from '@/theme/store'
import { ProductCard } from '@/ui/ProductCard'
import { ProductGrid } from '@/ui/ProductGrid'
import { Skeleton } from '@/ui/Skeleton'
import { WishlistHead, WishlistView } from './WishlistView'
import styles from './wishlist.module.css'

export const metadata = pageMetadata({
  title: 'Wishlist',
  description: 'The pieces you have saved, with the sizes still in stock.',
  path: '/wishlist',
  noIndex: true,
})

/*
 * The wishlist (Wishlist board). Everything on it belongs to the viewer, so the heading is the
 * static shell and the saved pieces, with live stock, stream in behind a placeholder of the same
 * shape; "You may also like" follows what is saved.
 */
export default function WishlistPage() {
  return (
    <div className={`page-width ${styles.page}`}>
      <section aria-labelledby="wishlist-title">
        <Suspense fallback={<WishlistFallback />}>
          <LiveWishlist />
        </Suspense>
      </section>
      <Suspense fallback={<RailFallback />}>
        <AlsoLike />
      </Suspense>
    </div>
  )
}

async function rememberedSide(): Promise<Side> {
  return (await cookies()).get('tenter_side')?.value === 'men' ? 'men' : 'women'
}

/** Request-time: the viewer's wishlist with live stock. */
async function LiveWishlist() {
  const [view, side] = await Promise.all([getWishlistView(), rememberedSide()])
  return <WishlistView pieces={view.pieces} signedIn={view.signedIn} shopHref={`/${side}`} />
}

function WishlistFallback() {
  return (
    <div aria-busy="true">
      <WishlistHead count={null} />
      <div className={styles.grid}>
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className={styles.ghost}>
            <Skeleton className={styles.ghostImage} />
            <Skeleton lines={3} height={14} />
          </div>
        ))}
      </div>
    </div>
  )
}

/** Request-time: more from the category of the piece saved last, else what is new on the side last browsed. */
async function AlsoLike() {
  const [view, side] = await Promise.all([getWishlistView(), rememberedSide()])
  const saved = new Set(view.pieces.map((p) => p.slug))
  let cards: ProductCardData[]
  let link: { label: string; href: string } | null
  const latest = view.pieces[0]
  if (latest) {
    const related = await getYouMayAlsoLike(latest.slug, 8)
    cards = related.items.filter((card) => !saved.has(card.slug))
    link = related.category
    // A short row is topped up with what is new on the same side.
    if (cards.length < 4) {
      const shown = new Set([...saved, ...cards.map((c) => c.slug)])
      const railSide: Side = related.category?.href.startsWith('/men/') ? 'men' : 'women'
      const extra = await listProducts({ side: railSide, isNew: true, limit: 12 })
      cards = [...cards, ...extra.filter((c) => !shown.has(c.slug))]
    }
    cards = cards.slice(0, 4)
  } else {
    cards = (await listProducts({ side, isNew: true, limit: 8 })).slice(0, 4)
    link = { label: side === 'men' ? "Shop men's new in" : "Shop women's new in", href: `/${side}/new-in` }
  }
  if (!cards.length) return null
  return (
    <section aria-labelledby="you-may-also-like" className={styles.rail}>
      <div className={styles.railHead}>
        <h2 id="you-may-also-like" className={styles.h2}>
          You may also like
        </h2>
        {link ? (
          <Link href={link.href} className={styles.railLink}>
            {link.label}
          </Link>
        ) : null}
      </div>
      <ProductGrid columns={{ phone: 2, tablet: 3, desktop: 4 }} label="You may also like">
        {cards.map((card) => (
          <ProductCard key={card.id} product={card} sizes={cardImageSizes({ phone: 2, tablet: 3, desktop: 4 })} />
        ))}
      </ProductGrid>
    </section>
  )
}

function RailFallback() {
  return <div className={styles.railGhost} aria-hidden="true" />
}
