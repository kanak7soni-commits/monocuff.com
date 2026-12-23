/** Wording for looks and stories, shared by the server pages and the "Shop the look" panel. */

const COUNT_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']

/** "The Denim Shirt" → "the Denim Shirt" inside a sentence. */
export function inSentence(name: string): string {
  return name.startsWith('The ') ? `the ${name.slice(4)}` : name
}

/** "The Linen Shirt, the Denim Shirt and the Chambray Shirt" */
export function pieceList(names: readonly string[]): string {
  const words = names.map((n, i) => (i === 0 ? n : inSentence(n)))
  if (words.length < 2) return words.join('')
  return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`
}

/** "Add to bag", "Add both to bag", "Add all three to bag", "Add the Denim Shirt to bag". */
export function addAllLabel(pending: readonly { name: string }[], total: number): string {
  if (pending.length === 0) return 'Add to bag'
  if (pending.length === 1) return total === 1 ? 'Add to bag' : `Add ${inSentence(pending[0]!.name)} to bag`
  if (pending.length === 2) return 'Add both to bag'
  return `Add all ${COUNT_WORDS[pending.length] ?? pending.length} to bag`
}

/** "Shop both", "Shop all three", "Shop all 12": the button of a look or a story, before its total. */
export function shopAllLabel(count: number): string {
  if (count === 2) return 'Shop both'
  return `Shop all ${COUNT_WORDS[count] ?? count}`
}
