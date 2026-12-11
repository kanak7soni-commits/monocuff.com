import Image from 'next/image'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { formatINR } from '@/lib/money'
import {
  filterCount,
  isRefinedView,
  itemCount,
  parseListingQuery,
  runListing,
  showingLabel,
  withoutFilters,
  type ListingQuery,
} from '@/lib/listing'
import { cardImageSizes } from '@/lib/product-display'
import { editorialImage, ILLUSTRATION_NOTE, isIllustration } from '@/lib/images'
import { lookModelLine, shownPicks } from '@/lib/site/home'
import type { ShopScope } from '@/lib/sides'
import { getCategories, getProduct, listProducts } from '@/server/catalog'
import { getLookPieces } from '@/server/editorial'
import { getListingItems, getListingPage, type Collection } from '@/server/listing'
import { shownProductSlugs } from '@/server/site/shown'
import type { Side } from '@/theme/store'
import { PatternPaper } from '@/ui/PatternPaper'
import { Price } from '@/ui/Price'
import { ProductCard } from '@/ui/ProductCard'
import { ProductGrid, ProductGridItem, ProductGridRow } from '@/ui/ProductGrid'
import { ShopTheLook } from '@/ui/ShopTheLook'
import { Skeleton } from '@/ui/Skeleton'
import { emptyCollection, showsFittingsTile, type CollectionWords, type LookRow as LookRowContent } from '@/content/collections'
import { FilterControls, FilterLink, ListingFrame, LoadMore } from './ListingControls'
import styles from './collection.module.css'

type SearchParams = Promise<Record<string, string | string[] | undefined>>

export const GRID_ID = 'collection-grid'

/* ───────────────────────── The count under the heading ───────────────────────── */

/** "5 items": how many items the view shows, filters included. Reads the address, so it streams. */
export async function ViewCount({ collection, searchParams }: { collection: Collection; searchParams: SearchParams }) {
  const query = parseListingQuery(await searchParams)
  const items = await getListingItems(collection.side, collection.kind, collection.slug)
  return <>{itemCount(runListing(items, query, collection.kind).total)}</>
}

/* ───────────────────────── Results ───────────────────────── */

/** Renders the "shop the look" row; `copy` keeps ids unique when it is placed once for phones and once for wider screens. */
/** The look row, for the grid's widths (`copy`); `eager` when it is in the first screen, so its photograph is fetched at once. */
export type RenderLook = (copy: LookCopy, eager?: boolean) => ReactNode
type LookCopy = 'all' | 'wide' | 'phone'

export interface CollectionResultsProps {
  collection: Collection
  searchParams: SearchParams
  /** The "shop the look" row, also part of the static shell's placeholder. */
  renderLook: RenderLook | null
  /** The collection words (Site, Collections): published, or the draft in the staff preview. */
  words: CollectionWords
  /** What the shop sells now. */
  scope: ShopScope
}

/** Filters, applied filters, the grid and "Load more" for the view the address describes. */
export async function CollectionResults({ collection, searchParams, renderLook, words, scope }: CollectionResultsProps) {
  const requested = parseListingQuery(await searchParams)
  const view = await getListingPage(collection, requested)
  const { query, facets, total, cards, collectionTotal } = view
  if (collectionTotal === 0) return <EmptyCollection collection={collection} words={words} scope={scope} />
  const shown = cards.length
  // Look and tile follow the collection, not a narrowed view (a size alone still shows the look).
  const showLook = renderLook != null && filterCount({ ...query, sizes: [] }) === 0
  const allShown = shown >= total
  const tile = allShown && showsFittingsTile(collection.kind, collection.slug, collection.side, words) ? tileClass(shown) : null

  return (
    <>
      {/* Filtered, sorted and later pages repeat the collection: only the plain address is indexed. */}
      {isRefinedView(requested) ? <meta name="robots" content="noindex, follow" /> : null}
      <ListingFrame
        path={collection.path}
        query={query}
        announcement={total === 0 ? 'No items match these filters' : showingLabel(shown, total)}
      >
        <FilterControls facets={facets} total={total} />
        {total === 0 ? (
          <NoMatches query={query} collectionTotal={collectionTotal} name={collection.name} />
        ) : (
          <>
            <div id={GRID_ID}>
            <ProductGrid label={collection.name} className={styles.grid}>
              {withLook(
                cards.map(({ product, stockLine }, index) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    stockLine={stockLine}
                    priority={index === 0}
                    eager={index > 0 && index < 3}
                    sizes={cardImageSizes()}
                  />
                )),
                showLook ? renderLook : null,
              )}
              {tile ? (
                <ProductGridItem key="fittings" className={tile === 'both' ? undefined : styles[tile]}>
                  <FittingsTile tile={words.fittingsTile} eager={shown < 3} />
                </ProductGridItem>
              ) : null}
            </ProductGrid>
            </div>
            <LoadMore shown={shown} total={total} gridId={GRID_ID} />
          </>
        )}
      </ListingFrame>
    </>
  )
}

/**
 * Puts the look row after the first full row: after three items from 768 px (three columns) and
 * after four on phones (two columns), or after the last item when there are fewer. With two items
 * or fewer it follows the first row on phones too, inside the first screen (the 4:5 cards are
 * short), so its photograph is fetched at once rather than lazily.
 */
function withLook(cards: ReactNode[], look: RenderLook | null): ReactNode[] {
  if (!look) return cards
  const wide = Math.min(3, cards.length)
  const phone = Math.min(4, cards.length)
  const out: ReactNode[] = []
  for (let i = 0; i <= cards.length; i++) {
    if (wide === phone && i === wide) {
      out.push(
        <ProductGridRow key="look">
          {look('all', cards.length <= 2)}
        </ProductGridRow>,
      )
    } else {
      if (i === wide)
        out.push(
          <ProductGridRow key="look-wide" className={styles.onlyWide}>
            {look('wide')}
          </ProductGridRow>,
        )
      if (i === phone)
        out.push(
          <ProductGridRow key="look-phone" className={styles.onlyPhone}>
            {look('phone')}
          </ProductGridRow>,
        )
    }
    if (i < cards.length) out.push(cards[i])
  }
  return out
}

/** Which widths have a short last row for the fittings tile to fill: two columns on phones, three from 768 px. */
function tileClass(shown: number): 'both' | 'onlyPhone' | 'onlyWide' | null {
  const phone = shown % 2 === 1
  const wide = shown % 3 !== 0
  if (phone && wide) return 'both'
  if (phone) return 'onlyPhone'
  if (wide) return 'onlyWide'
  return null
}

function NoMatches({ query, collectionTotal, name }: { query: ListingQuery; collectionTotal: number; name: string }) {
  return (
    <section className={styles.empty} aria-labelledby="no-matches">
      <div className={styles.emptyText}>
        <h2 id="no-matches" className={styles.emptyTitle}>
          No items match these filters
        </h2>
        <p className={styles.emptyLede}>
          Remove a filter, or clear them all to see the {itemCount(collectionTotal)} in {name.toLowerCase()}.
        </p>
        <FilterLink query={withoutFilters(query)} className={styles.emptyAction}>
          Clear all filters
        </FilterLink>
      </div>
      <EmptyFigure />
    </section>
  )
}

/** A collection with nothing in it yet (a new category, New in between arrivals, or the Sale between seasons): the words of Site, Collections. */
export async function EmptyCollection({ collection, words, scope }: { collection: Collection; words: CollectionWords; scope: ShopScope }) {
  const categories = (await getCategories(collection.side)).filter((c) => c.count > 0 && c.slug !== collection.slug)
  const { title, text } = emptyCollection(collection, words, scope)
  return (
    <section className={styles.empty} aria-labelledby="empty-collection">
      <div className={styles.emptyText}>
        <h2 id="empty-collection" className={styles.emptyTitle}>
          {title}
        </h2>
        <p className={styles.emptyLede}>{text}</p>
        {categories.length ? (
          <nav aria-labelledby="empty-categories" className={styles.emptyNav}>
            <h3 id="empty-categories" className={styles.emptyNavTitle}>
              Shop by category
            </h3>
            <ul className={styles.emptyLinks}>
              {categories.map((c) => (
                <li key={c.slug}>
                  <Link href={`/${collection.side}/${c.slug}`} className={styles.emptyLink}>
                    <span>{c.name}</span>
                    <span className={`num ${styles.emptyCount}`}>
                      {c.count}
                      <span className="visually-hidden">{c.count === 1 ? ' item' : ' items'}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
      </div>
      <EmptyFigure />
    </section>
  )
}

/** A paper pattern piece on pattern paper: the illustration for an empty view (no text on the paper). */
function EmptyFigure() {
  return (
    <div className={styles.emptyFigure} aria-hidden="true">
      <PatternPaper className={styles.emptyPaper}>
        <svg viewBox="0 0 200 240" className={styles.emptyDrawing} fill="none" stroke="currentColor">
          <path d="M52 24h56l10 28 34 14-8 150H58L46 66l-12-6z" strokeWidth="1.4" />
          <path d="M60 34h44l8 22 30 12-7 136H66L56 70l-10-5z" strokeWidth="1" strokeDasharray="4 4" />
          <path d="M100 96v86M94 108l6-12 6 12M94 170l6 12 6-12" strokeWidth="1" />
          <path d="M70 120l12 0M76 114l0 12" strokeWidth="1.4" className={styles.chalk} />
          <circle cx="84" cy="150" r="2.5" strokeWidth="1" />
          <circle cx="84" cy="172" r="2.5" strokeWidth="1" />
        </svg>
      </PatternPaper>
    </div>
  )
}

/* ───────────────────────── The look row ───────────────────────── */

/**
 * "Layered for evening": the campaign photograph, the pieces in it and their prices, from the
 * catalogue. A piece no longer shown leaves the row (spec/SIDES.md §6), and the model's line follows
 * the pieces left; with none left the row is not shown and the grid runs on.
 */
export async function LookRow({ look, side, copy = 'all', eager = false }: { look: LookRowContent; side: Side; copy?: LookCopy; eager?: boolean }) {
  const slugs = shownPicks(look.productSlugs, new Set(await shownProductSlugs()))
  if (slugs.length === 0) return null
  const [cards, details, pieces] = await Promise.all([
    listProducts({ slugs, limit: slugs.length }),
    Promise.all(slugs.map((slug) => getProduct(slug))),
    getLookPieces(slugs),
  ])
  if (cards.length === 0) return null
  const modelLine = lookModelLine(details.map((p) => p?.details.model ?? null))
  const lookTotal = pieces.reduce((sum, piece) => sum + piece.price, 0)
  const image = editorialImage(look.image)
  const headingId = `look-${look.slug}-${copy}`

  return (
    <section className={styles.look} aria-labelledby={headingId} data-side={side}>
      <Image
        src={image.src}
        width={image.width}
        height={image.height}
        alt={look.image.alt}
        sizes="(min-width: 1440px) 872px, (min-width: 1080px) 61vw, 100vw"
        quality={75}
        loading={eager ? 'eager' : 'lazy'}
        className={styles.lookImage}
      />
      <div className={styles.lookText}>
        <p className={styles.lookEyebrow}>{look.eyebrow}</p>
        <h2 id={headingId} className={styles.lookTitle}>
          {look.title}
        </h2>
        <p className={styles.lookCaption}>
          {look.caption}
          {modelLine ? <> {modelLine}</> : null}
          {/* A generated flat-lay says it is an illustration (MONOCUFF.md §2.7). */}
          {isIllustration(image.src) ? <> {ILLUSTRATION_NOTE}</> : null}
        </p>
        <ul className={styles.lookPieces}>
          {cards.map((card) => (
            <li key={card.id}>
              <Link href={card.href} className={styles.lookPiece}>
                <span className={styles.lookName}>
                  <span className={styles.lookPieceName}>{card.name}</span>
                  <span className={styles.lookFabric}>{card.fabricLine}</span>
                </span>
                <Price amount={card.price} was={card.compareAtPrice} />
              </Link>
            </li>
          ))}
        </ul>
        {pieces.length > 1 ? (
          <ShopTheLook
            pieces={pieces}
            title="Shop the look"
            label={`Shop the look (${itemCount(pieces.length)}), ${formatINR(lookTotal)}`}
            fallbackHref={pieces[0]!.href}
            className={styles.lookAction}
          />
        ) : null}
      </div>
    </section>
  )
}

/* ───────────────────────── Fittings tile ───────────────────────── */

/** `eager` when the tile sits in the first row (a collection of one or two items), above the fold. */
function FittingsTile({ tile, eager = false }: { tile: CollectionWords['fittingsTile']; eager?: boolean }) {
  // Its words state the alterations window and the atelier's city as they are now (the facts are filled in).
  const image = editorialImage(tile.image)
  return (
    <aside className={styles.tile} aria-labelledby="fittings-tile">
      <div className={styles.tileMedia}>
        <Image
          src={image.src}
          width={image.width}
          height={image.height}
          alt={tile.image.alt}
          sizes={cardImageSizes()}
          quality={75}
          loading={eager ? 'eager' : 'lazy'}
          className={styles.tileImage}
        />
        <div className={styles.tileOverlay}>
          <p className={styles.tileEyebrow}>{tile.eyebrow}</p>
          <h2 id="fittings-tile" className={styles.tileTitle}>
            {tile.title}
          </h2>
        </div>
      </div>
      <div className={styles.tileBody}>
        <p className={styles.tileText}>{tile.text}</p>
        <Link href={tile.link.href} className={styles.tileLink}>
          {tile.link.label}
        </Link>
      </div>
    </aside>
  )
}

/* ───────────────────────── The quiet placeholder ───────────────────────── */

/**
 * What the static shell shows while the view streams in: the toolbar's outline, the cards' shapes,
 * the look row in its place and the tape measure's room (with "Load more" when the collection runs
 * to a second page), so nothing moves when the results arrive.
 */
export function ResultsSkeleton({ count, renderLook, more }: { count: number; renderLook: RenderLook | null; more: boolean }) {
  const cards = Array.from({ length: count }, (_, index) => (
    <div key={index} className={styles.skeletonCard} aria-hidden="true">
      <Skeleton className={styles.skeletonImage} />
      <div className={styles.skeletonText}>
        <Skeleton lines={2} height={14} />
        <Skeleton width="34%" height={14} />
      </div>
    </div>
  ))
  return (
    <div aria-busy="true">
      <div className={styles.skeletonBar} aria-hidden="true">
        <span className={styles.skeletonFilters}>
          {[64, 84, 76, 70, 56].map((w) => (
            <Skeleton key={w} width={w} height={40} />
          ))}
        </span>
        <Skeleton width={180} height={20} />
      </div>
      <div className={styles.skeletonPhoneBar} aria-hidden="true">
        <Skeleton width={168} height={44} />
      </div>
      <ProductGrid className={styles.grid}>{withLook(cards, renderLook)}</ProductGrid>
      <div className={styles.skeletonMore} aria-hidden="true">
        <div className={styles.skeletonTape}>
          <Skeleton width={150} className={styles.skeletonLine} />
          <Skeleton className={styles.skeletonScale} />
          <Skeleton className={styles.skeletonLine} />
        </div>
        {more ? <Skeleton className={styles.skeletonButton} /> : null}
      </div>
    </div>
  )
}
