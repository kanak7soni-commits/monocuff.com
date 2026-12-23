/**
 * Which sides the shop sells (spec/SIDES.md §2): the state of the shop worked out from
 * `settings.sides`, and the pure rules everything else follows. Pure and unit tested
 * (tests/unit/sides*.test.ts).
 *
 * - **The scope** (`scopeOf`): `both`, `women` (Women only) or `men` (Men only), with the sides open,
 *   the one side open (`only`) and the side that is off (`closed`).
 * - **The sellable rule** (§2.4 and STITCHFORD.md §4.6; `sellableSides`, `isSideOpen`, `isOnSale`): a
 *   product is sold while it is active, its side is open (a unisex piece while either side is) and
 *   its category is shown on the shop. The catalogue reads in src/server/catalog.ts apply it in
 *   SQL, the "shown" rules in src/lib/site/shown.ts in code.
 * - **"Show this when the shop sells"** (`shownWhen`, `shownIn`) and **"Wording for one side"**
 *   (`oneSide`): stored words carry their own conditions (§12).
 * - **Addresses** (`sideOfPath`, `linkIsOpen`, §12.5, §17): which side an address belongs to, and
 *   whether a link leads somewhere open.
 * - **Search** (`searchTerms`, §8.1): the open side's own words are dropped from a query.
 * - **Words** (§3, §10): the names of the sides and the links of the two 404 pages.
 *
 * With both sides open every rule here is the identity: every product, story, address and word is
 * as it was before a side could be turned off.
 */

import type { OneSideWording, ShopState, Side } from '@/content/types'
import type { SidesSettings } from '@/lib/site/settings'
import { withTShirts } from './search-words'
import { withoutAccents } from './slugify'

export type { OneSideWording, ShopState, Side }

/** A product's side as stored: one of the two, or unisex (for both). */
export type ProductSide = Side | 'unisex'

export const SIDES = ['women', 'men'] as const satisfies readonly Side[]
export const SHOP_STATES = ['both', 'women', 'men'] as const satisfies readonly ShopState[]

export interface ShopScope {
  state: ShopState
  open: readonly Side[]
  /** The one side open, or null when both are. */
  only: Side | null
  /** The side that is off, or null when both are open. */
  closed: Side | null
  /**
   * Categories hidden from the shop (Catalogue, Categories) count as shown, with what is in them:
   * the office's previews and the after-sales reads only, never a page a customer sees.
   */
  hiddenToo?: boolean
}

/** The other side. */
export function otherSide(side: Side): Side {
  return side === 'men' ? 'women' : 'men'
}

/** The scope from the stored setting (at least one side is always open; both off reads as both). */
export function scopeOf(sides: SidesSettings): ShopScope {
  if (sides.women && !sides.men) return { state: 'women', open: ['women'], only: 'women', closed: 'men' }
  if (sides.men && !sides.women) return { state: 'men', open: ['men'], only: 'men', closed: 'women' }
  return { state: 'both', open: ['women', 'men'], only: null, closed: null }
}

/** The scope of a state ('women': Women only); with `hiddenToo`, hidden categories count as shown. */
export function scopeForState(state: ShopState, hiddenToo = false): ShopScope {
  const scope = scopeOf({ women: state !== 'men', men: state !== 'women' })
  return hiddenToo ? withHidden(scope) : scope
}

/** The same scope with the categories hidden from the shop counted as shown (the office's previews). */
export function withHidden(scope: ShopScope): ShopScope {
  return { ...scope, hiddenToo: true }
}

/** Both sides open: the shop this one was built from, as it always was. */
export const BOTH_OPEN: ShopScope = scopeForState('both')

/**
 * Men only: the shop as it is (STITCHFORD.md §3). Nothing in the office can open women, so this is
 * also the fallback wherever the stored setting cannot be read (the proxy, back-in-stock, the office).
 */
export const MEN_ONLY: ShopScope = scopeForState('men')

/** The setting with one side turned on or off (the office's dialog and preview, §20). */
export function sidesWith(scope: ShopScope, side: Side, open: boolean): SidesSettings {
  const now = { women: scope.open.includes('women'), men: scope.open.includes('men') }
  return { ...now, [side]: open }
}

/** Whether a product of this side can be on sale in this state: unisex pieces while either side is open. */
export function isSideOpen(side: ProductSide, scope: ShopScope): boolean {
  return side === 'unisex' || scope.open.includes(side)
}

/**
 * Whether an active product is on sale: its side is open and its category is shown on the shop
 * (STITCHFORD.md §4.6: hidden means hidden, products included). The same rule in SQL is
 * `sellableWhere` (src/server/catalog.ts).
 */
export function isOnSale(product: { side: ProductSide; categoryHidden: boolean }, scope: ShopScope): boolean {
  return isSideOpen(product.side, scope) && (!product.categoryHidden || scope.hiddenToo === true)
}

/** The product sides on sale in this state (the sellable rule's SQL filter: `products.side in (…)`). */
export function sellableSides(scope: ShopScope): ProductSide[] {
  return [...scope.open, 'unisex']
}

/** Whether a journal story for this journal ('both', 'women' or 'men') is shown in this state. */
export function isStorySideOpen(side: Side | 'both', scope: ShopScope): boolean {
  return side === 'both' || scope.open.includes(side)
}

/** The side whose collections a product is listed under: its own, and for a unisex piece the side open (Men). */
export function listedSide(side: ProductSide, scope: ShopScope): Side {
  if (side !== 'unisex') return side
  return scope.only ?? 'men'
}

/** The home a visitor starts on: the one side open, else the side they last browsed, else Men. */
export function homeSide(scope: ShopScope, remembered: Side | null): Side {
  return scope.only ?? remembered ?? 'men'
}

/** Whether an item with this condition shows in this state (no condition: always). */
export function shownIn(when: readonly ShopState[] | undefined, state: ShopState): boolean {
  return !when || when.includes(state)
}

/** The words for this state: the one-side version when there is one and the shop sells that side only. */
export function oneSide<T>(base: T, versions: { women?: T; men?: T } | undefined, state: ShopState): T {
  if (state === 'both' || !versions) return base
  const version = versions[state]
  return version === undefined || version === null || version === '' ? base : version
}

/**
 * What a condition says, as the office lists it under each item (SIDES.md §12.1): null when it
 * shows always.
 */
export function shownWhenLine(when: readonly ShopState[] | undefined): string | null {
  if (!when) return null
  const has = new Set(when)
  if (has.size === 3) return null
  if (has.size === 0) return 'Never shown: tick at least one.'
  if (has.has('both') && has.has('women')) return 'Shown while the shop sells women’s clothing'
  if (has.has('both') && has.has('men')) return 'Shown while the shop sells men’s clothing'
  if (has.has('women') && has.has('men')) return 'Shown while the shop sells women’s or men’s clothing, not both'
  if (has.has('both')) return 'Shown while the shop sells both women’s and men’s clothing'
  if (has.has('women')) return 'Shown while the shop sells women’s clothing only'
  return 'Shown while the shop sells men’s clothing only'
}

/** A condition as stored: absent when every state is ticked, else the states in a fixed order. */
export function normaliseShownWhen(when: readonly ShopState[] | undefined | null): ShopState[] | undefined {
  if (!when) return undefined
  const has = new Set(when)
  if (SHOP_STATES.every((s) => has.has(s))) return undefined
  return SHOP_STATES.filter((s) => has.has(s))
}

/* ───────────────────────── Addresses (§12.5, §17) ───────────────────────── */

/** The path of an address, without its query and fragment ("/men/linen-shirts?sort=new" → "/men/linen-shirts"). */
function pathOf(href: string): string {
  return href.trim().split(/[?#]/)[0] ?? ''
}

/** The side an address belongs to by its first segment: "/women" and "/women/…" → women; anything else null. */
export function sideOfPath(path: string): Side | null {
  const first = pathOf(path).split('/').filter(Boolean)[0]
  return first === 'women' || first === 'men' ? first : null
}

/** What `linkIsOpen` looks addresses up in. A list left out is not looked up (the address counts as open). */
export interface OpenLists {
  /** The addresses (slugs) of the products on sale now. */
  products?: ReadonlySet<string>
  /** The addresses (slugs) of the stories shown now. */
  stories?: ReadonlySet<string>
  /** The addresses (slugs) of the fabrics hidden now (§9). */
  hiddenFabrics?: ReadonlySet<string>
}

/**
 * Whether a link leads somewhere open in this state (§12.5): a side's pages while the side is open,
 * a product's while it is on sale, a story's while it is shown, a fabric's while it is not hidden.
 * Every other address (written pages, the shop's own pages, other sites) is open.
 */
export function linkIsOpen(href: string, scope: ShopScope, lists: OpenLists = {}): boolean {
  const path = pathOf(href)
  if (!path.startsWith('/')) return true
  const side = sideOfPath(path)
  if (side && !scope.open.includes(side)) return false
  const [first, second, third] = path.split('/').filter(Boolean)
  if (!second || third) return true
  if (first === 'products' && lists.products) return lists.products.has(second)
  if (first === 'journal' && lists.stories) return lists.stories.has(second)
  if (first === 'fabrics' && lists.hiddenFabrics) return !lists.hiddenFabrics.has(second)
  return true
}

/* ───────────────────────── Search (§8.1) ───────────────────────── */

/** The words that name a side in a query: dropped for the side open, kept (so they find nothing) for the side off. */
export const SIDE_WORDS: Record<Side, readonly string[]> = {
  women: ['women', "women's", 'womens', 'woman', "woman's", 'ladies', "ladies'", 'lady'],
  men: ['men', "men's", 'mens', 'man', "man's", 'gents', "gentlemen's", 'gentlemen', 'gentleman'],
}

const normaliseWord = (word: string) =>
  word
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/^[^\p{L}']+|[^\p{L}']+$/gu, '')

/**
 * What a search looks for (§8.1). With both sides open: the query as typed. With one side open, the
 * open side's own words are dropped ("Men’s linen" looks for "linen" in a men's shop); a query
 * made only of them (`everything`) lists every piece on sale. The closed side's words stay, so
 * "women’s shirts" in a men's shop finds nothing. A T-shirt is looked for as the shop writes it, however it is typed,
 * and every word without its accents, as the shop's own words are read.
 */
export function searchTerms(query: string, scope: ShopScope): { text: string; everything: boolean } {
  const text = withTShirts(withoutAccents(query.trim()))
  if (!scope.only) return { text, everything: false }
  const own = new Set(SIDE_WORDS[scope.only])
  const words = text.split(/\s+/).filter(Boolean)
  const kept = words.filter((word) => !own.has(normaliseWord(word)))
  if (words.length > 0 && kept.length === 0) return { text: '', everything: true }
  return { text: kept.join(' '), everything: false }
}

/* ───────────────────────── Words (§3, §10) ───────────────────────── */

/** "Women", "Men": the office's name for a side, and the shop's on the closed-side page. */
export function sideName(side: Side): 'Women' | 'Men' {
  return side === 'men' ? 'Men' : 'Women'
}

/** "women’s", "men’s": the words that describe the clothes ("men’s clothing"). */
export function sidePossessive(side: Side): string {
  return side === 'men' ? 'men’s' : 'women’s'
}

export interface HelpfulLink {
  label: string
  href: string
}

/**
 * The ordinary 404 page's links: New in, the first category with items (`firstCategory`), or else
 * Sale, each while it is on the shop (`shown`, by the name it has), Track an order and customer care.
 */
export function notFoundLinks(scope: ShopScope, shown: readonly { slug: string; name: string }[], firstCategory?: { name: string; slug: string } | null): HelpfulLink[] {
  const side = scope.only ?? 'men'
  const collections = [shown.find((c) => c.slug === 'new-in'), firstCategory ?? shown.find((c) => c.slug === 'sale')]
  return [
    ...collections.flatMap((c) => (c ? [{ label: c.name, href: `/${side}/${c.slug}` }] : [])),
    { label: 'Track an order', href: '/track' },
    { label: 'Contact customer care', href: '/help/contact' },
  ]
}

/** The search page's lede with nothing typed. */
export function searchLede(): string {
  return 'Search by name, fabric or colour.'
}

/** The search page's meta description: the shop sells men's clothing only (STITCHFORD.md §3). */
export function searchDescription(name: string): string {
  return `Search men’s clothing at ${name} by name, fabric or colour.`
}

/** The first crumb of a collection or product page: "Home", the home page at the bare address. */
export function breadcrumbRoot(): { label: string; href: string } {
  return { label: 'Home', href: '/' }
}
