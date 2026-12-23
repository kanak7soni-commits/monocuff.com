/**
 * A product's address, and the colour its page opens in. The plain address opens the product's first colour;
 * "/products/the-oxford-shirt?colour=sky" opens another, so that a list filtered by colour, a search for one, the bag, an
 * order, a message and a link sent to a friend all lead to the colour that is meant. Search engines read the plain
 * address alone (the canonical link). Pure.
 */

import { addressWord } from './slugify'

export const COLOUR_PARAM = 'colour'

/** A colour as an address names it. An order keeps the name alone. */
export interface AddressColour {
  id?: number
  name: string
}

/** "Bottle green" → "bottle-green"; a name without a letter or a figure ("★") is named by its number. */
export function colourWord({ id, name }: AddressColour): string {
  return addressWord(name) || (id === undefined ? '' : String(id))
}

/** The address of a product's page, open in the colour given. */
export function productHref(slug: string, colour?: AddressColour | null): string {
  const word = colour ? colourWord(colour) : ''
  return word ? `/products/${slug}?${COLOUR_PARAM}=${encodeURIComponent(word)}` : `/products/${slug}`
}

/** Which of a product's colours an address asks for; null when it names none it has now (taken off the shop since, renamed or mistyped). */
export function colourAsked<Colour extends { id: number; name: string }>(colours: readonly Colour[], word: string | null | undefined): Colour | null {
  const asked = word?.trim().toLowerCase()
  return (asked && colours.find((colour) => colourWord(colour) === asked)) || null
}
