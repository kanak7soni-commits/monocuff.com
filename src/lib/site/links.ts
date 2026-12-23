/**
 * Whether a site address goes somewhere: the office refuses a link to a page that does not exist
 * ("/help/retruns"). The server lists what a link can open (linkChoices() in
 * src/server/admin/site/paths.ts): the pages, stories, collections, products and fabrics by name,
 * with those not on the shop now marked. LinkField offers that list, and the checks look addresses
 * up in its index, with the routes every shop has. Pure.
 */

import { addressFactsProblem } from './facts'
import { HREF_PROBLEM, tidyHref } from './fields'
import { linkKind } from './link-kind'

export const LINK_GROUPS = ['Pages', 'Collections', 'Products', 'Fabrics', 'Journal'] as const
export type LinkGroup = (typeof LINK_GROUPS)[number]

/** Something a link can open, by the name staff know it by. */
export interface LinkChoice {
  href: string
  name: string
  group: LinkGroup
  /**
   * Not on the shop now: hidden with its category, not published yet, or `missing`: no page has this
   * address, which what is being edited already linked to. The shop shows a link to it as plain words, or
   * leaves the button out, until it opens something. `old`: an old address that sends visitors on to the
   * page named, so a link to it opens (a text with no room for the page's new address keeps it).
   */
  off?: 'hidden' | 'unpublished' | 'missing' | 'old'
}

/** Whether the list offers a choice: the addresses that only a link already there may hold, it does not. */
export const isOffered = (choice: LinkChoice): boolean => choice.off !== 'missing' && choice.off !== 'old'

export interface SitePathIndex {
  /** Every address that answers, without a trailing slash ("/help/returns", "/men/oxford-shirts"), those of hidden categories and the old ones that lead on included. */
  paths: readonly string[]
  /** The addresses of what is not published yet, with its name: a link to one is noted, never refused. */
  waiting?: ReadonlyMap<string, string>
  /** Addresses with no page that what is being edited already linked to: noted, never refused, as the change is not about them. */
  missing?: ReadonlySet<string>
}

/**
 * Addresses of the shop itself that need no page in the office. /men answers with the home page's
 * address (a permanent redirect to /), so a link to it still goes somewhere; /women answers not
 * found, as the shop sells men only.
 */
export const FIXED_SHOP_PATHS = [
  '/',
  '/men',
  '/search',
  '/bag',
  '/wishlist',
  '/checkout',
  '/sign-in',
  '/account',
  '/account/details',
  '/account/addresses',
  '/track',
  '/journal',
  '/fabrics',
] as const

export const HOME_CHOICE: LinkChoice = { href: '/', name: 'Home page', group: 'Pages' }

/** The shop's other screens a link may open, as the list names them. */
export const SHOP_SCREENS: readonly LinkChoice[] = [
  { href: '/search', name: 'Search', group: 'Pages' },
  { href: '/track', name: 'Track an order', group: 'Pages' },
  { href: '/account', name: 'Account', group: 'Pages' },
  { href: '/sign-in', name: 'Sign in', group: 'Pages' },
  { href: '/wishlist', name: 'Wishlist', group: 'Pages' },
  { href: '/bag', name: 'Bag', group: 'Pages' },
]

/** The index the checks look addresses up in, from the list LinkField offers. */
export function siteIndexOf(choices: readonly LinkChoice[]): SitePathIndex {
  const those = (off: LinkChoice['off']) => choices.filter((choice) => choice.off === off)
  return {
    paths: choices.filter((choice) => !choice.off || choice.off === 'hidden' || choice.off === 'old').map((choice) => choice.href),
    waiting: new Map(those('unpublished').map((choice) => [choice.href, choice.name])),
    missing: new Set(those('missing').map((choice) => choice.href)),
  }
}

/** An address with no page as a choice: for the links an editor already holds, never offered in the list. */
export function missingChoice(path: string): LinkChoice {
  const part = path.split('/')[1]
  return { href: path, name: path, group: part === 'men' ? 'Collections' : part === 'products' ? 'Products' : part === 'fabrics' ? 'Fabrics' : part === 'journal' ? 'Journal' : 'Pages', off: 'missing' }
}

/** The page part of an address: no #anchor or ?query, no trailing slash. "/help/returns#refunds" → "/help/returns". */
export function pagePath(href: string): string {
  const path = href.trim().split(/[?#]/)[0] ?? ''
  return path.length > 1 ? path.replace(/\/+$/, '') : path
}

/** The last part of an address read as words, for naming what is not there to give its name: "the-linen-shirt" → "The linen shirt". */
export function slugInWords(slug: string): string {
  const words = slug.replaceAll('-', ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Whether a site address is one the shop answers. */
export function isKnownSitePath(href: string, index: SitePathIndex): boolean {
  const path = pagePath(href)
  if (!path.startsWith('/')) return false
  return index.paths.includes(path) || (FIXED_SHOP_PATHS as readonly string[]).includes(path)
}

/** The parts of the shop whose addresses come and go with what the owner publishes; every other address always answers. */
const COMES_AND_GOES = new Set(['help', 'legal', 'about', 'credits', 'offers', 'journal', 'fabrics', 'products', 'men', 'women'])

/** Whether a link on the shop opens something: another site, one of the shop's own screens, or an address that answers now (`open`, from src/server/open-addresses.ts). */
export function leadsSomewhere(href: string, open: ReadonlySet<string>): boolean {
  const path = pagePath(href)
  if (!path.startsWith('/') || path.startsWith('//') || path === '/men' || path === '/women') return true
  return !COMES_AND_GOES.has(path.split('/')[1]!) || open.has(path)
}

/** What an address opens once it is published ("Diwali", for "/offers/diwali" still a draft), or null. */
export function waitingAt(href: string, index: SitePathIndex): string | null {
  return isKnownSitePath(href, index) ? null : (index.waiting?.get(pagePath(href)) ?? null)
}

/**
 * The problem with an address as it is typed (LinkField; the server checks again on saving): not
 * an address the shop can open, or a site address with no page. Null when it is fine or empty. One
 * that holds facts is checked for facts that may be part of an address ({{phoneHref}}) only: their
 * values are the server's to fill in.
 */
export function addressProblem(href: string, choices: readonly LinkChoice[]): string | null {
  const value = tidyHref(href)
  if (!value) return null
  if (value.includes('{{')) return addressFactsProblem(value)
  const kind = linkKind(value)
  if (!kind) return HREF_PROBLEM
  const index = siteIndexOf(choices)
  if (kind === 'site' && !isKnownSitePath(value, index) && !waitingAt(value, index) && !index.missing?.has(pagePath(value))) return noPageProblem(value)
  return null
}

/** Where only a page of the shop will do (an old address, Site, Old addresses), and the address typed or sent is not one. */
export const PAGES_ONLY = 'Choose a page of the shop from the list.'

export const noPageProblem = (href: string) => `There is no page at ${pagePath(href)}. Check the address, or choose a page from the list.`

const OFF_NAMES: Record<NonNullable<LinkChoice['off']>, string> = { hidden: 'hidden', unpublished: 'not published', missing: 'no page', old: 'old address' }

/** "The Oxford Shirt (hidden)", "Diwali (not published)", "/men/linen-shirts (no page)", "Formal shirts (old address)": a choice as the list and its links read. */
export function choiceName(choice: LinkChoice): string {
  return choice.off ? `${choice.name} (${OFF_NAMES[choice.off]})` : choice.name
}

/** The choices whose name or address holds every word of a search, by group, in the list's order. */
export function choicesMatching(choices: readonly LinkChoice[], query: string): { group: LinkGroup; choices: LinkChoice[] }[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const found = choices.filter((choice) => isOffered(choice) && words.every((word) => `${choice.name} ${choice.href}`.toLowerCase().includes(word)))
  return LINK_GROUPS.map((group) => ({ group, choices: found.filter((choice) => choice.group === group) })).filter((g) => g.choices.length)
}
