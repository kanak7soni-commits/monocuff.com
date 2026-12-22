/**
 * What a change to a category, a collection or a fabric changed, as its History says it: each name or
 * words "from … to …" (the audit entry's `changed`, field by field), so an earlier one can be put
 * back. Pure.
 */

/** What each field is called on its screen. Those not here (what a category gives new products) are named without their values. */
const WORD_LABELS: Record<string, string> = {
  name: 'Name',
  inSentence: 'In a sentence',
  description: 'Description',
  searchWords: 'Search words',
  itemName: 'One item is called',
  origin: 'Origin',
  weight: 'Weight',
  usedFor: 'Used for',
  searchTitle: 'Title for search engines',
  searchDescription: 'Description for search engines',
}
const OTHER_LABELS: Record<string, string> = { newProduct: 'New products', knitted: 'Knitted fabric', swatchImage: 'Swatch photograph', swatchAlt: 'Swatch description', oneSide: 'Replacement text' }

export interface WordChange {
  field: string
  label: string
  from: string | null
  to: string | null
}

/** The words an entry changed, and the names of what else it did. Entries made before the values were kept name nothing. */
export function wordChanges(detail: unknown): { words: WordChange[]; others: string[] } {
  const changed = (detail as { changed?: unknown } | null)?.changed
  if (!changed || typeof changed !== 'object' || Array.isArray(changed)) return { words: [], others: [] }
  const words: WordChange[] = []
  const others: string[] = []
  const text = (value: unknown) => (typeof value === 'string' && value ? value : null)
  for (const [field, value] of Object.entries(changed)) {
    const { from, to } = (value ?? {}) as { from?: unknown; to?: unknown }
    if (WORD_LABELS[field]) words.push({ field, label: WORD_LABELS[field], from: text(from), to: text(to) })
    else if (OTHER_LABELS[field]) others.push(OTHER_LABELS[field])
  }
  return { words, others }
}

/** `next` with one field as an earlier entry had it, or null when the entry did not change that field. */
export function withWordBack<T extends object>(next: T, detail: unknown, field: string): T | null {
  const change = wordChanges(detail).words.find((word) => word.field === field)
  return change && field in next ? { ...next, [field]: change.from ?? '' } : null
}
