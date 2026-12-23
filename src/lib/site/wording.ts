/**
 * The shop's standing lines: Page not found, the empty bag and wishlist, a search without results, the
 * error page, the introduction to signing in, the order confirmation and Track an order
 * (Site, Standard wording; `settings.words`). Words only: what each page does (its buttons, the
 * search, the telephone field, the steps of an order) stays with the page. Pure: the schema, and what
 * each part and each of its texts is called and where it shows. The starting words are in ./starting-settings.ts.
 */

import { z } from 'zod'
import { hrefSchema, line } from './fields'

export const WORDING_LIMITS = { heading: 60, text: 200, benefit: 60, benefits: 5, link: 32, links: 8 } as const

const text = z.string({ error: 'Enter the text.' }).trim().max(WORDING_LIMITS.text, `Keep the text to ${WORDING_LIMITS.text} characters.`).default('')
const part = z.object({ heading: line('the heading', WORDING_LIMITS.heading), text })

/** The starting words of the parts added after the first stored wording, which a wording saved before them reads as well. */
export const WORDS_ADDED_LATER = {
  order: { heading: 'Thank you', text: '', stepsHeading: 'What happens next', accountHeading: 'Save your details for next time' },
  track: {
    intro: 'Enter the order number from your confirmation email and the mobile number used at checkout.',
    accountHeading: 'Have an account?',
    accountText: 'Sign in to view all your orders, track returns and refunds, and download GST invoices.',
    helpHeading: 'Cannot find your order number?',
    helpText: 'Our customer care team can find it for you, {{hours}}.',
  },
}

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
  /** The order confirmation (/order/SF-…). The customer's first name follows the heading (`thanksByName`). */
  order: part
    .extend({
      stepsHeading: line('the heading above the steps', WORDING_LIMITS.heading),
      accountHeading: line('the heading above Create an account', WORDING_LIMITS.heading),
    })
    .default(WORDS_ADDED_LATER.order),
  /** Track an order (/track): above its form, and the two notes beside it. */
  track: z
    .object({
      intro: text,
      accountHeading: line('the heading of the note about accounts', WORDING_LIMITS.heading),
      accountText: text,
      helpHeading: line('the heading of the note about help', WORDING_LIMITS.heading),
      helpText: text,
    })
    .default(WORDS_ADDED_LATER.track),
})
export type WordingSettings = z.output<typeof wordingSettingsSchema>
export type WordingPart = keyof WordingSettings

/** One text of a part: its name in the document and on the screen. `long`: a sentence, which may hold links and may be left blank. */
export interface WordingField {
  name: string
  label: string
  hint?: string
  long?: boolean
}

export interface WordingPartInfo {
  key: WordingPart
  title: string
  /** Where its words show. */
  where: string
  /** A page of the shop that shows them (the bag and the wishlist while they are empty); none where `where` says how to see them. */
  view?: string
  fields: readonly WordingField[]
}

const HEADING: WordingField = { name: 'heading', label: 'Heading' }
const TEXT: WordingField = { name: 'text', label: 'Text', long: true }

/** The parts in the screen's order: what each is called, where its words show, and its texts (the links of Page not found and the benefits of an account are lists of their own). */
export const WORDING_PARTS: readonly WordingPartInfo[] = [
  { key: 'notFound', title: 'Page not found', where: 'Shown at a web address that is not in the shop, with the search and a list of links.', view: '/page-not-found', fields: [HEADING, TEXT] },
  { key: 'bag', title: 'Empty bag', where: 'Shown in an empty bag, above its buttons.', view: '/bag', fields: [HEADING, TEXT] },
  { key: 'wishlist', title: 'Empty wishlist', where: 'Shown on an empty wishlist, above Continue shopping.', view: '/wishlist', fields: [HEADING, TEXT] },
  { key: 'search', title: 'Search without results', where: 'Shown below “No results for …” in the search panel and on the search page.', view: '/search?q=zzzz', fields: [TEXT] },
  { key: 'error', title: 'Error page', where: 'Shown when a page cannot be opened, above Try again.', fields: [HEADING, TEXT] },
  { key: 'signIn', title: 'Sign in', where: 'Shown in the sign-in panel and on the sign-in page.', view: '/sign-in', fields: [HEADING, { ...TEXT, hint: 'Shown above the benefits of an account.' }] },
  {
    key: 'order',
    title: 'Order confirmation',
    where: 'Shown on the page that opens when a customer has placed an order. The steps and the delivery and payment details follow each order and cannot be changed.',
    fields: [
      { ...HEADING, hint: 'The customer’s first name follows it, for example “Thank you, Kabir”.' },
      { ...TEXT, hint: 'Shown below the line with the order number.' },
      { name: 'stepsHeading', label: 'Heading above the steps' },
      { name: 'accountHeading', label: 'Heading above Create an account', hint: 'Shown to customers who order without an account.' },
    ],
  },
  {
    key: 'track',
    title: 'Track an order',
    where: 'Shown on the Track an order page. The name of the page, its form and the progress of an order cannot be changed.',
    view: '/track',
    fields: [
      { name: 'intro', label: 'Introduction', hint: 'Shown above the form.', long: true },
      { name: 'accountHeading', label: 'Heading of the note about accounts' },
      { name: 'accountText', label: 'Text of the note about accounts', hint: 'The link “Sign in” follows it.', long: true },
      { name: 'helpHeading', label: 'Heading of the note about help' },
      { name: 'helpText', label: 'Text of the note about help', hint: 'The ways to contact customer care follow it.', long: true },
    ],
  },
]

/** One text of the wording: `wordingText(words, 'order', 'stepsHeading')`. */
export function wordingText(words: WordingSettings, key: WordingPart, name: string): string {
  return String((words[key] as Record<string, unknown>)[name] ?? '')
}

/** A text after the name of its part, as the history names it: "Order confirmation: heading above the steps". The notes, which say something of it after a colon, join the two with a comma. */
export function wordingLabel(title: string, label: string, joint: ': ' | ', ' = ': '): string {
  return `${title}${joint}${label.charAt(0).toLowerCase()}${label.slice(1)}`
}

/** "Thank you, Kabir": the heading of the order confirmation with the customer's first name after it, whatever mark the heading ends with. */
export function thanksByName(heading: string, firstName: string): string {
  return firstName ? `${heading.replace(/[\s.,:;!?…]+$/, '')}, ${firstName}` : heading
}
