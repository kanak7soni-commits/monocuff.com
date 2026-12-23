import { withoutAccents } from './slugify'

/** How a search is read word by word: against the names of categories and fabrics (the dialog and the results page), and for a T-shirt. */

/** What was typed into a search, as it is looked up: in one line, no longer than anybody types, and without the null character, which the database refuses. */
export const typedSearch = (typed: unknown): string => (typeof typed === 'string' ? typed.replaceAll('\0', '').replace(/\s+/g, ' ').trim().slice(0, 80) : '')

/**
 * The ways customers write a T-shirt (STITCHFORD.md §4.6): "T-shirt", "t shirt", "tshirt", "tee", "tee shirt". Read
 * word by word, "t shirt" is only "shirt", which every shirt is, so each of them counts as one word.
 */
const T_SHIRT = /\b(?:(?:t|tee)[\s\u2010-\u2015-]?shirt|tee)(s?)\b/giu

/** The query with a T-shirt written as the shop writes it, which finds T-shirts and only them: "mens tee" → "mens T-shirt". */
export const withTShirts = (query: string): string => query.replace(T_SHIRT, 'T-shirt$1')

const wordsOf = (text: string): string[] =>
  withoutAccents(text)
    .replace(T_SHIRT, 'tshirt$1')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)

/** The words of a search worth matching: two letters or more, lower case, without accents. */
export function searchWords(query: string): string[] {
  return wordsOf(query).filter((word) => word.length >= 2)
}

/**
 * A line of text cut where it holds the words of a search (`searchWords`) of three letters or more, to mark them: every
 * second piece is one, with the accents the text has ("in ", "Écru", " linen").
 */
export function searchedWords(text: string, words: readonly string[]): string[] {
  const long = words.filter((word) => word.length >= 3)
  if (!long.length) return [text]
  // With the accents apart (NFD), each letter of a word may be followed by its own.
  const pattern = long.map((word) => [...word].map((letter) => `${letter}[\\u0300-\\u036f]*`).join('')).join('|')
  return text.normalize('NFD').split(new RegExp(`(${pattern})`, 'giu')).map((piece) => piece.normalize('NFC'))
}

/**
 * True when every word of the search starts a word of the text, allowing a plural: "shirt" and
 * "shirts" both match "Men’s linen shirts"; "lin" matches "Linen shirts". "Tee" matches "T-shirts" alone.
 */
export function matchesSearch(text: string, query: string): boolean {
  const words = searchWords(query)
  if (!words.length) return false
  const targets = wordsOf(text)
  return words.every((word) => {
    const stem = word.length > 3 ? word.replace(/e?s$/, '') : word
    return targets.some((target) => target.startsWith(stem))
  })
}

/** A word as two of them are compared: "stripe", "stripes" and "striped" are one, as are "blue" and "blues". */
const rootOf = (word: string): string => (word.length > 3 ? word.replace(/(?:e?s|e?d|e)$/, '') : word)

/**
 * The colour a search asks for ("white shirt", "navy stripes"), among a product's colours in their order: the one whose
 * name and family hold the most of its words, one in stock before one sold out. The last word may still be being typed
 * ("whi"). Null when the search names none of them.
 */
export function colourInSearch(colours: readonly { id: number; name: string; family: string | null; inStock: boolean }[], query: string): number | null {
  const words = searchWords(query)
  const held = colours.map(({ id, name, family, inStock }) => {
    const said = wordsOf(`${name} ${family ?? ''}`)
    const names = (word: string, index: number) =>
      said.some((target) => rootOf(target) === rootOf(word) || (index === words.length - 1 && word.length >= 3 && target.startsWith(word)))
    return { id, inStock, words: words.filter(names).length }
  })
  const most = Math.max(0, ...held.map((colour) => colour.words))
  if (most === 0) return null
  const named = held.filter((colour) => colour.words === most)
  return (named.find((colour) => colour.inStock) ?? named[0]!).id
}
