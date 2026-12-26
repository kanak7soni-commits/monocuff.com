import Image from 'next/image'
import Link from 'next/link'
import { readTimeLabel } from '@/content/text'
import type { Figure, JournalStory } from '@/content/types'
import { coverSizes, cropStyle, editorialImage } from '@/lib/images'
import type { Side } from '@/theme/store'
import { Typeset } from '@/ui/Typeset'
import styles from './StoryCard.module.css'

export interface StoryCardProps {
  story: Pick<JournalStory, 'href' | 'title' | 'category' | 'side' | 'readMinutes' | 'hero' | 'teaser' | 'standfirst'>
  /**
   * `lead`: the large 3 : 2 story of a band (home, journal). `row`: a 136 px portrait beside the
   * title, in a list. `tile`: a portrait above the title, in a grid or as "Read next".
   */
  variant?: 'lead' | 'row' | 'tile'
  /** The side the page is for: a story from the other side is introduced as "Men's journal". */
  side?: Side
  /** The line above the title; defaults to `storyKicker(story, side)`. */
  kicker?: string
  /** Heading level for the title (default 3). */
  headingLevel?: 2 | 3
  /** Load the photograph at once (only for the largest image above the fold). */
  preload?: boolean
  /**
   * The width of the photograph's frame in the layout, as an image `sizes` value, where it differs
   * from the variant's usual place (the story page's "Read next" tile). The photograph fills the
   * frame, so a landscape picture in a portrait frame is fetched wider than the frame.
   */
  sizes?: string
  /**
   * The frame's shape (width over height) for each entry of `sizes`, where the layout changes it
   * with the width of the screen (the journal index's tiles, `journalGrid`); the variant's own
   * shape otherwise.
   */
  frames?: readonly number[]
  /** Show the story's italic standfirst under the title. */
  standfirst?: boolean
  className?: string
}

/**
 * "Men’s journal", "Women’s journal", or the category for a story written for both. While the shop
 * sells one side (`only`), the category always: the side's name only told the sides apart
 * (spec/SIDES.md §3, §11.1).
 */
export function journalLabel(story: Pick<JournalStory, 'category' | 'side'>, only: Side | null = null): string {
  if (only) return story.category
  if (story.side === 'men') return 'Men’s journal'
  if (story.side === 'women') return 'Women’s journal'
  return story.category
}

/**
 * The line above a story's title: its category ("Fit", "Care"), or "Men's journal" and
 * "Women's journal" for a story written for the other side, as on the Home board.
 */
export function storyKicker(story: Pick<JournalStory, 'category' | 'side'>, side?: Side, only: Side | null = null): string {
  if (only) return story.category
  if (side && story.side !== 'both' && story.side !== side) return story.side === 'men' ? 'Men’s journal' : 'Women’s journal'
  return story.category
}

/* The frame of each variant: its width in the layout (the journal index for tiles) and its shape. */
const SIZES = {
  lead: '(min-width: 1440px) 790px, (min-width: 1080px) 56vw, 92vw',
  row: '(min-width: 768px) 136px, 104px',
  tile: '(min-width: 1440px) 310px, (min-width: 1080px) 22vw, 44vw',
} as const

const FRAME = { lead: 3 / 2, row: 4 / 5, tile: 4 / 5 } as const

/**
 * A journal story as a card: the photograph, the category, the title in the house face and the
 * reading time. The title is the link and its hit area covers the whole card, so the photograph
 * keeps its own description.
 */
export function StoryCard({
  story,
  variant = 'tile',
  side,
  kicker,
  headingLevel = 3,
  preload = false,
  standfirst = false,
  sizes,
  frames,
  className,
}: StoryCardProps) {
  const figure: Figure = story.teaser ?? story.hero
  const image = editorialImage(figure)
  const Heading = headingLevel === 2 ? 'h2' : 'h3'
  return (
    <article className={[styles.card, styles[variant], className].filter(Boolean).join(' ')}>
      <div className={styles.media}>
        <Image
          src={image.src}
          width={image.width}
          height={image.height}
          alt={figure.alt}
          sizes={coverSizes(sizes ?? SIZES[variant], image, frames ?? FRAME[variant])}
          style={cropStyle(figure)}
          className={styles.image}
          preload={preload}
          fetchPriority={preload ? 'high' : undefined}
        />
      </div>
      <div className={styles.text}>
        <p className={styles.kicker}>
          <Typeset text={kicker ?? storyKicker(story, side)} />
        </p>
        <Heading className={styles.title}>
          <Link href={story.href} className={styles.link}>
            <Typeset text={story.title} />
          </Link>
        </Heading>
        {standfirst ? (
          <p className={styles.standfirst}>
            <Typeset text={story.standfirst} />
          </p>
        ) : null}
        <p className={styles.meta}>{readTimeLabel(story.readMinutes)}</p>
      </div>
    </article>
  )
}
