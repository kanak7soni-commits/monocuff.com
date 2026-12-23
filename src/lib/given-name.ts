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
