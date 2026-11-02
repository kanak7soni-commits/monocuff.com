/**
 * The starting content of the collection pages (the office's Site, Collections edits the live words,
 * stored as the document `collections`): the introduction beside each heading, the editorial
 * rows, the fittings tile and the words of an empty collection. Facts (counts, prices, the model's
 * height and size) come from the catalogue; policies and the season are facts
 * (src/lib/site/facts.ts), so `collectionWordsWith(f)` builds the words from a value for each, for
 * the starting content the office stores. The helpers below read the words the shop is given (the
 * published document, or a draft in the staff preview).
 */

import type { CollectionKind } from '@/lib/listing'
import { startingFacts, type FactValues } from '@/lib/site/facts'
import { oneSide, type ShopScope } from '@/lib/sides'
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
  /** A built-in photograph, or one from the library with its size. */
  image: { src: string; alt: string; width?: number; height?: number }
}

/** The tile that fills a short last row of a collection, the size of a card. */
export interface FittingsTileWords {
  eyebrow: string
  title: string
  text: string
  link: { label: string; href: string }
  /** A built-in photograph, or one from the library with its size. */
  image: { src: string; alt: string; width?: number; height?: number }
}

/** The words of an empty category, around its name in lower case: "We have no" tailoring "for men in the shop yet." */
export interface EmptySentence {
  before: string
  after: string
}

/** What an empty collection says (a new category, New in between arrivals, the Sale between seasons). */
export interface EmptyWords {
  /** The heading of an empty category or New in. */
  title: string
  /** An empty category's sentence, by side, while the shop sells both. */
  category: Record<Side, EmptySentence>
  /** The same while the shop sells only that side (spec/SIDES.md §6): "We have no tailoring in the shop yet." */
  categoryOneSide: Record<Side, EmptySentence>
  newIn: string
  saleTitle: string
  sale: string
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
      link: { label: 'Book a fitting', href: store.announcement.link.href },
      image: {
        src: '/images/editorial/atelier-tools.jpg',
        alt: 'Hands pinning a paper pattern to black fabric, beside gold tailor’s shears, a tape measure, a box of pins and a tray of pins',
      },
    } as FittingsTileWords,
    /** Collections where the fittings tile is not relevant (gloves and bags are not altered). */
    fittingsTileHiddenIn: ['women/accessories', 'men/accessories'],
    /** What an empty collection says. */
    empty: {
      title: 'Nothing here at the moment',
      category: {
        women: { before: 'We have no', after: 'for women in the shop yet.' },
        men: { before: 'We have no', after: 'for men in the shop yet.' },
      },
      categoryOneSide: {
        women: { before: 'We have no', after: 'in the shop yet.' },
        men: { before: 'We have no', after: 'in the shop yet.' },
      },
      newIn: 'New pieces appear here as they arrive.',
      saleTitle: 'The sale is not on at the moment',
      sale: 'Sale items appear here when a sale begins.',
    } as EmptyWords,
  }
}

/**
 * The collection pages' words as the shop reads them (`getDocument('collections')`, facts filled
 * in). A document stored before the empty-collection words were editable has none: the starting
 * words stand in (`emptyWordsOf`).
 */
export type CollectionWords = Omit<ReturnType<typeof collectionWordsWith>, 'empty'> & { empty?: EmptyWords }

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

/** The collection's "shop the look" row, if it has one (a category, New in or Sale). */
export function lookRowFor(side: Side, kind: CollectionKind, slug: string, from: CollectionWords = words): LookRow | null {
  const at = kind === 'category' ? slug : kind
  return from.lookRows.find((row) => row.side === side && row.slug === at) ?? null
}

/** Whether the fittings tile shows in a collection (gloves and bags are not altered). */
export function showsFittingsTile(kind: CollectionKind, slug: string, side?: Side, from: CollectionWords = words): boolean {
  const at = kind === 'category' ? slug : kind
  return !from.fittingsTileHiddenIn.some((key) => (side ? key === `${side}/${at}` : key.endsWith(`/${at}`)))
}

/** The empty-collection words to use: the document's, or the starting ones for a document stored before they were editable. */
export function emptyWordsOf(from: CollectionWords): EmptyWords {
  return from.empty ?? words.empty
}

/** The words with their empty-collection words filled in (the starting ones for a value stored before they were editable). */
export function withEmptyWords<T extends CollectionWords>(from: T): T & { empty: EmptyWords } {
  return { ...from, empty: emptyWordsOf(from) }
}

/** An empty category's sentence for its name: "We have no tailoring for men in the shop yet."; "&" reads "or". */
export function emptySentence(sentence: EmptySentence, name: string): string {
  const noun = name.toLowerCase().replace(' & ', ' or ')
  // Words after the name that start with a full stop or comma follow it without a space ("tailoring.").
  return [sentence.before, noun, sentence.after]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+([.,;:])/g, '$1')
}

/**
 * What an empty collection says: its heading and sentence. A category's sentence names it, in the
 * one-side words while the shop sells only its side (spec/SIDES.md §6); New in and the Sale have
 * their own.
 */
export function emptyCollection(collection: { side: Side; kind: CollectionKind; name: string }, from: CollectionWords, scope: ShopScope): { title: string; text: string } {
  const empty = emptyWordsOf(from)
  if (collection.kind === 'sale') return { title: empty.saleTitle, text: empty.sale }
  if (collection.kind === 'new-in') return { title: empty.title, text: empty.newIn }
  const sentence = oneSide(empty.category[collection.side], { [collection.side]: empty.categoryOneSide[collection.side] }, scope.state)
  return { title: empty.title, text: emptySentence(sentence, collection.name) }
}
