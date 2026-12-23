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

/** The fibres a composition names, each with its other names and trade names, so that "2% Lycra" agrees with "2% elastane". */
const FIBRES: readonly (readonly string[])[] = [
  ['cotton', 'supima', 'pima', 'giza'],
  ['linen', 'flax'],
  ['wool', 'lambswool', 'merino'],
  ['cashmere', 'pashmina'],
  ['silk'],
  ['hemp'],
  ['ramie'],
  ['jute'],
  ['kapok'],
  ['nettle'],
  ['coir'],
  ['sisal'],
  ['mohair'],
  ['alpaca'],
  ['angora'],
  ['yak'],
  ['leather'],
  ['viscose', 'rayon'],
  ['modal'],
  ['lyocell', 'tencel'],
  ['cupro'],
  ['acetate'],
  ['triacetate'],
  ['bamboo'],
  ['polyester', 'poly'],
  ['polyamide', 'nylon'],
  ['polypropylene'],
  ['polyurethane'],
  ['elastane', 'spandex', 'lycra'],
  ['acrylic'],
  ['modacrylic'],
  ['lurex'],
]

const NAMES = FIBRES.flat().join('|')

const PERCENT = /(\d{1,3}(?:\.\d+)?)\s*(?:%|per\s?cent\b)/gi
/** Where the name of a fibre ends: punctuation, a joining word ("and", "woven in") or a weight. */
const DETAIL = /[,;:.()/+&|\n–—·•]|\s-\s|(?:^|\s)(?:and|with|in|from|at|by|for|woven|knitted|made|dyed)(?=\s|$)|\d+(?:\.\d+)?\s*(?:g|gm|gms|gsm|grams?|oz)\b/i
/** A percentage that is not of a fibre: "up to 3% shrinkage", "2% stretch", "of which 50% is recycled", "100% handwoven", "20% less water", "30% lighter than flannel", "5% variation in weight". */
const NOT_A_FIBRE = /\bshrink|\bthan\b|\b(?:variation|tolerance)\b|^(?:less|more|fewer|stretch|breathable)\b|^up to$|^(?:is )?(?:recycled|organic|natural|hand-?woven|hand-?made)$/i
/** One percentage of two fibres, "100% linen and cotton": the part names both. */
const TOGETHER = new RegExp(`^\\s*[\\p{L} -]*?\\p{L}\\s*(?:\\band\\b|[&+/])\\s*(?:${NAMES})\\b`, 'iu')

const clauses = (text: string) => text.split(new RegExp(DETAIL.source, 'gi')).map((clause) => clause.trim())
/** The name before a percentage: "Cotton 98%", "Cotton: 98%", "Cotton (98%)". */
const nameBefore = (text: string) => clauses(text.replace(/[\s:(=–—-]+$/, '')).at(-1) ?? ''
/** The name after one: "98% cotton". */
const nameAfter = (text: string) => TOGETHER.exec(text)?.[0].trim() ?? clauses(text)[0] ?? ''

/** Every "N% fibre" part of a text, in its order; "Cotton 98%, elastane 2%" is read the same way. */
export function fibreParts(text: string): FibrePart[] {
  const found = [...text.matchAll(PERCENT)].map((match) => ({ percent: Number(match[1]), start: match.index, end: match.index + match[0].length }))
  const parts = found.map(({ percent, start, end }, index) => ({
    percent,
    before: nameBefore(text.slice(found[index - 1]?.end ?? 0, start)),
    after: nameAfter(text.slice(end, found[index + 1]?.start)),
  }))
  const fibreFirst = Boolean(parts[0]?.before && !parts.at(-1)!.after)
  return parts.map(({ percent, before, after }) => ({ percent, fibre: fibreFirst ? before : after })).filter(({ fibre }) => fibre && !NOT_A_FIBRE.test(fibre))
}

/** "98% cotton, 2% elastane". */
export function fibresLine(parts: readonly FibrePart[]): string {
  return parts.map(({ percent, fibre }) => `${percent}% ${fibre}`).join(', ')
}

/** The fibres of the list a name has: cotton in "silk-touch cotton", viscose in "bamboo viscose" (bamboo is what it is made from). */
function knownFibres(name: string): string {
  const has = (names: readonly string[]) => new RegExp(`\\b(?:${names.join('|')})\\b(?![ -](?:look|feel|touch|soft)\\b)`, 'i').test(name)
  const found = FIBRES.filter(has).map(([fibre]) => fibre)
  return found.filter((fibre) => fibre !== 'bamboo' || !(found.includes('viscose') || found.includes('lyocell'))).join()
}

/**
 * Whether two names are of the same fibre: "cotton Oxford" and "organic cotton" are, by the fibre
 * both name, and "cotton-linen" and "cotton" are not. Names with a fibre not in the list agree when
 * one has every word of the other.
 */
function sameFibre(a: string, b: string): boolean {
  const [one, other] = [knownFibres(a), knownFibres(b)]
  if (one && other) return one === other
  const [words, others]: string[][] = [a, b].map((name) => name.toLowerCase().match(/\p{L}+/gu) ?? [])
  return words!.every((word) => others!.includes(word)) || others!.every((word) => words!.includes(word))
}

/** Whether each part of either text is in the other, with the same number. */
function sameParts(a: readonly FibrePart[], b: readonly FibrePart[]): boolean {
  const within = (some: readonly FibrePart[], others: readonly FibrePart[]) => some.every((part) => others.some((other) => other.percent === part.percent && sameFibre(other.fibre, part.fibre)))
  return within(a, b) && within(b, a)
}

/**
 * The fibres Fabric details names: those of the list, and what Composition itself calls a fibre. Any
 * other percentage says something else of the fabric ("50% UV protection", "100% natural dyes").
 */
function fibresNamed({ composition, outer }: { composition: string; outer?: string }): FibrePart[] {
  const declared = fibreParts(composition)
  return fibreParts(outer ?? '').filter(({ fibre }) => knownFibres(fibre) || declared.some((part) => sameFibre(part.fibre, fibre)))
}

/**
 * Why a product's Fabric details cannot be saved beside its Composition, or null: the fibres it
 * names must be Composition's. A draft without a Composition yet has nothing to disagree with.
 */
export function compositionProblem({ composition, outer }: { composition: string; outer?: string }): string | null {
  const declared = fibreParts(composition)
  const named = fibresNamed({ composition, outer })
  if (!composition.trim() || !named.length || sameParts(declared, named)) return null
  return `Fabric details says ${fibresLine(named)}, but Composition ${declared.length ? `says ${fibresLine(declared)}` : 'does not give any percentages'}. Please correct one of them.`
}

/**
 * What customers read as the fabric, in Fabric & care: Fabric details when it states the composition
 * too, both lines when it names no fibres. One saved before the two were compared, and that does
 * not agree with Composition, is left out: Composition is what the shop declares.
 */
export function fabricLines({ composition, outer }: { composition: string; outer?: string }): string[] {
  if (!outer) return [composition]
  if (!composition.trim()) return [outer]
  if (compositionProblem({ composition, outer })) return [composition]
  return fibresNamed({ composition, outer }).length ? [outer] : [composition, outer]
}
