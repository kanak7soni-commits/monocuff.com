/**
 * Whether a site address goes somewhere: the office refuses a link to a page that does not exist
 * ("/help/retruns"). The server builds the index of addresses (sitePathIndex() in
 * src/server/site/paths.ts) from the pages, stories, collections, products and fabrics that are on
 * the shop, plus the routes every shop has; this checks an address against it. Pure.
 */

import { addressFactsProblem } from './facts'
import { HREF_PROBLEM, linkKind } from './fields'

export interface SitePathIndex {
  /** Every address that answers, without a trailing slash ("/help/returns", "/men/oxford-shirts"). */
  paths: readonly string[]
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

/** The page part of an address: no #anchor or ?query, no trailing slash. "/help/returns#refunds" → "/help/returns". */
export function pagePath(href: string): string {
  const path = href.trim().split(/[?#]/)[0] ?? ''
  return path.length > 1 ? path.replace(/\/+$/, '') : path
}

/** Whether a site address is one the shop answers. */
export function isKnownSitePath(href: string, index: SitePathIndex): boolean {
  const path = pagePath(href)
  if (!path.startsWith('/')) return false
  return index.paths.includes(path) || (FIXED_SHOP_PATHS as readonly string[]).includes(path)
}

/**
 * The problem with an address as it is typed (LinkField; the server checks again on saving): not
 * an address the shop can open, or a site address with no page. Null when it is fine or empty. One
 * that holds facts is checked for facts that may be part of an address ({{phoneHref}}) only: their
 * values are the server's to fill in.
 */
export function addressProblem(href: string, paths: readonly string[]): string | null {
  const value = href.trim()
  if (!value) return null
  if (value.includes('{{')) return addressFactsProblem(value)
  const kind = linkKind(value)
  if (!kind) return HREF_PROBLEM
  if (kind === 'site' && !isKnownSitePath(value, { paths })) return `There is no page at ${pagePath(value)}. Check the address, or choose a page from the list.`
  return null
}

/** Suggestions for an address field: the index's addresses, shortest first. */
export function pathSuggestions(index: SitePathIndex, limit = 400): string[] {
  return [...new Set([...FIXED_SHOP_PATHS, ...index.paths])].sort((a, b) => a.length - b.length || a.localeCompare(b)).slice(0, limit)
}
