/**
 * The starting content of the collection pages (the office's Site, Collections edits the live words,
 * stored as the document `collections`): the introduction beside each heading, the editorial
 * rows and the words of an empty collection. Facts (counts, prices, the model's
 * height and size) come from the catalogue; policies and the season are facts
 * (src/lib/site/facts.ts), so `collectionWordsWith(f)` builds the words from a value for each, for
 * the starting content the office stores. The helpers below read the words the shop is given (the
 * published document, or a draft in the staff preview).
 */

import { nameInSentence, type CollectionKind } from '@/lib/listing'
import { startingFacts, type FactValues } from '@/lib/site/facts'
import { oneSide, type ShopScope } from '@/lib/sides'
import type { Side } from '@/theme/store'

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

/** The words of an empty category, around its name as a sentence has it: "There are currently no" linen shirts "available." */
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
  /** The same while the shop sells only that side (spec/SIDES.md §6): "There are currently no linen shirts available." */
  categoryOneSide: Record<Side, EmptySentence>
  newIn: string
  saleTitle: string
  sale: string
}

/** The key of a collection's words: "men/oxford-shirts", "men/new-in", "men/sale". */
export function collectionKey(side: Side, kind: CollectionKind, slug: string): string {
  return `${side}/${kind === 'category' ? slug : kind}`
}

/**
 * The collection pages' words, with each fact's value from `f`. Each shirt type's introduction says
 * what its shirts are made of, what they are for and how they fit, in one or two sentences
 * (design/brand/voice.md), from the catalogue (src/server/data/catalogue.ts: the fabrics, collars,
 * hems and fit lines), and names only fabrics a shirt in it is made of. New in and Sale can hold
 * any product, so their words name none.
 */
export function collectionWordsWith(f: FactValues) {
  return {
    /** The paragraph beside each collection's heading (a collection without one shows its category's description). */
    introductions: {
      'men/oxford-shirts':
        'Button-down shirts in soft, breathable Oxford cotton, in classic solids and fine woven stripes. A versatile choice for work and weekends, in a regular fit.',
      'men/linen-shirts':
        'Lightweight shirts in a breathable cotton-linen blend, made for warm and humid days. Available with a classic spread collar or a neat band collar, in a regular fit.',
      'men/cuban-collar-shirts':
        'Half-sleeve shirts in smooth, lightweight cotton poplin, with an open Cuban collar and a straight hem. The relaxed, boxy fit is designed to be worn untucked, at the weekend or on holiday.',
      'men/formal-shirts':
        'Formal shirts in smooth, crisp cotton poplin with a spread collar, for the office and special occasions. Choose solid colours or a fine pinstripe, in a regular fit.',
      'men/denim-shirts':
        'Casual shirts in lightweight cotton denim and soft, breathable chambray. Wear them on their own or over a T-shirt, in a regular fit that is easy to layer.',
      'men/t-shirts':
        'Crew-neck T-shirts in soft, breathable cotton jersey, in plain colours and knitted stripes. Choose a regular fit for every day, or a relaxed fit in a heavier fabric.',
      'men/new-in': `Explore our new arrivals for ${f.season}, the latest additions to our menswear range.`,
      'men/sale': `Shop items from this and earlier seasons at sale prices, with free returns within ${f.returnDays} days and doorstep pickup. The “was” price is the item’s lowest price in the 30 days before the reduction.`,
    } as Record<string, string>,
    lookRows: [
      {
        side: 'men',
        slug: 'denim-shirts',
        eyebrow: f.season,
        title: 'Denim and chambray',
        caption: 'The Denim Shirt in indigo.',
        productSlugs: ['the-denim-shirt', 'the-chambray-shirt'],
        // The collar close up rather than the front: the front is the first card just above, and the
        // row's wide frame would crop its collar off.
        image: {
          src: '/images/products/the-denim-shirt/indigo-collar.jpg',
          alt: 'The button-down collar of the Denim Shirt in indigo, close up',
        },
      },
    ] as LookRow[],
    /** What an empty collection says. */
    empty: {
      title: 'No products available',
      // The shop sells men only (STITCHFORD.md §3) and, with one side open, reads categoryOneSide;
      // the office writes the men's sentence to both, so they start the same. The women's words
      // are dormant and neutral.
      category: {
        women: { before: 'There are currently no', after: 'available. Please check back soon, or explore our other collections.' },
        men: { before: 'There are currently no', after: 'available. Please check back soon, or explore our other collections.' },
      },
      categoryOneSide: {
        women: { before: 'There are currently no', after: 'available. Please check back soon, or explore our other collections.' },
        men: { before: 'There are currently no', after: 'available. Please check back soon, or explore our other collections.' },
      },
      newIn: 'There are currently no new arrivals. Please check back soon, or explore our other collections.',
      saleTitle: 'No sale items available',
      sale: 'There are currently no items on sale. Please check back soon, or explore our other collections.',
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

/** The paragraph beside the collection's heading (`from`: the words with the live facts; the starting ones by default). */
export function collectionIntroduction(side: Side, kind: CollectionKind, slug: string, description: string | null, from: CollectionWords = words): string | null {
  return from.introductions[collectionKey(side, kind, slug)] ?? description
}

/** A one-sentence description for search results and link previews (at most 160 characters), with the store's name now. */
export function collectionDescription(intro: string | null, title: string, storeName: string): string {
  const firstSentence = intro?.split(/(?<=\.)\s/)[0]?.trim()
  // Delivery is free only from an amount (STITCHFORD.md §5), so the fallback promises the free returns alone.
  const text = firstSentence && firstSentence.length >= 30 ? firstSentence : `${title} from ${storeName}, with free returns across India.`
  return text.length <= 160 ? text : `${text.slice(0, 157).trimEnd()}…`
}

/** The collection's "shop the look" row, if it has one (a category, New in or Sale). */
export function lookRowFor(side: Side, kind: CollectionKind, slug: string, from: CollectionWords = words): LookRow | null {
  const at = kind === 'category' ? slug : kind
  return from.lookRows.find((row) => row.side === side && row.slug === at) ?? null
}

/** The empty-collection words to use: the document's, or the starting ones for a document stored before they were editable. */
export function emptyWordsOf(from: CollectionWords): EmptyWords {
  return from.empty ?? words.empty
}

/** The words with their empty-collection words filled in (the starting ones for a value stored before they were editable). */
export function withEmptyWords<T extends CollectionWords>(from: T): T & { empty: EmptyWords } {
  return { ...from, empty: emptyWordsOf(from) }
}

/** An empty category's sentence for its name: "There are currently no linen shirts available."; names of places keep their capital ("Oxford shirts"), and "&" reads "or". */
export function emptySentence(sentence: EmptySentence, name: string): string {
  const noun = nameInSentence(name).replace(' & ', ' or ')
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
