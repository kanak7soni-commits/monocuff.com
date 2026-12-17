/**
 * The short-row rule for every product rail (spec/SIDES.md §7.1, decision 28): a rail is never left
 * with an empty column. Given the rail's kind and how many cards it holds, `railPlan` says which form
 * it takes at each width, how many columns its heading block takes, and the `sizes` of its cards'
 * photographs for the columns they fill, so §7.1 lives in one place. Used by Complete the look and
 * You may also like on the product page, the wishlist's and the order confirmation's rail, and Shop
 * the story. Pure and unit tested (tests/unit/sides-rails.test.ts).
 *
 * The forms:
 * - `built`: as the rail was built (cards in its own columns, the heading as it always sat).
 * - `firstWide`: two columns, the first card across both in a 3 : 2 frame, then pairs (the gifts
 *   band's phone form): an odd count in two columns.
 * - `pairs` (Shop the story on tablets): two columns, as on phones, where the rail's three would
 *   leave its last row short (four pieces: two rows of two). An odd count of that kind takes
 *   `firstWide` instead.
 * - `spread`: the heading block takes the columns the cards leave (as New in does on the home page).
 * - `single`: New in's single form, from 1080 px: the heading in column 1, the piece's second
 *   photograph across columns 2 and 3, the card in column 4.
 * - `halves`: two halves, the heading block in the first, the card in a 4 : 3 frame in the second
 *   (the gifts band's one form).
 * - `beside` (Shop the story, one piece, phones): the card in the left column, the note and the
 *   link in the right.
 * - `stacked` (Shop the story, two pieces, phones): the heading, note and button above the cards.
 *
 * `designed: false` (both sides open: the assignment's overriding rule that the shop with both sides
 * open renders exactly as it was) gives `built` at every width, with the sizes the rails always had.
 */

export type RailKind = 'look' | 'alsoLike' | 'story'
export type RailForm = 'built' | 'firstWide' | 'pairs' | 'spread' | 'single' | 'halves' | 'beside' | 'stacked'
export type Breakpoint = 'phone' | 'tablet' | 'desktop'

export interface RailPlan {
  kind: RailKind
  count: number
  phone: RailForm
  tablet: RailForm
  desktop: RailForm
  /** The columns the heading block takes, of the rail's grid (3 on tablets for Complete the look and Shop the story, 2 for You may also like, 4 from 1080 px). */
  head: { tablet: number; desktop: number }
  /** The columns the cards take together (the rest of the grid). */
  cards: { tablet: number; desktop: number }
  /** The `sizes` of every card's photograph except the first. */
  sizes: string
  /** The `sizes` of the first card's photograph (wider in `firstWide` and `halves`). */
  firstSizes: string
  /** The `sizes` of the second photograph beside a lone card (`single`), or null. */
  featureSizes: string | null
  /** Whether the first card's frame is a landscape 3 : 2 on phones (`firstWide`). */
  firstWideOnPhone: boolean
}

/* The rails' columns as built: Complete the look 2 / 3 / 3 (beside its heading in four), You may also like 2 / 2 / 4, Shop the story 2 / 3 / 3 or 4. */
const BUILT_COLUMNS: Record<RailKind, { phone: number; tablet: number; desktop: number }> = {
  look: { phone: 2, tablet: 3, desktop: 4 },
  alsoLike: { phone: 2, tablet: 2, desktop: 4 },
  story: { phone: 2, tablet: 3, desktop: 4 },
}

/** A card's frame width as a `sizes` value, from the widest width down. */
function sizesOf(desktop1440: string, desktop: string, tablet: string, phone: string): string {
  return `(min-width: 1440px) ${desktop1440}, (min-width: 1080px) ${desktop}, (min-width: 768px) ${tablet}, ${phone}`
}

/** One column of a four-column desktop row (1312 px of content at 1440, 24 px gaps): 310 px, 23vw. */
const QUARTER = ['310px', '23vw'] as const
/** Two of four columns: 644 px, 45vw (SIDES.md §7.1). */
const HALF = ['644px', '45vw'] as const
/** Shop the story with four cards or more: one of five columns, Read next taking the fifth. */
const FIFTH = ['244px', '19vw'] as const

function tabletWidth(columns: number): string {
  return `${Math.ceil(92 / columns)}vw`
}

/** The form at each width, before the sizes are worked out. */
function formsFor(kind: RailKind, count: number, secondPhoto: boolean): Pick<RailPlan, 'phone' | 'tablet' | 'desktop'> {
  const odd = count % 2 === 1
  if (kind === 'story') {
    // Three columns on tablets as built while they fill their rows (three, six); otherwise two, as on
    // phones, so four pieces are two rows of two rather than three and a lone card (SIDES.md §7.1).
    const tablet: RailForm = count % 3 === 0 ? 'built' : odd ? 'firstWide' : 'pairs'
    if (count >= 3) return { phone: odd ? 'firstWide' : 'built', tablet, desktop: 'built' }
    if (count === 2) return { phone: 'stacked', tablet: 'spread', desktop: 'spread' }
    return { phone: 'beside', tablet: 'spread', desktop: 'spread' }
  }
  const phone: RailForm = odd ? 'firstWide' : 'built'
  if (kind === 'look') {
    // Complete the look holds two or three (it is not shown with fewer, SIDES.md §7 decision 18).
    if (count >= 3) return { phone, tablet: 'built', desktop: 'built' }
    return { phone, tablet: 'spread', desktop: 'spread' }
  }
  // You may also like: two columns on tablets, four from 1080 px.
  if (count >= 4) return { phone, tablet: 'built', desktop: 'built' }
  if (count === 3) return { phone, tablet: 'firstWide', desktop: 'spread' }
  if (count === 2) return { phone, tablet: 'built', desktop: 'spread' }
  return { phone, tablet: 'halves', desktop: secondPhoto ? 'single' : 'halves' }
}

/**
 * The plan of a rail holding `count` cards. `secondPhoto`: a lone card in You may also like has a
 * second photograph to stand beside (New in's single form from 1080 px). `designed`: whether the
 * short forms apply (false while both sides are open, so the rails stay exactly as built).
 */
export function railPlan(kind: RailKind, count: number, { secondPhoto = false, designed = true }: { secondPhoto?: boolean; designed?: boolean } = {}): RailPlan {
  const built = BUILT_COLUMNS[kind]
  const forms = designed && count > 0 ? formsFor(kind, count, secondPhoto) : { phone: 'built', tablet: 'built', desktop: 'built' } as const
  const n = Math.max(count, 1)

  // The heading block's columns and the cards' columns, of the rail's grid at each width.
  const tabletGrid = kind === 'alsoLike' ? 2 : 3
  let head = { tablet: 0, desktop: 0 }
  if (forms.tablet === 'spread') head.tablet = kind === 'story' && count === 1 ? 2 : tabletGrid - n
  if (forms.tablet === 'halves') head.tablet = 1
  if (forms.desktop === 'spread') head.desktop = kind === 'story' ? (count === 1 ? 2 : 1) : 4 - n
  if (forms.desktop === 'halves') head.desktop = 2
  if (forms.desktop === 'single') head.desktop = 1
  if (forms.desktop === 'built' && kind === 'look') head.desktop = 1
  head = { tablet: Math.max(0, head.tablet), desktop: Math.max(0, head.desktop) }
  const twoOnTablet = forms.tablet === 'pairs' || forms.tablet === 'firstWide'
  const cards = {
    tablet: forms.tablet === 'halves' ? 1 : forms.tablet === 'spread' ? n : kind === 'alsoLike' || twoOnTablet ? 2 : 3,
    desktop: forms.desktop === 'halves' ? 2 : forms.desktop === 'single' ? 1 : forms.desktop === 'spread' ? n : kind === 'look' ? 3 : 4,
  }

  // Each card's photograph: the width of the frame it fills at each width.
  const desktopCard = forms.desktop === 'halves' ? HALF : kind === 'story' && forms.desktop === 'built' && count >= 4 ? FIFTH : QUARTER
  const tabletCard = forms.tablet === 'halves' || twoOnTablet ? tabletWidth(2) : forms.tablet === 'spread' ? tabletWidth(tabletGrid) : tabletWidth(built.tablet)
  const phoneCard = forms.phone === 'beside' ? tabletWidth(2) : `${Math.ceil(92 / built.phone)}vw`
  const sizes = sizesOf(desktopCard[0], desktopCard[1], tabletCard, phoneCard)
  const firstPhone = forms.phone === 'firstWide' ? '92vw' : phoneCard
  const firstTablet = forms.tablet === 'firstWide' ? '92vw' : tabletCard
  const firstSizes = sizesOf(desktopCard[0], desktopCard[1], firstTablet, firstPhone)

  return {
    kind,
    count,
    ...forms,
    head,
    cards,
    sizes,
    firstSizes,
    featureSizes: forms.desktop === 'single' ? sizesOf(HALF[0], HALF[1], tabletWidth(2), '92vw') : null,
    firstWideOnPhone: forms.phone === 'firstWide',
  }
}

/** Whether any width leaves the rail as built (so the page can keep its own markup and classes untouched). */
export function isBuilt(plan: RailPlan): boolean {
  return plan.phone === 'built' && plan.tablet === 'built' && plan.desktop === 'built'
}

/**
 * The class names a rail's section carries for its plan (`phoneFirstWide`, `tabletSpread`,
 * `desktopSingle`…), looked up in the shared stylesheet (src/ui/RailForms). None while it is as built.
 */
export function railFormKeys(plan: RailPlan): string[] {
  if (isBuilt(plan)) return []
  return (['phone', 'tablet', 'desktop'] as const)
    .filter((bp) => plan[bp] !== 'built')
    .map((bp) => `${bp}${plan[bp].charAt(0).toUpperCase()}${plan[bp].slice(1)}`)
}

/* ───────────────────────── Search's lists by count (SIDES.md §4.6, §8, decision 15 and 31) ───────────────────────── */

/**
 * "Shop by category" in the search dialog and on /search while the shop sells one side: one list
 * without the side's name. Four rows or more flow into two columns from 768 px (`flow`, the first
 * column taking an odd extra row), filling the area the two sides' lists shared; three or fewer stay
 * one column, each row ruled above and below (`ruled`), so the list never reads as a grid with a hole.
 */
export function searchCategoryForm(rows: number): 'flow' | 'ruled' {
  return rows >= 4 ? 'flow' : 'ruled'
}

/** Search's "New in": three shirts or more as cards (as built); fewer as compact rows at every width (`rows`). */
export function newThisWeekForm(count: number): 'cards' | 'rows' {
  return count >= 3 ? 'cards' : 'rows'
}
