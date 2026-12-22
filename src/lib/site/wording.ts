/**
 * The wording of the pages a customer meets when there is little to show: Page not found, the empty
 * bag and wishlist, a search without results, the error page and the introduction to signing in
 * (Site, Standard wording; `settings.words`). Words only: what each page does (its buttons, the
 * search, the telephone field) stays with the page. Pure: the schema, and what each part is called
 * and where it shows. The starting words are in ./starting-settings.ts.
 */

import { z } from 'zod'
import { hrefSchema, line } from './fields'

export const WORDING_LIMITS = { heading: 60, text: 200, benefit: 60, benefits: 5, link: 32, links: 8 } as const

const text = z.string({ error: 'Enter the text.' }).trim().max(WORDING_LIMITS.text, `Keep the text to ${WORDING_LIMITS.text} characters.`).default('')
const part = z.object({ heading: line('the heading', WORDING_LIMITS.heading), text })

export const wordingSettingsSchema = z.object({
  notFound: part.extend({
    /** Empty: the shop's usual links (New in, its first category, Track an order, Contact customer care). */
    links: z
      .array(z.object({ label: line('the link text', WORDING_LIMITS.link), href: hrefSchema }))
      .max(WORDING_LIMITS.links, `Keep the list to ${WORDING_LIMITS.links} links.`)
      .default([]),
  }),
  bag: part,
  wishlist: part,
  /** Under "No results for …", which names what was searched for. */
  search: z.object({ text }),
  error: part,
  signIn: part.extend({
    benefits: z.array(line('the benefit', WORDING_LIMITS.benefit)).max(WORDING_LIMITS.benefits, `Keep the list to ${WORDING_LIMITS.benefits} benefits.`).default([]),
  }),
})
export type WordingSettings = z.output<typeof wordingSettingsSchema>
export type WordingPart = keyof WordingSettings

/** The parts in the screen's order: what each is called, and where its words show. */
export const WORDING_PARTS: readonly { key: WordingPart; title: string; where: string }[] = [
  { key: 'notFound', title: 'Page not found', where: 'Shown at a web address that is not in the shop, with the search and a list of links.' },
  { key: 'bag', title: 'Empty bag', where: 'Shown in an empty bag, above its buttons.' },
  { key: 'wishlist', title: 'Empty wishlist', where: 'Shown on an empty wishlist, above Continue shopping.' },
  { key: 'search', title: 'Search without results', where: 'Shown below “No results for …” in the search panel and on the search page.' },
  { key: 'error', title: 'Error page', where: 'Shown when a page cannot be opened, above Try again.' },
  { key: 'signIn', title: 'Sign in', where: 'Shown in the sign-in panel and on the sign-in page.' },
]
