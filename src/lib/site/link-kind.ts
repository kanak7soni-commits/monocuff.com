/**
 * What kind of address a link has. On its own, apart from the schemas of ./fields, because the shop's
 * own links ask it: a customer's phone then loads these few lines and none of the office's checks
 * (tests/unit/shop-scripts.test.ts).
 */

/** Addresses the shop links to: a page of this site, a full web address, a telephone number or an email address. */
export const LINK_KINDS = ['site', 'https', 'tel', 'mailto'] as const
export type LinkKind = (typeof LINK_KINDS)[number]

/**
 * A site path: one slash, then no whitespace and no backslash. Browsers read "/\\other.example" as
 * "//other.example", another site, so a backslash never makes a site address.
 */
const SITE_PATH = /^\/(?![/\\])[^\s\\]*$/

/** What kind of address this is, or null when it is none the shop can link to. */
export function linkKind(href: string): LinkKind | null {
  const value = href.trim()
  if (SITE_PATH.test(value)) return 'site'
  if (/^https:\/\/[^\s/]+\.[^\s]+$/i.test(value)) return 'https'
  if (/^tel:\+?[\d-]{3,20}$/.test(value)) return 'tel'
  if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return 'mailto'
  return null
}
