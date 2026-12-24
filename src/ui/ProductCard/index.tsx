import Image from 'next/image'
import Link from 'next/link'
import { coverSizes, cropStyle } from '@/lib/images'
import { cardImageSizes, cardLabel, colourSummary, nameInColour } from '@/lib/product-display'
import { ratingSentence, ratingText } from '@/lib/reviews'
import type { ProductCardData } from '@/server/catalog'
import { Count } from '@/ui/Count'
import { Price } from '@/ui/Price'
import { Star } from '@/ui/Stars'
import { Typeset } from '@/ui/Typeset'
import { WishlistButton } from '@/ui/WishlistButton'
import { WovenLabel } from '@/ui/WovenLabel'
import styles from './ProductCard.module.css'

export type { ProductCardData }

export interface ProductCardProps {
  product: ProductCardData
  /**
   * `full` (default): the desktop card from 768 px (name 21 px, price left and colours right) and
   * the compact layout on phones. `compact`: the phone card at every width, for narrow rails.
   */
  variant?: 'full' | 'compact'
  /** Whether the viewer has it in their wishlist, in the colour shown. Unknown in the static shell: `WishlistSync` corrects it. */
  inWishlist?: boolean
  /** A low-stock line in words ("Only 1 left in S"), from `stockLine()` in src/lib/product-display. */
  stockLine?: string | null
  /** Load the photograph at once, at high priority: only for the largest card above the fold. */
  priority?: boolean
  /**
   * Load the photograph at once without raising its priority: the rest of the first row, which a
   * lazy image would only start to fetch once the page is laid out.
   */
  eager?: boolean
  /** The image `sizes` for the grid the card sits in; `cardImageSizes(columns)` builds it. */
  sizes?: string
  /** A short muted line above the name, such as who a gift is for ("Women and men", "Men"). */
  kicker?: string | null
  /**
   * The photograph frame's width over its height: 2 : 3 unless the page gives the card another
   * shape (the home page's gifts are 3 : 2). A photograph wider than its frame is drawn
   * wider than the card, so it is fetched wider to stay sharp.
   */
  frameAspect?: number
  className?: string
}

const COMPACT_SIZES = '(min-width: 768px) 25vw, 46vw'
/** The card's frame: 4 : 5, the shape of the product images (STITCHFORD.md §2.7). */
const CARD_FRAME = 4 / 5

/**
 * The one product card. The whole card is one link to the product: the link holds the words and
 * stretches over the photograph, so a press anywhere on the card opens the product, while the
 * photograph keeps its own description outside the link's name. The wishlist heart is a separate
 * button laid over the photograph, outside the link, so no control is nested in another. On
 * pointer devices the photograph changes to the second view on hover.
 */
export function ProductCard({
  product,
  variant = 'full',
  inWishlist = false,
  stockLine,
  priority = false,
  eager = false,
  sizes,
  kicker,
  frameAspect = CARD_FRAME,
  className,
}: ProductCardProps) {
  const label = cardLabel(product.label)
  const colours = colourSummary(product.colours)
  const compact = variant === 'compact'
  const imageSizes = sizes ?? (compact ? COMPACT_SIZES : cardImageSizes())
  const loading = priority
    ? ({ loading: 'eager', fetchPriority: 'high' } as const)
    : ({ loading: eager ? 'eager' : 'lazy' } as const)

  return (
    <article className={[styles.card, compact ? styles.compact : styles.full, className].filter(Boolean).join(' ')}>
      <div className={styles.media}>
        <Image
          src={product.image.src} style={cropStyle(product.image)}
          width={product.image.width}
          height={product.image.height}
          alt={product.image.alt}
          sizes={coverSizes(imageSizes, product.image, frameAspect)}
          className={styles.image}
          {...loading}
        />
        {product.hoverImage ? (
          <Image
            src={product.hoverImage.src} style={cropStyle(product.hoverImage)}
            width={product.hoverImage.width}
            height={product.hoverImage.height}
            alt=""
            sizes={coverSizes(imageSizes, product.hoverImage, frameAspect)}
            loading="lazy"
            className={styles.hover}
          />
        ) : null}
      </div>
      {/* Named by its words, in reading order: "New season The Oxford Shirt in Oxford cotton ₹999 4 colours". */}
      <Link href={product.href} className={styles.link}>
        {label ? (
          <span className={styles.label}>
            <WovenLabel size={compact ? 'sm' : 'md'} tone={label.tone}>
              {label.text}
            </WovenLabel>
          </span>
        ) : null}
        <span className={styles.title}>
          {kicker ? (
            <span className={styles.kicker}>
              <Typeset text={kicker} />{' '}
            </span>
          ) : null}
          <span className={styles.name}>
            <Typeset text={product.name} />
          </span>{' '}
          <span className={styles.fabric}>
            <Typeset text={product.fabricLine} />
          </span>
        </span>
        <span className={styles.meta}>
          <span className={styles.price}>
            <Price amount={product.price} was={product.priorPrice} size={compact ? 'sm' : 'md'} />
          </span>
          {colours ? (
            <span className={styles.colours}>
              <span className={styles.chips} aria-hidden="true">
                {colours.chips.map((chip) => (
                  <span key={chip.name} className={styles.chip} style={{ backgroundColor: chip.hex }} />
                ))}
              </span>
              <span>
                <Typeset text={colours.text} />
              </span>
            </span>
          ) : null}
        </span>
        {product.rating !== null && product.reviewCount > 0 ? (
          <span className={styles.rating}>
            <Star filled={1} size={13} />
            <span className="visually-hidden">{ratingSentence(product.rating, product.reviewCount)}</span>
            <span aria-hidden="true">
              {ratingText(product.rating)}{' '}
              <span className={styles.reviewCount}>
                (<Count n={product.reviewCount} />)
              </span>
            </span>
          </span>
        ) : null}
        {stockLine ? <span className={styles.stock}>{stockLine}</span> : null}
      </Link>
      <WishlistButton
        productId={product.id}
        productName={nameInColour(product.name, product.colours[0]?.name, product.colours.length)}
        initiallySaved={inWishlist}
        choice={{ colourId: product.colourId }}
        size={compact ? 'sm' : 'auto'}
        image={{ src: product.image.src }}
        className={styles.heart}
      />
    </article>
  )
}
