/**
 * The starting content of the collection pages (the office's Site, Collections edits the live words,
 * stored as the document `collections`): the introduction beside each heading, the editorial
 * rows and the words of an empty collection. Facts (counts, prices, the model's
 * height and size) come from the catalogue; policies and the season are facts
 * (src/lib/site/facts.ts), so `collectionWordsWith(f)` builds the words from a value for each, for
 * the starting content the office stores. The helpers below read the words the shop is given (the
 * published document, or a draft in the staff preview).
 */

import type { CollectionKind } from '@/lib/listing'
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

/** The words of an empty category, around its name in lower case: "We have no" linen shirts "in the shop yet." */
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

/** The key of a collection's words: "men/oxford-shirts", "men/new-in", "men/sale". */
export function collectionKey(side: Side, kind: CollectionKind, slug: string): string {
  return `${side}/${kind === 'category' ? slug : kind}`
}

/**
 * The collection pages' words, with each fact's value from `f`. Each introduction says what the
 * shirts in the collection are made of, how they are cut and which size to take, from the catalogue
 * (src/server/data/catalogue.ts: the cloths, collars, hems and fit lines), and names only cloths a
 * shirt in it is made of.
 */
export function collectionWordsWith(f: FactValues) {
  return {
    /** The paragraph beside each collection's heading (a collection without one shows its category's description). */
    introductions: {
      'men/oxford-shirts':
        'Button-down shirts in Oxford cotton, plain or with a fine stripe woven into the cloth. Thick enough to wear without a vest, and softer with every wash. A regular fit: take your usual size.',
      'men/linen-shirts':
        'Shirts in cotton-linen, 55 parts linen to 45 of cotton, so they breathe like linen and crease a little less. A spread collar or a band collar, for the hottest and most humid days. A regular fit: take your usual size.',
      'men/cuban-collar-shirts':
        'Half-sleeved shirts in light cotton poplin, with an open Cuban collar and a straight hem cut to be worn untucked. A relaxed, boxy fit: take your usual size, or one down for a closer fit.',
      'men/formal-shirts':
        'Shirts in smooth two-ply cotton poplin with a spread collar, plain or with a fine pinstripe, for the office and for occasions. They iron crisp and stay cool through a working day. A regular fit: take your usual size.',
      'men/denim-shirts':
        'Indigo denim and lighter chambray, both cotton. Denim fades where you wear it, at the collar, the cuffs and the seams; chambray is softer and cooler, and fades more gently. A regular fit: take your usual size.',
      'men/new-in': `The newest shirts for ${f.season}, added as they arrive.`,
      'men/sale': `Shirts from this and earlier seasons at sale prices. The “was” price beside each is the lowest we offered it at in the 30 days before the reduction. A sale shirt can be returned within ${f.returnDays} days, collected from your door, like every shirt we sell.`,
    } as Record<string, string>,
    lookRows: [
      {
        side: 'men',
        slug: 'denim-shirts',
        eyebrow: f.season,
        title: 'Denim, dark and light',
        caption: 'The Denim Shirt in indigo, with the lighter Chambray Shirt.',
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
      title: 'Nothing here at the moment',
      // The shop sells men only (STITCHFORD.md §3) and, with one side open, reads categoryOneSide;
      // the office writes the men's sentence to both, so they start the same. The women's words
      // are dormant and neutral.
      category: {
        women: { before: 'We have no', after: 'in the shop yet.' },
        men: { before: 'We have no', after: 'in the shop yet.' },
      },
      categoryOneSide: {
        women: { before: 'We have no', after: 'in the shop yet.' },
        men: { before: 'We have no', after: 'in the shop yet.' },
      },
      newIn: 'New shirts appear here as they arrive.',
      saleTitle: 'The sale is not on at the moment',
      sale: 'Sale shirts appear here when a sale begins.',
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

/** An empty category's sentence for its name: "We have no linen shirts in the shop yet."; "&" reads "or". */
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
