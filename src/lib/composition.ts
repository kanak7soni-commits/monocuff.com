/**
 * What a product says it is made of. Composition is the declared fibre content ("98% cotton, 2%
 * elastane, 140 g per square metre"); Fabric details, which may be left blank, is the fuller line
 * with the weave, origin and weight. The care label takes its fibres from Composition alone, and a
 * Fabric details that names other percentages is not saved (`compositionProblem`), so a corrected
 * Composition always reaches customers. Pure, shared by the shop, the office's form and its checks.
 */

/** A part of a fabric in a text: "98% cotton". `fibre` is as typed, up to the next detail. */
export interface FibrePart {
  percent: number
  fibre: string
}

/** The fibres a composition usually names, each with its other names and trade names, so that "2% Lycra" agrees with "2% elastane". */
const FIBRES: readonly (readonly string[])[] = [
  ['cotton', 'supima', 'pima', 'giza'],
  ['linen', 'flax'],
  ['wool', 'lambswool', 'merino'],
  ['cashmere', 'pashmina'],
  ['silk'],
  ['hemp'],
  ['ramie'],
  ['jute'],
  ['mohair'],
  ['alpaca'],
  ['viscose', 'rayon'],
  ['modal'],
  ['lyocell', 'tencel'],
  ['bamboo'],
  ['polyester'],
  ['polyamide', 'nylon'],
  ['elastane', 'spandex', 'lycra'],
  ['acrylic'],
]

const PERCENT = /(\d{1,3}(?:\.\d+)?)\s*(?:%|per\s?cent\b)/gi
/** Where the name of a fibre ends: punctuation, a joining word ("and", "woven in") or a weight. */
const DETAIL = /[,;:.()/+&|\n–—·•]|\s-\s|(?:^|\s)(?:and|with|in|from|at|by|for|woven|knitted|made|dyed)(?=\s|$)|\d+(?:\.\d+)?\s*(?:g|gm|gms|gsm|grams?|oz)\b/i
/** A percentage that is not of a fibre: "up to 3% shrinkage", "2% stretch", "of which 50% is recycled". */
const NOT_A_FIBRE = /\bshrink|^stretch\b|^(?:is )?(?:recycled|organic)$/i

const clauses = (text: string) => text.split(new RegExp(DETAIL.source, 'gi')).map((clause) => clause.trim())

/** Every "N% fibre" part of a text, in its order; "Cotton 98%, elastane 2%" is read the same way. */
export function fibreParts(text: string): FibrePart[] {
  const found = [...text.matchAll(PERCENT)].map((match) => ({ percent: Number(match[1]), start: match.index, end: match.index + match[0].length }))
  const parts = found.map(({ percent, start, end }, index) => ({
    percent,
    before: clauses(text.slice(found[index - 1]?.end ?? 0, start)).at(-1) ?? '',
    after: clauses(text.slice(end, found[index + 1]?.start))[0] ?? '',
  }))
  const fibreFirst = Boolean(parts[0]?.before && !parts.at(-1)!.after)
  return parts.map(({ percent, before, after }) => ({ percent, fibre: fibreFirst ? before : after })).filter(({ fibre }) => fibre && !NOT_A_FIBRE.test(fibre))
}

/** "98% cotton, 2% elastane". */
export function fibresLine(parts: readonly FibrePart[]): string {
  return parts.map(({ percent, fibre }) => `${percent}% ${fibre}`).join(', ')
}

/**
 * Whether two names are of the same fibre: "cotton Oxford" and "organic cotton" are, by the fibre
 * both name. Names with a fibre not in the list agree when one has every word of the other.
 */
function sameFibre(a: string, b: string): boolean {
  const words: string[][] = [a, b].map((name) => name.toLowerCase().match(/\p{L}+/gu) ?? [])
  const known = words.map((list) => FIBRES.flatMap((names, index) => (names.some((name) => list.includes(name)) ? [index] : [])))
  const [one, other]: (string | number)[][] = known[0]!.length && known[1]!.length ? known : words
  return one!.every((word) => other!.includes(word)) || other!.every((word) => one!.includes(word))
}

/** Whether each part of either text is in the other, with the same number. */
function sameParts(a: readonly FibrePart[], b: readonly FibrePart[]): boolean {
  const within = (some: readonly FibrePart[], others: readonly FibrePart[]) => some.every((part) => others.some((other) => other.percent === part.percent && sameFibre(other.fibre, part.fibre)))
  return within(a, b) && within(b, a)
}

/**
 * Why a product's Fabric details cannot be saved beside its Composition, or null: the percentages it
 * names must be Composition's. A draft without a Composition yet has nothing to disagree with.
 */
export function compositionProblem({ composition, outer }: { composition: string; outer?: string }): string | null {
  const declared = fibreParts(composition)
  const named = fibreParts(outer ?? '')
  if (!composition.trim() || !named.length || sameParts(declared, named)) return null
  return `Fabric details says ${fibresLine(named)}, but Composition ${declared.length ? `says ${fibresLine(declared)}` : 'does not give any percentages'}. Please correct one of them.`
}

/**
 * What customers read as the fabric, in Fabric & care: Fabric details when it states the composition
 * too, both lines when it names no percentages. One saved before the two were compared, and that does
 * not agree with Composition, is left out: Composition is what the shop declares.
 */
export function fabricLines({ composition, outer }: { composition: string; outer?: string }): string[] {
  if (!outer) return [composition]
  if (!composition.trim()) return [outer]
  if (compositionProblem({ composition, outer })) return [composition]
  return fibreParts(outer).length ? [outer] : [composition, outer]
}
