/** How a search is read word by word: against the names of categories and fabrics (the dialog and the results page), and for a T-shirt. */

/**
 * The ways customers write a T-shirt (STITCHFORD.md §4.6): "T-shirt", "t shirt", "tshirt", "tee", "tee shirt". Read
 * word by word, "t shirt" is only "shirt", which every shirt is, so each of them counts as one word.
 */
const T_SHIRT = /\b(?:(?:t|tee)[\s\u2010-\u2015-]?shirt|tee)(s?)\b/giu

/** The query with a T-shirt written as the shop writes it, which finds T-shirts and only them: "mens tee" → "mens T-shirt". */
export const withTShirts = (query: string): string => query.replace(T_SHIRT, 'T-shirt$1')

const wordsOf = (text: string): string[] =>
  text
    .replace(T_SHIRT, 'tshirt$1')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)

/** The words of a search worth matching: two letters or more, lower case. */
export function searchWords(query: string): string[] {
  return wordsOf(query).filter((word) => word.length >= 2)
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
