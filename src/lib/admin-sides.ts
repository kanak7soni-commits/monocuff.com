/**
 * The office's marks for a piece of a side that is off: under a product's status, on the product
 * editor, in the journal's list, beside a fabric and beside Notify me counts. The shop sells men
 * only (STITCHFORD.md §3) and the office has no screen to turn a side on or off, so they show only for
 * a row still filed under women, which the starting catalogue has none of. Pure and unit tested
 * (tests/unit/sides-office.test.ts).
 */

import { sideName, sidePossessive, type Side } from './sides'

/** Under a product's status while its side is off: "Not on sale while Women is hidden". */
export function notOnSaleLine(closed: Side): string {
  return `Not on sale while ${sideName(closed)} is hidden`
}

/** The product editor's banner while its side is off. */
export function productBanner(closed: Side): string {
  const S = sideName(closed)
  return `${S} is hidden, so this product is not on sale. Saved changes will appear when ${S} is visible again.`
}

/** In place of "View in shop" while the side is off. */
export function notOnShopLine(closed: Side): string {
  return `Not in the shop while ${sideName(closed)} is hidden`
}

/** A document of the closed side (a story) in its list. */
export const OFF_FOR_CUSTOMERS = 'Hidden: customers cannot see this'

/** A fabric hidden with the side: "Hidden: all its products are women’s, and Women is hidden." */
export function hiddenFabricLine(closed: Side): string {
  return `Hidden: all its products are ${sidePossessive(closed)}, and ${sideName(closed)} is hidden.`
}

/** Notify me counts of a closed side's sizes: "waiting for Women". */
export function waitingForLine(closed: Side): string {
  return `waiting for ${sideName(closed)}`
}

/** Publishing a draft of a closed side's product. */
export function publishWhileOffLine(closed: Side): string {
  return `It will go on sale when ${sideName(closed)} is visible.`
}
