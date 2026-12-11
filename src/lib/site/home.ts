/**
 * The home pages' rules, shared by the shop (src/app/(shop)/[side]), the staff preview and the
 * office's editors (Site, Home pages), so all three agree: the chalk-marked word of the headline,
 * which of an editor's picks the page shows, the stand-ins for a pick that is no longer shown
 * (spec/SIDES.md §5.4), and the layout each band takes for the number of things it holds (§5.1,
 * §5.2, §5). Pure and unit tested (tests/unit/site-chome.test.ts).
 *
 * "Shown" is decided by src/lib/site/shown.ts (`isProductShown`, `isStoryShown`); these functions
 * take the result as sets of addresses, so they never decide it themselves.
 */

import type { OneSideWording } from '@/content/types'
import { oneSide, sideOfPath, type ShopScope, type Side } from '@/lib/sides'
import { heightLabel } from '@/lib/sizes'
import type { StorySide } from './shown'

/**
 * A side's home page title when its stored value has none (one stored before the title was
 * editable). The shop sells men's shirts only (MONOCUFF.md §3): the dormant women's home page
 * carries the same neutral title, never a women's one.
 */
export function defaultHomeTitle(): string {
  return 'Men’s shirts'
}

/** The document key of a side's home page. */
export function homeKey(side: Side): 'home.women' | 'home.men' {
  return side === 'men' ? 'home.men' : 'home.women'
}

/* ───────────────────────── The headline and its chalk mark ───────────────────────── */

const EDGE = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu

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

/** Why a chalk word cannot be saved, or null: it must be one of the headline's words, exactly as written. */
export function chalkProblem(text: string, chalk: string): string | null {
  if (!chalk.trim()) return 'Choose the word the chalk mark goes under.'
  if (!headlineWords(text).includes(chalk.trim())) return 'The chalk mark goes under a word of the headline. Choose the marked word from the headline’s words, written as the headline has it.'
  return null
}

const isWordCharacter = (character: string | undefined) => Boolean(character && /[\p{L}\p{N}]/u.test(character))

/**
 * The headline split around its chalk-marked word: the first place the word stands whole ("travel"
 * in "Coats for winter and travel", never inside "travelling"). Null when it is not there, and the
 * headline is then shown without a mark.
 */
export function splitHeadline(text: string, chalk: string): { before: string; word: string; after: string } | null {
  const word = chalk.trim()
  if (!word) return null
  let from = 0
  while (from <= text.length) {
    const at = text.indexOf(word, from)
    if (at < 0) return null
    if (!isWordCharacter(text[at - 1]) && !isWordCharacter(text[at + word.length])) {
      return { before: text.slice(0, at), word, after: text.slice(at + word.length) }
    }
    from = at + 1
  }
  return null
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
  /** Each side's collections that answer ("/women/coats-jackets", "/men/new-in"); left out, collections are not looked up. */
  collections?: ReadonlySet<string>
  /** The sides open: an address of a side that is off (its home, any collection) is not shown. Left out, every side counts as open. */
  sides?: readonly Side[]
}

/**
 * Whether a link leads somewhere shown: a product's page while the product is shown, a story's
 * while the story is, a collection while it answers, a side's pages while the side is open
 * (spec/SIDES.md §12.5). Other addresses (written pages, the shop's own pages, other sites) are
 * checked when they are saved and stay.
 */
export function addressShown(href: string, shown: ShownAddresses): boolean {
  const path = href.trim().split(/[?#]/)[0] ?? ''
  const side = sideOfPath(path)
  if (side && shown.sides && !shown.sides.includes(side)) return false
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

/** The words of the page's one filled button when its own address is not shown (SIDES.md §5.4). */
export const PRIMARY_STAND_IN = 'Shop new in'

/** The page's one filled button: as chosen, or "Shop new in" to this side's New in when its address is not shown, so the page always keeps it. */
export function primaryLink(link: HomeLink, side: Side, shown: ShownAddresses): HomeLink & { standIn: boolean } {
  if (addressShown(link.href, shown)) return { ...link, standIn: false }
  return { label: PRIMARY_STAND_IN, href: `/${side}/new-in`, standIn: true }
}

/** The second link, in the words for this state; left out when its address is not shown (the button then stands alone). */
export function secondaryLink(link: HomeLink, versions: { women?: HomeLink; men?: HomeLink } | undefined, scope: ShopScope, shown: ShownAddresses): HomeLink | null {
  const chosen = oneSide(link, versions, scope.state)
  return addressShown(chosen.href, shown) ? chosen : null
}

/** The paragraph in the words for this state. */
export function introFor(intro: string, versions: OneSideWording | undefined, scope: ShopScope): string {
  return oneSide(intro, versions, scope.state)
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

/** The gifts band shows the first two gifts on sale (SIDES.md §5.1); there is no gift card (MONOCUFF.md §5). */
export const GIFTS_SHOWN = 2

/**
 * The gifts band's form for the number of gifts shown (SIDES.md §5.1): `two`, two equal halves of
 * the row (each full width on phones); `one`, the heading and its lines beside the gift from 768 px;
 * `none`, no band at all, and no row for it under Shop by category, as nothing is left to show.
 */
export type GiftsForm = 'two' | 'one' | 'none'
export function giftsForm(count: number): GiftsForm {
  return count >= 2 ? 'two' : count === 1 ? 'one' : 'none'
}

/** Who a gift is for, above its name ("Women and men", "Men", "Women"); none while the shop sells one side, where it only told the sides apart (§5.1). */
export function giftKicker(side: 'women' | 'men' | 'unisex', scope: ShopScope): string | null {
  if (scope.only) return null
  return side === 'unisex' ? 'Women and men' : side === 'men' ? 'Men' : 'Women'
}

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
export const FABRICS_NOTE = 'Where each fabric is woven, what it weighs, and what we make from it.'

/* ───────────────────────── The journal band ───────────────────────── */

/** The stories the band can hold. */
export const JOURNAL_BAND_SIZE = 4

export interface BandStory {
  slug: string
  side: StorySide
}

/**
 * The journal band's stories (SIDES.md §5, §5.4), from the stories shown now, newest first:
 *
 * - with stories chosen in the office: those shown, in their order (a chosen story no longer shown
 *   is skipped, so the next one leads), topped up with the newest other stories to four;
 * - with none chosen: the newest story for this side (or for both) leads, then the next three.
 *
 * `rows` may hold fewer than three; with none the lead takes the band's full width.
 */
export function journalBand<S extends BandStory>(picks: readonly string[], stories: readonly S[], side: Side): { lead: S | null; rows: S[] } {
  if (picks.length) {
    const chosen: S[] = []
    for (const slug of picks) {
      const story = stories.find((s) => s.slug === slug)
      if (story && !chosen.includes(story)) chosen.push(story)
    }
    const band = [...chosen, ...stories.filter((s) => !chosen.includes(s))].slice(0, JOURNAL_BAND_SIZE)
    return { lead: band[0] ?? null, rows: band.slice(1) }
  }
  const lead = stories.find((s) => s.side === side || s.side === 'both') ?? stories[0] ?? null
  return { lead, rows: stories.filter((s) => s !== lead).slice(0, JOURNAL_BAND_SIZE - 1) }
}
