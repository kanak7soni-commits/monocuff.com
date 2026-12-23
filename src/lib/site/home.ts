/**
 * The home page's rules, shared by the shop (src/app/(shop)/[side]), the staff preview and the
 * office's editor (Site, Home page), so all three agree: the chalk-marked word of the headline, the
 * page's own words, the sections below the first screen and their order, which of an editor's picks
 * the page shows, the stand-ins for a pick that is no longer shown (spec/SIDES.md §5.4), and the
 * layout each band takes for the number of things it holds (§5.1, §5.2, §5). Pure and unit tested (tests/unit/site-chome.test.ts).
 *
 * "Shown" is decided by src/lib/site/shown.ts (`isProductShown`, `isStoryShown`); these functions
 * take the result as sets of addresses, so they never decide it themselves.
 */

import type { OneSideWording } from '@/content/types'
import { leadsSomewhere } from './links'
import type { HomeDocument, HomeItemsSection, HomeSection, HomeWordsSection } from './content'
import { oneSide, sideOfPath, type ShopScope, type Side } from '@/lib/sides'
import { heightLabel } from '@/lib/sizes'
import type { StorySide } from './shown'

/** The document key of a side's home page. */
export function homeKey(side: Side): 'home.women' | 'home.men' {
  return side === 'men' ? 'home.men' : 'home.women'
}

/* ───────────────────────── The headline and its chalk mark ───────────────────────── */

/** What stands at either end of a word and is no part of it. The marks on a letter are: most vowels of Hindi are written so ("कमीज़ें"). */
const EDGE = /^[^\p{L}\p{N}]+|(?:[^\p{L}\p{M}\p{N}]\p{M}*)+$/gu

/**
 * The words of a headline a chalk mark can go under, in order and each once, as written: spaces
 * split them and punctuation at either end is left off ("winter," gives "winter"), while
 * apostrophes and hyphens inside a word stay ("women’s", "hand-felled").
 */
export function headlineWords(text: string): string[] {
  const words = text
    .split(/\s+/)
    .map((word) => word.replace(EDGE, ''))
    .filter(Boolean)
  return [...new Set(words)]
}

/** Why a chalk word cannot be saved, or null: it must be one of the headline's words, exactly as written; with none, no word is underlined. */
export function chalkProblem(text: string, chalk: string): string | null {
  if (chalk.trim() && !headlineWords(text).includes(chalk.trim())) return 'The underlined word must match a word in the headline. Please choose another word.'
  return null
}

const ENDS_IN_A_WORD = /[\p{L}\p{N}]\p{M}*$/u
const STARTS_IN_A_WORD = /^[\p{L}\p{M}\p{N}]/u

/**
 * The headline split around its underlined word: the first place the word stands whole ("every" in
 * "Shirts for every occasion", never inside "everyday"). Null when it is not there, and the
 * headline is then shown without a mark.
 */
export function splitHeadline(text: string, chalk: string): { before: string; word: string; after: string } | null {
  const word = chalk.trim()
  if (!word) return null
  let from = 0
  while (from <= text.length) {
    const at = text.indexOf(word, from)
    if (at < 0) return null
    const [before, after] = [text.slice(0, at), text.slice(at + word.length)]
    if (!ENDS_IN_A_WORD.test(before) && !STARTS_IN_A_WORD.test(after)) return { before, word, after }
    from = at + 1
  }
  return null
}

/* ───────────────────────── The page's own words ───────────────────────── */

/**
 * The headings and links the page writes itself, each of which the owner can write differently (Site,
 * Home page: `words`). Left blank, the page says these. The shop adds the counts in brackets.
 */
export const HOME_WORDS = {
  look: 'Shop the look',
  newIn: 'New in',
  newInLink: 'Shop all new arrivals',
  categories: 'Shop by category',
  fabric: 'Featured fabric',
  /** Empty here: "Shop" with the fabric's name. */
  fabricLink: '',
  fabricsLink: 'All fabrics',
  assistance: 'Size assistance',
  journal: 'From the journal',
  journalLink: 'All stories',
} as const
export type HomeWord = keyof typeof HOME_WORDS

/** Every heading and link as the page says it: the owner's words, or its own where they wrote none (New in's heading: the name of the collection, `newIn`). */
export function homeWords(stored: HomeDocument['words'], newIn: string = HOME_WORDS.newIn): Record<HomeWord, string> {
  return Object.fromEntries(Object.entries({ ...HOME_WORDS, newIn }).map(([key, standard]) => [key, stored?.[key as HomeWord] || standard])) as Record<HomeWord, string>
}

/* ───────────────────────── The sections below the first screen ───────────────────────── */

/** The shop's own sections, in the order the page starts with. They can be hidden and moved, never removed. */
export const BUILT_IN_SECTIONS = ['categories', 'fabric', 'making', 'services', 'journal'] as const
export type BuiltInSection = (typeof BUILT_IN_SECTIONS)[number]

/** How many sections of their own staff can add. */
export const ADDED_SECTIONS_MAX = 8

/** What each kind of section is called in the office. */
export const SECTION_NAMES: Record<HomeSection['type'], string> = {
  categories: 'Shop by category',
  fabric: 'Featured fabric',
  making: 'Why choose us',
  services: 'Services',
  journal: 'From the journal',
  words: 'Photograph and text',
  items: 'Row of products',
}

/** A section staff added (it can be removed), not one of the shop's own. */
export function isAddedSection(section: HomeSection): section is HomeWordsSection | HomeItemsSection {
  return section.type === 'words' || section.type === 'items'
}

/**
 * Every section of the page in order, hidden ones too. A page stored before its sections could be
 * moved has the shop's own, all shown; one of the shop's own missing from a stored list (a section
 * added to the shop later) follows the others, shown.
 */
export function homeSections(stored: readonly HomeSection[] | undefined): HomeSection[] {
  const sections = [...(stored ?? [])]
  for (const type of BUILT_IN_SECTIONS) if (!sections.some((section) => section.type === type)) sections.push({ type, shown: true })
  return sections
}

/** A section staff have just added, to be written. */
export function newSection(type: 'words' | 'items'): HomeWordsSection | HomeItemsSection {
  return type === 'words'
    ? { type, shown: true, heading: '', text: undefined, button: true, place: 'left', ground: 'page' }
    : { type, shown: true, heading: '', text: undefined, from: 'picked', products: [], count: 3 }
}

/** How a row of items is set (itemsRowForm). */
export interface ItemsRowForm {
  columns: { phone: 1 | 2; tablet: 2 | 3; desktop: 3 | 4 | 5 }
  /** How many cards phones and tablets show; computers show them all. */
  phone: number
  tablet: number
  /** One or two cards: they take their own columns beside the heading, as a short New in does. */
  short: boolean
}

/**
 * A row of items with this many cards (at most six), with no row left part empty at any width: three
 * across, four or five across on computers, six in two rows of three. Phones show pairs, so an odd
 * number leaves out the last there, as New in does; tablets show four and five as two pairs.
 */
export function itemsRowForm(count: number): ItemsRowForm {
  const wide = count === 4 || count === 5
  return {
    columns: { phone: count === 1 ? 1 : 2, tablet: wide ? 2 : 3, desktop: wide ? count : 3 },
    phone: count > 1 && count % 2 ? count - 1 : count,
    tablet: count === 5 ? 4 : count,
    short: count < 3,
  }
}

/* ───────────────────────── Picks and their stand-ins (SIDES.md §5.4) ───────────────────────── */

/** The picks the page shows: those shown now, in the editor's order, at most `limit`. */
export function shownPicks(slugs: readonly string[], shown: ReadonlySet<string>, limit = Number.POSITIVE_INFINITY): string[] {
  const out: string[] = []
  for (const slug of slugs) {
    if (out.length >= limit) break
    if (shown.has(slug) && !out.includes(slug)) out.push(slug)
  }
  return out
}

/** The addresses that are shown now, by kind: products and stories by their address part, collections by their path. */
export interface ShownAddresses {
  products: ReadonlySet<string>
  stories: ReadonlySet<string>
  /** Each side's collections that answer ("/men/oxford-shirts", "/men/new-in"); left out, collections are not looked up. */
  collections?: ReadonlySet<string>
  /** The sides open: an address of a side that is off (its home, any collection) is not shown. Left out, every side counts as open. */
  sides?: readonly Side[]
  /** Every address of the parts that come and go which answers now (openAddresses() in src/server/open-addresses.ts); left out, pages and fabrics are not looked up. */
  open?: ReadonlySet<string>
}

/**
 * Whether a link leads somewhere shown: a product's page while the product is shown, a story's
 * while the story is, a collection while it answers, a side's pages while the side is open
 * (spec/SIDES.md §12.5), a page's or a fabric's while it is on the shop. Other addresses (the shop's
 * own screens, other sites) always are.
 */
export function addressShown(href: string, shown: ShownAddresses): boolean {
  const path = href.trim().split(/[?#]/)[0] ?? ''
  const side = sideOfPath(path)
  if (side && shown.sides && !shown.sides.includes(side)) return false
  if (shown.open && !leadsSomewhere(path, shown.open)) return false
  const product = /^\/products\/([^/]+)\/?$/.exec(path)
  if (product) return shown.products.has(product[1]!)
  const story = /^\/journal\/([^/]+)\/?$/.exec(path)
  if (story) return shown.stories.has(story[1]!)
  const collection = /^\/(women|men)\/[^/]+\/?$/.exec(path)
  if (collection && shown.collections) return shown.collections.has(path.replace(/\/$/, ''))
  return true
}

export interface HomeLink {
  label: string
  href: string
}

/** A link the page can draw: it leads somewhere shown, and has its words (one to a chat has neither while the shop does not offer WhatsApp: ./whatsapp.ts). */
export function linkShown<Link extends HomeLink>(link: Link | undefined, shown: ShownAddresses): Link | null {
  return link?.label.trim() && link.href.trim() && addressShown(link.href, shown) ? link : null
}

/**
 * The page's one filled button: as chosen, or `standIn` (where the shop sends a customer:
 * "Shop new arrivals", `shopLink` in src/server/standing-collections.ts) when its address is not
 * shown; none when the owner wrote none.
 */
export function primaryLink(link: HomeLink | undefined, standIn: HomeLink, shown: ShownAddresses): (HomeLink & { standIn: boolean }) | null {
  if (!link) return null
  return linkShown(link, shown) ? { ...link, standIn: false } : { ...standIn, standIn: true }
}

/** The second link, in the words for this state; left out when the owner wrote none or its address is not shown (the button then stands alone). */
export function secondaryLink(link: HomeLink | undefined, versions: { women?: HomeLink; men?: HomeLink } | undefined, scope: ShopScope, shown: ShownAddresses): HomeLink | null {
  if (!link) return null
  return linkShown(oneSide(link, versions, scope.state), shown)
}

/** The paragraph in the words for this state; empty, there is none. */
export function introFor(intro: string, versions: OneSideWording | undefined, scope: ShopScope): string {
  return intro && oneSide(intro, versions, scope.state)
}

/* ───────────────────────── The model's line under a photograph ───────────────────────── */

export interface ModelFacts {
  heightCm: number
  size: string
}

/** "The model is 5 ft 10 in (177 cm) and wears size S.": the campaign photograph's caption, from the look's first piece shown. */
export function heroModelLine(model: ModelFacts | null | undefined): string | null {
  return model ? `The model is ${heightLabel(model.heightCm)} and wears size ${model.size}.` : null
}

/**
 * A shop-the-look row's model line, from the pieces it shows: one piece, "The model is 5 ft 8 in
 * (173 cm) and wears size S."; several worn in the same size, "… and wears size S in both." ("in
 * each" for three or more); otherwise none. Non-breaking spaces keep "5 ft 8 in" and "size S" whole.
 */
export function lookModelLine(models: readonly (ModelFacts | null | undefined)[]): string | null {
  const first = models[0]
  if (!first || models.length === 0) return null
  const height = heightLabel(first.heightCm).replace(/ /g, ' ')
  if (models.length === 1) return `The model is ${height} and wears size ${first.size}.`
  const same = models.every((m) => m && m.heightCm === first.heightCm && m.size === first.size)
  return same ? `The model is ${height} and wears size ${first.size} in ${models.length === 2 ? 'both' : 'each'}.` : null
}

/* ───────────────────────── Layouts by count ───────────────────────── */

/**
 * The Shop by fabric band's form for the number of swatches (SIDES.md §5.2): `grid` for four or
 * more (as built); `beside` for two or three, the heading and a note taking the columns the
 * swatches leave from 768 px; `one`, the same, and on phones the note beside the one swatch.
 */
export type FabricsForm = 'grid' | 'beside' | 'one'
export function fabricsForm(count: number): FabricsForm {
  return count >= 4 ? 'grid' : count >= 2 ? 'beside' : 'one'
}

/** The note beside two or three swatches (SIDES.md §5.2). */
export const FABRICS_NOTE = 'Learn where each fabric is made, how much it weighs and which styles use it.'

/* ───────────────────────── New in and the fabric story ───────────────────────── */

/** How many items New in can show, and how many it starts with: three beside the headline, as the brand's mock has them, or six across the page under it. */
export const NEW_IN_COUNTS = [3, 6] as const
export const NEW_IN_SHOWN = 3

/**
 * New in's items, by address: those the owner chose that are on the shop, in their order, then the
 * newest others until it holds `count`.
 */
export function newInItems(picks: readonly string[], shown: ReadonlySet<string>, newest: readonly string[], count: number): string[] {
  const chosen = shownPicks(picks, shown, count)
  return [...chosen, ...newest.filter((slug) => !chosen.includes(slug))].slice(0, count)
}

/**
 * The fabric the fabric story tells: the one chosen in the office while a shirt is on sale in it,
 * otherwise the first fabric (in the catalogue's order) that has one, so the band never tells a
 * cloth the shop does not sell. None when no fabric has a shirt on sale: the band is left out.
 */
export function fabricStoryFor<F extends { slug: string; count: number }>(chosen: string | undefined, fabrics: readonly F[]): F | null {
  const sold = fabrics.filter((fabric) => fabric.count > 0)
  return sold.find((fabric) => fabric.slug === chosen) ?? sold[0] ?? null
}

/* ───────────────────────── The journal band ───────────────────────── */

/** The stories the band can hold, and how many it starts with. */
export const JOURNAL_BAND_SIZE = 4

export interface BandStory {
  slug: string
  side: StorySide
}

/**
 * The journal band's stories (SIDES.md §5, §5.4), from the stories shown now, newest first:
 *
 * - with stories chosen in the office: those shown, in their order (a chosen story no longer shown
 *   is skipped, so the next one leads), topped up with the newest other stories to `size`;
 * - with none chosen: the newest story for this side (or for both) leads, then the next newest.
 *
 * `rows` may hold fewer than three; with none the lead takes the band's full width.
 */
export function journalBand<S extends BandStory>(picks: readonly string[], stories: readonly S[], side: Side, size: number = JOURNAL_BAND_SIZE): { lead: S | null; rows: S[] } {
  if (picks.length) {
    const chosen: S[] = []
    for (const slug of picks) {
      const story = stories.find((s) => s.slug === slug)
      if (story && !chosen.includes(story)) chosen.push(story)
    }
    const band = [...chosen, ...stories.filter((s) => !chosen.includes(s))].slice(0, size)
    return { lead: band[0] ?? null, rows: band.slice(1) }
  }
  const lead = stories.find((s) => s.side === side || s.side === 'both') ?? stories[0] ?? null
  return { lead, rows: stories.filter((s) => s !== lead).slice(0, size - 1) }
}
