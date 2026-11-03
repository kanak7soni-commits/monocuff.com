import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import Link from 'next/link'
import { Suspense } from 'react'
import { pageMetadata } from '@/lib/metadata'
import { cardImageSizes, stockLine } from '@/lib/product-display'
import { listProducts, type ProductCardData } from '@/server/catalog'
import { getCardStock } from '@/server/editorial'
import { getYouMayAlsoLike } from '@/server/related'
import { getWishlistView } from '@/server/shopper'
import { getSettings } from '@/server/site'
import { store, type Side } from '@/theme/store'
import { ProductCard } from '@/ui/ProductCard'
import { ProductGrid } from '@/ui/ProductGrid'
import { Skeleton } from '@/ui/Skeleton'
import { WishlistHead, WishlistView } from './WishlistView'
import styles from './wishlist.module.css'
import { homeSide } from '@/lib/sides'
import { getShopScope } from '@/server/site/sides'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings()
  return pageMetadata({
    title: 'Wishlist',
    description: 'Your wishlist, with the sizes still in stock.',
    path: '/wishlist',
    noIndex: true,
    siteName: settings.store.name,
    sides: settings.sides,
  })
}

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

/**
 * The side "Continue shopping" and the rail follow (spec/SIDES.md §2.5, §14): with one side open,
 * that side, and the cookie is not read; with both, the side last browsed, Women by default.
 */
async function rememberedSide(): Promise<Side> {
  const scope = await getShopScope()
  if (scope.only) return homeSide(scope, null)
  return homeSide(scope, (await cookies()).get(store.storageKeys.side)?.value === 'men' ? 'men' : null)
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

/** "You may also like" fills one row of four on a desktop. */
const RAIL_LENGTH = 4

/**
 * Request-time: more from the category of the piece saved last, topped up with the newest pieces
 * on the same side; with nothing saved, the newest pieces on the side last browsed.
 */
async function AlsoLike() {
  const [view, side] = await Promise.all([getWishlistView(), rememberedSide()])
  const saved = new Set(view.pieces.map((p) => p.slug))
  const latest = view.pieces[0]
  let cards: ProductCardData[] = []
  let link: { label: string; href: string } | null
  let railSide: Side = side
  if (latest) {
    const related = await getYouMayAlsoLike(latest.slug, RAIL_LENGTH * 2)
    cards = related.items.filter((card) => !saved.has(card.slug))
    link = related.category
    if (related.category?.href.startsWith('/men/')) railSide = 'men'
    else if (related.category) railSide = 'women'
  } else {
    link = { label: side === 'men' ? 'Shop men’s new in' : 'Shop women’s new in', href: `/${side}/new-in` }
  }
  // A short row is topped up with the newest pieces on the same side.
  if (cards.length < RAIL_LENGTH) {
    const shown = new Set([...saved, ...cards.map((c) => c.slug)])
    const newest = await listProducts({ side: railSide, sort: 'new', limit: 24 })
    cards = [...cards, ...newest.filter((c) => !shown.has(c.slug))]
  }
  cards = cards.slice(0, RAIL_LENGTH)
  if (!cards.length) return null
  const stock = await getCardStock(cards.map((card) => card.id))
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
      <ProductGrid columns={{ phone: 2, tablet: 2, desktop: 4 }} label="You may also like" className={styles.railGrid}>
        {cards.map((card) => (
          <ProductCard
            key={card.id}
            product={card}
            stockLine={stockLine(stock[card.id] ?? [])}
            sizes={cardImageSizes({ phone: 2, tablet: 2, desktop: 4 })}
            // With nothing saved, the rail sits just under the heading, in view as the page opens.
            eager={!latest}
          />
        ))}
      </ProductGrid>
    </section>
  )
}

function RailFallback() {
  return <div className={styles.railGhost} aria-hidden="true" />
}
