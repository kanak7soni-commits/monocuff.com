import Image from 'next/image'
import Link from 'next/link'
import { coverSizes, editorialImage } from '@/lib/images'
import { swatchAlt } from '@/lib/site/catalogue'
import { keepUnits } from '@/lib/typeset'
import { Typeset } from '@/ui/Typeset'
import styles from './FabricCard.module.css'

export interface FabricCardData {
  slug: string
  name: string
  origin: string
  weight: string | null
  /** A built-in photograph, or one from the office's library with its size (Catalogue, Fabrics). */
  swatchImage: string
  swatchWidth?: number | null
  swatchHeight?: number | null
  /** What the swatch shows; "<name>, close up" when none is written. */
  swatchAlt?: string | null
  /** What it is used for: "Oxford shirts", "Cuban collar and formal shirts". */
  usedFor: string | null
  /** Products made in it. */
  count: number
}

export interface FabricCardProps {
  fabric: FabricCardData
  /** The image `sizes` for the grid the card sits in: the width of the square swatch. */
  sizes?: string
  /** Heading level for the name (default 3). */
  headingLevel?: 2 | 3
  /** Load the swatch at once rather than when it nears the screen: the first row above the fold. */
  eager?: boolean
  className?: string
}

/** "Ahmedabad, Gujarat. 140 g per square metre", the figure and its unit on one line. */
export function fabricFacts(fabric: Pick<FabricCardData, 'origin' | 'weight'>): string {
  return fabric.weight ? `${fabric.origin}. ${keepUnits(fabric.weight)}` : fabric.origin
}

/** "1 item", "6 items" */
export function itemCount(count: number): string {
  return count === 1 ? '1 item' : `${count} items`
}

/**
 * "Shop by fabric": a photographed swatch with a pinked lower edge, named beneath, with where it
 * is made, its weight, and, while anything made in it is for sale, how many items and what they
 * are. The name is the link; its hit area covers the card.
 */
export function FabricCard({
  fabric,
  sizes = '(min-width: 1440px) 245px, (min-width: 1080px) 17vw, (min-width: 768px) 30vw, 46vw',
  headingLevel = 3,
  eager = false,
  className,
}: FabricCardProps) {
  const image = editorialImage({ src: fabric.swatchImage, width: fabric.swatchWidth, height: fabric.swatchHeight })
  const Heading = headingLevel === 2 ? 'h2' : 'h3'
  return (
    <article className={className ? `${styles.card} ${className}` : styles.card}>
      <div className={styles.swatch}>
        {/* The swatch is square and most fabric photographs are 3 : 2, so the file fetched is wider than the swatch. */}
        <Image
          src={image.src}
          width={image.width}
          height={image.height}
          alt={swatchAlt(fabric)}
          sizes={coverSizes(sizes, image)}
          loading={eager ? 'eager' : 'lazy'}
          className={styles.image}
        />
      </div>
      <div className={styles.words}>
        <Heading className={styles.name}>
          <Link href={`/fabrics/${fabric.slug}`} className={styles.link}>
            <Typeset text={fabric.name} />
          </Link>
        </Heading>
        <p className={styles.facts}>
          <Typeset text={fabricFacts(fabric)} />
        </p>
      </div>
      {/* What it is used for is shown only while something made in it is for sale. */}
      {fabric.count > 0 ? (
        <p className={styles.meta}>
          <span>{itemCount(fabric.count)}</span>
          {fabric.usedFor ? <span className={styles.usedFor}>
              <Typeset text={fabric.usedFor} />
            </span> : null}
        </p>
      ) : null}
    </article>
  )
}
