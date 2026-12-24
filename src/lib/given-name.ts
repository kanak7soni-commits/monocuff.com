import { oneLine } from './typed-words'

/** Written before a name, and no part of it. */
export const TITLES = ['mr', 'mrs', 'ms', 'miss', 'dr', 'prof', 'shri', 'sri', 'smt', 'kum', 'adv', 'm/s', 'श्री', 'श्रीमती', 'सुश्री', 'डॉ']
/** Mohammed, shortened before the name its owner is called by. */
export const SHORT_FORMS = ['md', 'mohd']
/** A word that makes a name a company's, as a pattern both JavaScript and PostgreSQL read. */
export const COMPANY =
  '(^|[\\s.,;:])(m/s|pvt|private|ltd|limited|llp|inc|corporation|company|enterprises?|traders|trading|industries|textiles|technologies|solutions|services|associates|agency|agencies|exports|stores|foundation|trust|sons|brothers|bros)($|[\\s.,;:])'

const isTitle = (word: string) => TITLES.includes(word.toLowerCase().replace(/\.$/, ''))
/** An initial, a shortened Mohammed, or anything else written with a full stop. */
const isShortened = (word: string) => /^\p{L}$|\.$/u.test(word) || SHORT_FORMS.includes(word.toLowerCase())

interface NameParts {
  title: string | null
  /** What its owner is called by: "Venkatesh" of "R. Venkatesh". */
  given: string
  /** The other words of the name, and its initials. */
  others: string[]
}

/** A name in its parts: "Dr Anita Desai" is Dr, Anita, and Desai. Null without a name. Pure. */
export function nameParts(fullName: string | null | undefined): NameParts | null {
  const words = oneLine(fullName ?? '')
    .split(/(?<=\.)(?! )| /)
    .filter(Boolean)
  const named = words.filter((word) => !isTitle(word))
  const given = named.find((word) => !isShortened(word))
  if (given) return { title: words.find(isTitle) ?? null, given: given.replace(/[,;:]+$/, ''), others: named.filter((word) => word !== given) }
  // Initials alone, or a title alone: the whole of it.
  const whole = words.join(' ').replace(/\.$/, '')
  return whole ? { title: null, given: whole, others: [] } : null
}

/** The name somebody is greeted by: "Ananya" of "Ananya Rao", "Venkatesh" of "R. Venkatesh". A family name alone keeps its title: "Dr Rao". */
export function givenName(fullName: string | null | undefined): string | null {
  const name = nameParts(fullName)
  if (!name) return null
  return name.title && name.others.every(isShortened) ? `${name.title} ${name.given}` : name.given
}

/** Whether two names can be one person's: the same given name, or a name written shorter or the other way round ("Ananya Rao", "Ms A. Rao", "Rao Ananya"). */
function samePerson(one: string, other: string): boolean {
  const [a, b] = [one, other].map((name) => oneLine(name).toLowerCase().split(/[\s.,;:]+/).filter((word) => word && !TITLES.includes(word))) as [string[], string[]]
  const called = (words: string[]) => words.find((word) => [...word].length > 1 && !SHORT_FORMS.includes(word))
  // An initial stands for the name it begins.
  const meet = (x: string, y: string) => x === y || (Math.min([...x].length, [...y].length) === 1 && [...x][0] === [...y][0])
  const within = (words: string[], name: string[]) => words.every((word) => name.some((its) => meet(word, its)))
  return (called(a) !== undefined && called(a) === called(b)) || within(a, b) || within(b, a)
}

/**
 * The address on an order that is its customer's own: they are called by the name on it. Who has an order delivered
 * to somebody else gives their own name and address for billing. The delivery address is theirs when both names are
 * one person's, and when a company is billed: with a GSTIN, or by its name. Once more in SQL as `OWN_ADDRESS`
 * (src/server/customer-data.ts); tests/whose-name.ts holds both to the same names.
 */
export function customersAddress<A extends { fullName: string }>({ shippingAddress: to, billingAddress: billed, gstin }: { shippingAddress: A; billingAddress: A | null; gstin: string | null }): A {
  return !billed || gstin || new RegExp(COMPANY, 'i').test(billed.fullName) || samePerson(billed.fullName, to.fullName) ? to : billed
}
