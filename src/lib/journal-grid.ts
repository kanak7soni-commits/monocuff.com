/**
 * The journal index's tiles by count (spec/SIDES.md §11.1, decision 16): `n` tiles after the lead.
 * No row is left with an empty column, and from 1080 px no tile's photograph is taller than the
 * lead's (3 : 2 at seven twelfths of the row): two tiles have 3 : 2 photographs, three square ones.
 * Four tiles (the journal with both sides open) are as built: four columns, 4 : 5. Pure and unit
 * tested (tests/unit/sides-layouts.test.ts).
 *
 * | n          | below 768                     | 768–1079                               | 1080+                          |
 * | 1          | across both columns, 3 : 2    | across the row, photograph beside      | the same, 7 : 5 as the lead    |
 * | 2          | two columns, 4 : 5            | two columns, 4 : 5                     | two columns, 3 : 2             |
 * | 3          | two; the last across, 3 : 2   | three columns, 4 : 5                   | three columns, square          |
 * | 4          | two                           | two                                    | four, 4 : 5                    |
 * | 5 or more  | two; an odd last across       | two; an odd last across, beside        | four                           |
 *
 * Each tile's `sizes` comes with its frame's shape at each width (`framesFor`), so a landscape
 * photograph is fetched wide enough for a portrait frame and no wider for a landscape one.
 */

export interface JournalGrid {
  /** The grid's classes in the journal stylesheet (none: as built). */
  classes: ('gridOne' | 'gridTwo' | 'gridThree' | 'gridOddLast')[]
  /** Columns from 1080 px: min(n, 4). */
  desktopColumns: number
  /** Columns from 768 to 1079 px. */
  tabletColumns: number
  /** The photograph's shape from 1080 px, width over height. */
  desktopAspect: number
  /** The `sizes` of the tile at this position (0-based). */
  sizesFor: (position: number) => string
  /**
   * The shape of the tile's photograph frame (width over height) for each entry of
   * `sizesFor(position)`, in the same order: a 3 : 2 photograph fills a 4 : 5 tile but not a 3 : 2
   * one, so the file fetched depends on the frame at each width (`coverSizes`).
   */
  framesFor: (position: number) => readonly number[]
}

const BUILT_SIZES = '(min-width: 1440px) 310px, (min-width: 1080px) 22vw, 44vw'
const PORTRAIT = 4 / 5
const LANDSCAPE = 3 / 2

export function journalGrid(n: number): JournalGrid {
  const desktopColumns = Math.min(Math.max(n, 1), 4)
  if (n === 1) {
    return {
      classes: ['gridOne'],
      desktopColumns,
      tabletColumns: 1,
      desktopAspect: 3 / 2,
      sizesFor: () => '(min-width: 1440px) 750px, (min-width: 1080px) 54vw, (min-width: 768px) 54vw, 92vw',
      framesFor: () => [LANDSCAPE],
    }
  }
  if (n === 2) {
    return {
      classes: ['gridTwo'],
      desktopColumns,
      tabletColumns: 2,
      desktopAspect: 3 / 2,
      sizesFor: () => '(min-width: 1440px) 644px, (min-width: 1080px) 45vw, 44vw',
      // 3 : 2 from 1080 px; the usual portrait tiles below.
      framesFor: () => [LANDSCAPE, LANDSCAPE, PORTRAIT],
    }
  }
  if (n === 3) {
    // Square from 1080 px and portrait on tablets, so the two widths are given apart; on phones the
    // third goes across both columns at 3 : 2.
    return {
      classes: ['gridThree'],
      desktopColumns,
      tabletColumns: 3,
      desktopAspect: 1,
      sizesFor: (position) =>
        position === 2
          ? '(min-width: 1440px) 421px, (min-width: 1080px) 30vw, (min-width: 768px) 30vw, 92vw'
          : '(min-width: 1440px) 421px, (min-width: 1080px) 30vw, (min-width: 768px) 30vw, 44vw',
      framesFor: (position) => [1, 1, PORTRAIT, position === 2 ? LANDSCAPE : PORTRAIT],
    }
  }
  const odd = n > 4 && n % 2 === 1
  return {
    classes: odd ? ['gridOddLast'] : [],
    desktopColumns,
    tabletColumns: 2,
    desktopAspect: 4 / 5,
    sizesFor: (position) => (odd && position === n - 1 ? '(min-width: 1440px) 310px, (min-width: 1080px) 22vw, (min-width: 768px) 46vw, 92vw' : BUILT_SIZES),
    // An odd last tile is 3 : 2 across the row below 1080 px (beside its words on tablets).
    framesFor: (position) => (odd && position === n - 1 ? [PORTRAIT, PORTRAIT, LANDSCAPE, LANDSCAPE] : [PORTRAIT]),
  }
}
