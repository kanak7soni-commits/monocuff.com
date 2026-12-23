/**
 * The making band's lay plan (src/ui/LayPlan; DESIGN.md §7, design/brand/motifs.md): a shirt's
 * pieces as a size M is nested on cloth 150 cm wide for cutting, in centimetres, between the cloth's
 * two selvedges (y = 0 and y = 150) and the two ends of the lay (x = 0 and x = LAY_LENGTH). As on a
 * cutting-room marker, no two pieces meet and none crosses a selvedge or the end of the lay:
 * tests/unit/lay-plan.test.ts samples every outline and checks the gaps between them.
 *
 * The back and the two fronts fill the left of the lay; the two sleeves, caps the same way, sit
 * beside them with the yokes below; the cuffs, the pocket, the collars and their bands fill the
 * right. Every path is written in absolute M, L, C, Q and Z commands, which `outlines` (./outline.ts) reads.
 */

import { outlines, type Point } from './outline'

/** Where the lay ends: the second dashed line across the cloth. */
export const LAY_LENGTH = 190
/** The cloth's width, from selvedge to selvedge. */
export const LAY_WIDTH = 150

/** The four cuff pieces, one above the other at the right of the lay. */
const CUFF_TOPS = [2, 11, 20, 29]

/** Each kind of piece; a kind cut more than once holds one outline for each cut. */
export const LAY_PIECES = {
  back: 'M2 12 C10 12 18 8 20 2 L72 2 C80 8 84 20 84 33 C84 46 80 58 72 64 L20 64 C18 58 10 54 2 54 Z',
  frontLeft: 'M2 72 C12 72 18 70 20 66 L70 66 C76 70 80 76 82 84 L82 100 L10 100 C10 94 7 90 2 89 Z',
  frontRight: 'M2 130 C12 130 18 132 20 136 L70 136 C76 132 80 126 82 118 L82 102 L10 102 C10 108 7 112 2 113 Z',
  sleeves: 'M93 4 C85 14 85 36 93 46 L155 38 L155 12 Z M93 50 C85 60 85 82 93 92 L155 84 L155 58 Z',
  yokes: 'M89 98 C103 95 131 95 145 98 L145 108 C131 105 103 105 89 108 Z M89 114 C103 111 131 111 145 114 L145 124 C131 121 103 121 89 124 Z',
  cuffs: CUFF_TOPS.map((y) => `M159 ${y} L186 ${y} L186 ${y + 5} Q186 ${y + 7} 184 ${y + 7} L161 ${y + 7} Q159 ${y + 7} 159 ${y + 5} Z`).join(' '),
  pocket: 'M166 58 L180 58 L180 70 L173 74 L166 70 Z',
  collars: 'M151 105 L155 96 L183 96 L187 105 Z M151 116 L155 107 L183 107 L187 116 Z',
  bands: 'M154 120 L184 120 Q187 122.5 184 125 L154 125 Q151 122.5 154 120 Z M154 128 L184 128 Q187 130.5 184 133 L154 133 Q151 130.5 154 128 Z',
} as const

export type LayPiece = keyof typeof LAY_PIECES

/** The grain of each large piece, along the cloth's length: the line's height and its two ends. */
export const LAY_GRAIN: readonly { piece: LayPiece; y: number; from: number; to: number }[] = [
  { piece: 'back', y: 33, from: 14, to: 66 },
  { piece: 'frontLeft', y: 84, from: 24, to: 66 },
  { piece: 'frontRight', y: 118, from: 24, to: 66 },
  { piece: 'sleeves', y: 25, from: 105, to: 145 },
  { piece: 'sleeves', y: 71, from: 105, to: 145 },
]

/** The grain lines, each with an arrowhead at both ends. */
export const LAY_GRAIN_PATH = LAY_GRAIN.map(
  ({ y, from, to }) => `M${from} ${y} L${to} ${y} M${from + 3} ${y - 1.6} L${from} ${y} L${from + 3} ${y + 1.6} M${to - 3} ${y - 1.6} L${to} ${y} L${to - 3} ${y + 1.6}`,
).join(' ')

/**
 * Notches cut into the edges (the back's at its side, each sleeve's at the middle of its seam, the
 * collar's and the band's at their centres), and the fronts' buttonholes and buttons.
 */
export const LAY_MARKS = [
  'M2 29 L5 29 M2 37 L5 37',
  [18, 30, 42, 54, 66].map((x) => `M${x} 97 L${x + 4} 97`).join(' '),
  [20, 32, 44, 56, 68].map((x) => `M${x + 1.5} 104.5 L${x + 2.5} 105.5 M${x + 2.5} 104.5 L${x + 1.5} 105.5`).join(' '),
  'M124 8 L124 11 M124 85 L124 88 M169 96 L169 99 M169 120 L169 122.5',
].join(' ')

/** Every cut piece's outline, named by its kind and its place among that kind's cuts ("sleeves 2"). */
export function layOutlines(): { name: string; outline: Point[] }[] {
  return (Object.keys(LAY_PIECES) as LayPiece[]).flatMap((piece) => {
    const shapes = outlines(LAY_PIECES[piece])
    return shapes.map((outline, index) => ({ name: shapes.length > 1 ? `${piece} ${index + 1}` : piece, outline }))
  })
}
