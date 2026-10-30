/**
 * Whether a site address goes somewhere: the office refuses a link to a page that does not exist
 * ("/help/retruns"). The server builds the index of addresses (sitePathIndex() in
 * src/server/site/paths.ts) from the pages, stories, collections, products and fabrics that are on
 * the shop, plus the routes every shop has; this checks an address against it. Pure.
 */

export interface SitePathIndex {
  /** Every address that answers, without a trailing slash ("/help/returns", "/women/coats-jackets"). */
  paths: readonly string[]
}

/** Addresses of the shop itself that need no page in the office. */
export const FIXED_SHOP_PATHS = [
  '/',
  '/women',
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

/** Suggestions for an address field: the index's addresses, shortest first. */
export function pathSuggestions(index: SitePathIndex, limit = 400): string[] {
  return [...new Set([...FIXED_SHOP_PATHS, ...index.paths])].sort((a, b) => a.length - b.length || a.localeCompare(b)).slice(0, limit)
}
