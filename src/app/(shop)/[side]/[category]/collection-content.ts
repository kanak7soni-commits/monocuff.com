/**
 * Written content for the collection pages: the introduction beside each heading, the editorial
 * rows and the fittings tile. Facts (counts, prices, policies, the model's height and size) come
 * from the catalogue and src/theme/store.ts, never from here.
 */

import type { CollectionKind } from '@/lib/listing'
import { store, type Side } from '@/theme/store'

const alterations = `Every coat includes complimentary sleeve and hem alterations within ${store.policies.alterationDays} days.`

/** Introductions that say more than the catalogue's one-line category description. */
const INTRODUCTIONS: Record<string, string> = {
  'women/coats-jackets': `Overcoats and trench coats in wool and cotton, cut and sewn in Portugal. Cotton is light enough for a mild winter; wool is warmer, for the north or for travel. ${alterations}`,
  'men/coats-jackets': `Overcoats in Tyrolean loden, cut and sewn in Portugal. Loden sheds light rain and wind, so it suits the north in winter and travel. ${alterations}`,
}

/** The paragraph beside the collection's heading. */
export function collectionIntroduction(side: Side, kind: CollectionKind, slug: string, description: string | null): string | null {
  if (kind === 'new-in') return `The newest pieces for ${store.season}, added as they arrive.`
  if (kind === 'sale') {
    return `Pieces from this and earlier seasons at sale prices. Sale items can be returned within ${store.policies.returnDays} days, with doorstep pickup, like everything we sell.`
  }
  return INTRODUCTIONS[`${side}/${slug}`] ?? description
}

/** A one-sentence description for search results and link previews (at most 160 characters). */
export function collectionDescription(intro: string | null, title: string): string {
  const firstSentence = intro?.split(/(?<=\.)\s/)[0]?.trim()
  const text = firstSentence && firstSentence.length >= 30 ? firstSentence : `${title} from ${store.name}, with complimentary delivery and returns across India.`
  return text.length <= 160 ? text : `${text.slice(0, 157).trimEnd()}…`
}

/**
 * A full-width "shop the look" row inside a collection's grid, after the first full row of
 * products. The pieces, their names and prices come from the catalogue.
 */
export interface LookRow {
  /** Which collection shows it. */
  side: Side
  slug: string
  /** Small line above the heading: the live season. */
  eyebrow: string
  title: string
  /** What the photograph shows, in words. The model's height and size are added from the catalogue. */
  caption: string
  /** The pieces in the photograph, in the order listed. */
  productSlugs: string[]
  image: { src: string; alt: string }
}

export const LOOK_ROWS: LookRow[] = [
  {
    side: 'women',
    slug: 'coats-jackets',
    eyebrow: store.season,
    title: 'Layered for evening',
    caption: 'The Bias Slip under the Ecru Trench.',
    productSlugs: ['the-ecru-trench', 'the-bias-slip'],
    image: {
      src: '/images/editorial/layered-for-evening.jpg',
      alt: 'A woman in a sage silk slip with an ecru cotton trench coat slipped off her shoulders, standing beside budding branches',
    },
  },
]

export function lookRowFor(side: Side, kind: CollectionKind, slug: string): LookRow | null {
  if (kind !== 'category') return null
  return LOOK_ROWS.find((row) => row.side === side && row.slug === slug) ?? null
}

/** The fittings tile that fills a short last row, the size of a card. */
export const FITTINGS_TILE = {
  eyebrow: 'Fittings at the atelier',
  title: `Complimentary sleeve and hem alterations within ${store.policies.alterationDays} days`,
  text: `In person at our ${store.atelier.city} atelier, or by video from anywhere in India.`,
  link: { label: 'Book a fitting', href: store.announcement.link.href },
  image: {
    src: '/images/editorial/atelier-tools.jpg',
    alt: 'Hands pinning a paper pattern to black fabric, beside gold tailor’s shears, a tape measure, a box of pins and a tray of pins',
  },
} as const

/** Collections where the fittings tile is not relevant (gloves and bags are not altered). */
export function showsFittingsTile(kind: CollectionKind, slug: string): boolean {
  return !(kind === 'category' && slug === 'accessories')
}
