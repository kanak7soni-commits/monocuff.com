/**
 * Which sides the shop sells (spec/SIDES.md §2.3), as the written pages and journal stories need it:
 * the state of the shop worked out from `settings.sides`, and the two rules that let stored words
 * carry their own conditions (SIDES.md §12):
 *
 * - **"Show this when the shop sells"** (`shownWhen`): a section, list item, table row or gallery
 *   photograph lists the states it shows in ('both', 'women', 'men'); absent means always.
 * - **"Wording for one side"** (`oneSide`): the words shown instead while the shop sells only women
 *   or only men; an empty version uses the main words.
 *
 * With both sides open, every condition that includes 'both' (and every item without one) shows
 * and every main wording stands, so the shop reads exactly as it does today. Pure; the later
 * assignment that turns a side off builds the rest of SIDES.md (`isSideOpen`, `homeSide`,
 * `sideOfPath`, `getShopScope()`) on these.
 */

import type { OneSideWording, ShopState, Side } from '@/content/types'
import type { SidesSettings } from '@/lib/site/settings'

export type { OneSideWording, ShopState, Side }

export const SHOP_STATES = ['both', 'women', 'men'] as const satisfies readonly ShopState[]

export interface ShopScope {
  state: ShopState
  open: readonly Side[]
  /** The one side open, or null when both are. */
  only: Side | null
  /** The side that is off, or null when both are open. */
  closed: Side | null
}

/** The scope from the stored setting (at least one side is always open; both off reads as both). */
export function scopeOf(sides: SidesSettings): ShopScope {
  if (sides.women && !sides.men) return { state: 'women', open: ['women'], only: 'women', closed: 'men' }
  if (sides.men && !sides.women) return { state: 'men', open: ['men'], only: 'men', closed: 'women' }
  return { state: 'both', open: ['women', 'men'], only: null, closed: null }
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
