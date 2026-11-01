/**
 * Written content for the collection pages: the introduction beside each heading, the editorial
 * rows and the fittings tile. Facts (counts, prices, the model's height and size) come from the
 * catalogue; policies and the season are facts (src/lib/site/facts.ts), so `collectionWordsWith(f)`
 * builds the words from a value for each, for today's pages and for the starting content the office
 * stores (Site, Collections).
 */

import type { CollectionKind } from '@/lib/listing'
import { startingFacts, type FactValues } from '@/lib/site/facts'
import { store, type Side } from '@/theme/store'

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

/** The key of a collection's words: "women/coats-jackets", "men/new-in", "women/sale". */
export function collectionKey(side: Side, kind: CollectionKind, slug: string): string {
  return `${side}/${kind === 'category' ? slug : kind}`
}

/** The collection pages' words, with each fact's value from `f`. */
export function collectionWordsWith(f: FactValues) {
  const alterations = `Every coat includes complimentary sleeve and hem alterations within ${f.alterationDays} days.`
  const newIn = `The newest pieces for ${f.season}, added as they arrive.`
  const sale = `Pieces from this and earlier seasons at sale prices. Sale items can be returned within ${f.returnDays} days, with doorstep pickup, like everything we sell.`
  return {
    /** Introductions that say more than the catalogue's one-line category description. */
    introductions: {
      'women/new-in': newIn,
      'men/new-in': newIn,
      'women/sale': sale,
      'men/sale': sale,
      'women/coats-jackets': `Overcoats and trench coats in wool and cotton, cut and sewn in Portugal. Cotton is light enough for a mild winter; wool is warmer, for the north or for travel. ${alterations}`,
      'men/coats-jackets': `Overcoats in Tyrolean loden, cut and sewn in Portugal. Loden sheds light rain and wind, so it suits the north in winter and travel. ${alterations}`,
    } as Record<string, string>,
    lookRows: [
      {
        side: 'women',
        slug: 'coats-jackets',
        eyebrow: f.season,
        title: 'Layered for evening',
        caption: 'The Bias Slip under the Ecru Trench.',
        productSlugs: ['the-ecru-trench', 'the-bias-slip'],
        image: {
          src: '/images/editorial/layered-for-evening.jpg',
          alt: 'A woman in a sage silk slip with an ecru cotton trench coat slipped off her shoulders, standing beside budding branches',
        },
      },
    ] as LookRow[],
    /** The fittings tile that fills a short last row, the size of a card. */
    fittingsTile: {
      eyebrow: 'Fittings at the atelier',
      title: `Complimentary sleeve and hem alterations within ${f.alterationDays} days`,
      text: `In person at our ${f.atelierCity} atelier, or by video from anywhere in India.`,
      link: { label: 'Book a fitting', href: store.announcement.link.href as string },
      image: {
        src: '/images/editorial/atelier-tools.jpg',
        alt: 'Hands pinning a paper pattern to black fabric, beside gold tailor’s shears, a tape measure, a box of pins and a tray of pins',
      },
    },
    /** Collections where the fittings tile is not relevant (gloves and bags are not altered). */
    fittingsTileHiddenIn: ['women/accessories', 'men/accessories'],
  }
}

/** The collection pages' words; the shop builds them with the live facts (`collectionWordsWith(await getFacts())`). */
export type CollectionWords = ReturnType<typeof collectionWordsWith>

const words = collectionWordsWith(startingFacts)

export const LOOK_ROWS: LookRow[] = words.lookRows

export const FITTINGS_TILE = words.fittingsTile

/** The paragraph beside the collection's heading (`from`: the words with the live facts; the starting ones by default). */
export function collectionIntroduction(side: Side, kind: CollectionKind, slug: string, description: string | null, from: CollectionWords = words): string | null {
  return from.introductions[collectionKey(side, kind, slug)] ?? description
}

/** A one-sentence description for search results and link previews (at most 160 characters), with the store's name now. */
export function collectionDescription(intro: string | null, title: string, storeName: string): string {
  const firstSentence = intro?.split(/(?<=\.)\s/)[0]?.trim()
  const text = firstSentence && firstSentence.length >= 30 ? firstSentence : `${title} from ${storeName}, with complimentary delivery and returns across India.`
  return text.length <= 160 ? text : `${text.slice(0, 157).trimEnd()}…`
}

export function lookRowFor(side: Side, kind: CollectionKind, slug: string, from: CollectionWords = words): LookRow | null {
  if (kind !== 'category') return null
  return from.lookRows.find((row) => row.side === side && row.slug === slug) ?? null
}

/** Whether the fittings tile shows in a collection (gloves and bags are not altered). */
export function showsFittingsTile(kind: CollectionKind, slug: string, side?: Side): boolean {
  if (kind !== 'category') return true
  return !words.fittingsTileHiddenIn.some((key) => (side ? key === collectionKey(side, kind, slug) : key.endsWith(`/${slug}`)))
}
