import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import Image from 'next/image'
import Link from 'next/link'
import { Suspense } from 'react'
import { pageMetadata } from '@/lib/metadata'
import { cardImageSizes, lowStockOf, stockLine } from '@/lib/product-display'
import { getProduct, listProducts, type ProductCardData } from '@/server/catalog'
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
import { railPlan } from '@/lib/rails'
import { railParts, railSection } from '@/ui/RailForms'
import { getShopScope } from '@/server/site/sides'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings()
  return pageMetadata({
    title: 'Wishlist',
    description: 'View the items in your wishlist and the sizes available.',
    path: '/wishlist',
    noIndex: true,
    siteName: settings.store.name,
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
 * The side "Continue shopping" and the rail follow: with one side open (the shop sells men's
 * clothing only, STITCHFORD.md §3), that side, and the cookie is not read; with both, the side last browsed.
 */
async function rememberedSide(): Promise<Side> {
  const scope = await getShopScope()
  if (scope.only) return homeSide(scope, null)
  return homeSide(scope, (await cookies()).get(store.storageKeys.side)?.value === 'men' ? 'men' : null)
}

/** Request-time: the viewer's wishlist with live stock. */
async function LiveWishlist() {
  const [view, side, scope] = await Promise.all([getWishlistView(), rememberedSide(), getShopScope()])
  // With one side open its home page is the bare address (STITCHFORD.md §3).
  const shopHref = scope.only ? '/' : `/${side}`
  return <WishlistView pieces={view.pieces} unavailable={view.unavailable} signedIn={view.signedIn} shopHref={shopHref} />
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
 * on the same side; with nothing saved, the newest pieces on the side last browsed (with one side
 * open, that side: SIDES.md §14). While the shop sells one side a short rail takes the short-row
 * rule's forms (§7.1), as on the product page.
 */
async function AlsoLike() {
  const [view, side, scope] = await Promise.all([getWishlistView(), rememberedSide(), getShopScope()])
  const saved = new Set(view.pieces.map((p) => p.slug))
  const latest = view.pieces[0]
  let cards: ProductCardData[] = []
  let link: { label: string; href: string } | null
  let railSide: Side = side
  if (latest) {
    const related = await getYouMayAlsoLike(latest.slug, RAIL_LENGTH * 2)
    cards = related.items.filter((card) => !saved.has(card.slug))
    link = related.category
    if (scope.only) railSide = scope.only
    else if (related.category?.href.startsWith('/men/')) railSide = 'men'
    else if (related.category) railSide = 'women'
  } else {
    // "Shop new arrivals" while the shop sells one side: the side's name only told the sides apart (§3).
    link = { label: scope.only ? 'Shop new arrivals' : side === 'men' ? 'Shop men’s new arrivals' : 'Shop women’s new arrivals', href: `/${side}/new-in` }
  }
  // A short row is topped up with the newest pieces on the same side.
  if (cards.length < RAIL_LENGTH) {
    const shown = new Set([...saved, ...cards.map((c) => c.slug)])
    const newest = await listProducts({ side: railSide, sort: 'new', limit: 24 })
    cards = [...cards, ...newest.filter((c) => !shown.has(c.slug))]
  }
  cards = cards.slice(0, RAIL_LENGTH)
  if (!cards.length) return null
  const designed = scope.only !== null
  const lone = designed && cards.length === 1 ? await getProduct(cards[0]!.slug, scope) : null
  const loneSecond = lone?.images.find((i) => i.role === 'gallery') ?? null
  const plan = railPlan('alsoLike', cards.length, { designed, secondPhoto: Boolean(loneSecond) })
  const form = railSection(plan)
  const builtSizes = cardImageSizes({ phone: 2, tablet: 2, desktop: 4 })
  const stock = await getCardStock(cards.map((card) => card.id))
  const low = lowStockOf((await getSettings()).policies)
  return (
    <section aria-labelledby="you-may-also-like" className={[styles.rail, form.className].filter(Boolean).join(' ')} style={form.style}>
      <div className={form.className ? `${styles.railHead} ${railParts.head}` : styles.railHead}>
        <h2 id="you-may-also-like" className={styles.h2}>
          You may also like
        </h2>
        {link ? (
          <Link href={link.href} className={styles.railLink}>
            {link.label}
          </Link>
        ) : null}
      </div>
      {plan.desktop === 'single' && lone && loneSecond ? (
        <Link href={`/products/${lone.slug}`} className={railParts.feature} tabIndex={-1} aria-hidden="true">
          <Image src={loneSecond.src} width={loneSecond.width} height={loneSecond.height} alt="" sizes={plan.featureSizes ?? undefined} className={railParts.featureImage} />
        </Link>
      ) : null}
      <ProductGrid
        columns={{ phone: 2, tablet: 2, desktop: 4 }}
        label="You may also like"
        className={form.className ? `${styles.railGrid} ${railParts.cards}` : styles.railGrid}
      >
        {cards.map((card, index) => (
          <ProductCard
            key={card.id}
            product={card}
            stockLine={stockLine(stock[card.id] ?? [], low)}
            sizes={form.className ? (index === 0 ? plan.firstSizes : plan.sizes) : builtSizes}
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
