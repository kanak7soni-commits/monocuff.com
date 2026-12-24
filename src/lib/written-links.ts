/**
 * A link written as on a page or in a story, "[size guide](/help/size-guide)", in words the shop shows as they
 * are typed: a product's, a fabric's, a setting's, a message's. Customers would read its brackets and its
 * address, so it is refused beside its field as it is saved. Pure.
 */

import { linksIn, unreadLink } from '@/content/text'

export const NO_LINKS = 'Links cannot be used in this field. Please remove the brackets and the address.'
/** In a message, where customers can open a whole address. */
export const NO_LINKS_IN_MESSAGES = 'Links in square brackets cannot be used in messages. Please remove the brackets and enter the full web address, beginning with https://.'

export const writtenAsLink = (text: string): boolean => linksIn(text).length > 0 || unreadLink(text) !== null

/** Where a value holds one: the path of each of its texts that does, however deep (['facts', 0, 'text']). */
export function whereWrittenAsLink(value: unknown, path: readonly (string | number)[] = []): (string | number)[][] {
  if (typeof value === 'string') return writtenAsLink(value) ? [[...path]] : []
  if (Array.isArray(value)) return value.flatMap((item, index) => whereWrittenAsLink(item, [...path, index]))
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([key, item]) => whereWrittenAsLink(item, [...path, key]))
  return []
}
