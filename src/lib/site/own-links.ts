/**
 * Links to the shop's own pages typed or pasted with its address in full ("https://www.stitchford.com/help/care").
 * Kept as the page's address in the shop ("/help/care"), they are looked up when they are saved, counted where a page
 * is linked from, and follow the page when its address changes, like any other. Pure.
 */

import { withLinkAddresses } from '@/content/text'
import { linkKind } from './link-kind'

/** Parts of the shop's address that hold files, papers and the office, not pages: a link there stays as it was typed. */
const NO_PAGES: ReadonlySet<string> = new Set(['_next', 'admin', 'api', 'images', 'invoice', 'textures', 'uploads'])

const bare = (host: string) => host.toLowerCase().replace(/^www\./, '')

/** The address in the shop that a link in full leads to, with its search and heading; null for any other link. `site` is the shop's own address ("https://www.stitchford.com"). */
export function ownAddress(href: string, site: string): string | null {
  const typed = href.trim()
  // A detail of the store ({{…}}) in an address is filled in later.
  if (!/^https?:\/\//i.test(typed) || typed.includes('{{') || !URL.canParse(typed)) return null
  const url = new URL(typed)
  if (bare(url.host) !== bare(new URL(site).host) || NO_PAGES.has(url.pathname.split('/')[1]!)) return null
  const path = `${url.pathname}${url.search}${url.hash}`
  return linkKind(path) === 'site' ? path : null
}

/** A document, page or story with each such link, on its own (`href`) or in words, at its address in the shop. The value itself when it holds none. */
export function withOwnLinks<T>(value: T, site: string): T {
  const walk = (at: unknown, key: string): unknown => {
    if (typeof at === 'string') {
      if (key === 'href') return ownAddress(at, site) ?? at
      return withLinkAddresses(at, (href) => ownAddress(href, site))
    }
    if (!at || typeof at !== 'object') return at
    if (Array.isArray(at)) {
      const next = at.map((item) => walk(item, ''))
      return next.some((item, index) => item !== at[index]) ? next : at
    }
    const next = Object.entries(at).map(([name, item]) => [name, walk(item, name)] as const)
    return next.some(([name, item]) => item !== (at as Record<string, unknown>)[name]) ? Object.fromEntries(next) : at
  }
  return walk(value, '') as T
}
