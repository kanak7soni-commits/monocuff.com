/**
 * Which sides the shop sells (spec/SIDES.md §2): the state of the shop worked out from
 * `settings.sides`, and the pure rules everything else follows. Pure and unit tested
 * (tests/unit/sides*.test.ts).
 *
 * - **The scope** (`scopeOf`): `both`, `women` (Women only) or `men` (Men only), with the sides open,
 *   the one side open (`only`) and the side that is off (`closed`).
 * - **The sellable rule** (§2.4, `sellableSides`, `isSideOpen`): a product is sold while it is active
 *   and its side is open; a unisex piece while either side is. The catalogue reads in
 *   src/server/catalog.ts apply it in SQL, the "shown" rules in src/lib/site/shown.ts in code.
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

/** The scope of a state ('women': Women only). */
export function scopeForState(state: ShopState): ShopScope {
  return scopeOf({ women: state !== 'men', men: state !== 'women' })
}

/** Both sides open: the shop as it always was. */
export const BOTH_OPEN: ShopScope = scopeForState('both')

/** The setting with one side turned on or off (the office's dialog and preview, §20). */
export function sidesWith(scope: ShopScope, side: Side, open: boolean): SidesSettings {
  const now = { women: scope.open.includes('women'), men: scope.open.includes('men') }
  return { ...now, [side]: open }
}

/** Whether a product of this side is on sale in this state: unisex pieces while either side is open. */
export function isSideOpen(side: ProductSide, scope: ShopScope): boolean {
  return side === 'unisex' || scope.open.includes(side)
}

/** The product sides on sale in this state (the sellable rule's SQL filter: `products.side in (…)`). */
export function sellableSides(scope: ShopScope): ProductSide[] {
  return [...scope.open, 'unisex']
}

/** Whether a journal story for this journal ('both', 'women' or 'men') is shown in this state. */
export function isStorySideOpen(side: Side | 'both', scope: ShopScope): boolean {
  return side === 'both' || scope.open.includes(side)
}

/**
 * The side whose collections a product is listed under: its own, and for a unisex piece the side
 * open (Women while both are, as the shop always listed it).
 */
export function listedSide(side: ProductSide, scope: ShopScope): Side {
  if (side !== 'unisex') return side
  return scope.only ?? 'women'
}

/** The home a visitor starts on: the one side open, else the side they last browsed, else Women (§17.3). */
export function homeSide(scope: ShopScope, remembered: Side | null): Side {
  return scope.only ?? remembered ?? 'women'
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
  if (has.has('both') && has.has('women')) return 'Shown while the shop sells women'
  if (has.has('both') && has.has('men')) return 'Shown while the shop sells men'
  if (has.has('women') && has.has('men')) return 'Shown while the shop sells one side'
  if (has.has('both')) return 'Shown only while the shop sells women and men'
  if (has.has('women')) return 'Shown only while the shop sells women only'
  return 'Shown only while the shop sells men only'
}

/** A condition as stored: absent when every state is ticked, else the states in a fixed order. */
export function normaliseShownWhen(when: readonly ShopState[] | undefined | null): ShopState[] | undefined {
  if (!when) return undefined
  const has = new Set(when)
  if (SHOP_STATES.every((s) => has.has(s))) return undefined
  return SHOP_STATES.filter((s) => has.has(s))
}

/* ───────────────────────── Addresses (§12.5, §17) ───────────────────────── */

/** The path of an address, without its query and fragment ("/men/knitwear?sort=new" → "/men/knitwear"). */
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
 * open side's own words are dropped ("Women’s coats" looks for "coats" in a women's shop); a query
 * made only of them (`everything`) lists every piece on sale. The closed side's words stay, so
 * "men’s coats" in a women's shop finds nothing.
 */
export function searchTerms(query: string, scope: ShopScope): { text: string; everything: boolean } {
  const text = query.trim()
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

/** "women’s", "men’s": the words that describe the clothes ("We are not selling men’s clothing at present."). */
export function sidePossessive(side: Side): string {
  return side === 'men' ? 'men’s' : 'women’s'
}

export interface HelpfulLink {
  label: string
  href: string
}

/** The four routes back into the shop on the ordinary 404 page with both sides open (the NotFound board). */
export const NOT_FOUND_LINKS_BOTH: readonly HelpfulLink[] = [
  { label: 'New in for women', href: '/women/new-in' },
  { label: 'New in for men', href: '/men/new-in' },
  { label: 'Women’s coats & jackets', href: '/women/coats-jackets' },
  { label: 'Contact client services', href: '/help/contact' },
]

/**
 * The ordinary 404 page's four links (§10.3): with both sides open, the board's; with one, New in,
 * the open side's first category with items (`firstCategory`), Gift cards and Contact client
 * services. Four rows always, so the layout never changes.
 */
export function notFoundLinks(scope: ShopScope, firstCategory?: { name: string; slug: string } | null): HelpfulLink[] {
  if (!scope.only) return [...NOT_FOUND_LINKS_BOTH]
  const side = scope.only
  return [
    { label: 'New in', href: `/${side}/new-in` },
    firstCategory ? { label: firstCategory.name, href: `/${side}/${firstCategory.slug}` } : { label: 'Sale', href: `/${side}/sale` },
    { label: 'Gift cards', href: '/gift-cards' },
    { label: 'Contact client services', href: '/help/contact' },
  ]
}

/**
 * The request header src/proxy.ts adds when it answers an address of the side that is off with the
 * 404 page (`/_not-found`): its value is the side, and the page then says that side is not sold at
 * present (§10.4). Honoured only while that side is in fact off.
 */
export const UNAVAILABLE_HEADER = 'x-shop-closed-side'

/** The closed-side page's words (§10.4), for an address of the side that is off. */
export function closedSidePage(closed: Side): { title: string; description: string; lede: string; links: HelpfulLink[] } {
  const open = otherSide(closed)
  const sentence = `We are not selling ${sidePossessive(closed)} clothing at present.`
  return {
    title: 'This page is not available',
    description: sentence,
    lede: `${sentence} Orders already placed are delivered, returned and repaired as usual.`,
    links: [
      { label: `Shop ${sidePossessive(open)} clothing`, href: `/${open}` },
      { label: 'Gift cards', href: '/gift-cards' },
      { label: 'Track an order', href: '/track' },
      { label: 'Contact client services', href: '/help/contact' },
    ],
  }
}

/** The search page's lede with nothing typed (§8): "across women and men" only while both sides are open. */
export function searchLede(scope: ShopScope): string {
  return scope.only ? 'Search by name, fabric or colour.' : 'Search by name, fabric or colour, across women and men.'
}

/** The search page's meta description (§8): the clothes of the side open, never a pair of sides with one. */
export function searchDescription(name: string, scope: ShopScope): string {
  if (scope.only === 'women') return `Search ${name} for women’s coats, knitwear, dresses and accessories.`
  if (scope.only === 'men') return `Search ${name} for men’s coats, knitwear, tailoring and accessories.`
  return `Search ${name} for coats, knitwear, tailoring and accessories, across women and men.`
}

/** The first crumb of a collection or product page (§3, §6, §7): the side's name with both open, "Home" with one. */
export function breadcrumbRoot(side: Side, scope: ShopScope): { label: string; href: string } {
  return { label: scope.only ? 'Home' : sideName(side), href: `/${side}` }
}
