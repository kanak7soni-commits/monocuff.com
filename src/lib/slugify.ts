/** What the two rules below share: "Écru & sand" → "ecru  and  sand". */
const plain = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')

/** "Brown check" → "brown-check". */
export function slugify(text: string): string {
  return plain(text)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** The longest name an address holds in `?colour=` or `?fabric=`. */
export const LONGEST_ADDRESS_WORD = 100

/**
 * A name as `?colour=` and `?fabric=` hold it: as `slugify` has it, keeping the letters of every script, so that
 * "गुलाबी" and "नीला" are two colours. Empty for a name without a letter or a figure.
 */
export function addressWord(name: string): string {
  return plain(name)
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .slice(0, LONGEST_ADDRESS_WORD)
    .replace(/^-+|-+$/g, '')
}
