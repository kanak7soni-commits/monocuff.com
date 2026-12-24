import { oneLine } from './typed-words'

const TITLE = /^(?:mr|mrs|ms|miss|dr|prof|shri|sri|smt|kum|adv|m\/s)\.?$/i
/** An initial, a shortened Mohammed, or anything else written with a full stop. */
const SHORTENED = /^(?:\p{L}|md|mohd)$|\.$/iu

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
  const named = words.filter((word) => !TITLE.test(word))
  const given = named.find((word) => !SHORTENED.test(word))
  if (given) return { title: words.find((word) => TITLE.test(word)) ?? null, given: given.replace(/[,;:]+$/, ''), others: named.filter((word) => word !== given) }
  // Initials alone, or a title alone: the whole of it.
  const whole = words.join(' ').replace(/\.$/, '')
  return whole ? { title: null, given: whole, others: [] } : null
}

/** The name somebody is greeted by: "Ananya" of "Ananya Rao", "Venkatesh" of "R. Venkatesh". A family name alone keeps its title: "Dr Rao". */
export function givenName(fullName: string | null | undefined): string | null {
  const name = nameParts(fullName)
  if (!name) return null
  return name.title && name.others.every((word) => SHORTENED.test(word)) ? `${name.title} ${name.given}` : name.given
}

/**
 * The address on an order that is its customer's own: they are called by the name on it. Who has an order delivered
 * to somebody else gives their own name and address for billing. A billing name that begins as the other is the
 * same person at two addresses, and with a GSTIN it is a company's: the delivery address is theirs then. Once more
 * in SQL as `OWN_ADDRESS` (src/server/customer-data.ts).
 */
export function customersAddress<A extends { fullName: string }>({ shippingAddress: to, billingAddress: billed, gstin }: { shippingAddress: A; billingAddress: A | null; gstin: string | null }): A {
  const begins = (name: string) => oneLine(name).toLowerCase().split(' ', 1)[0]
  return billed && !gstin && begins(billed.fullName) !== begins(to.fullName) ? billed : to
}
