/**
 * The home page's hero (design/brand/imagery.md, STITCHFORD.md §2.7): one detail, large, the cuff of a
 * sky Oxford shirt closed with its white button, the button cross-stitched in madras green, the one
 * place the brand colour touches the shirt. A sleeve enters from the top edge, leaning about 7°, with
 * its placket and small button and two pleats where it meets the cuff; the cuff has rounded corners,
 * its edge-stitching and the end of its overlap. Drawn in the house style of the technical drawings:
 * ink lines of one weight (finer for stitching), the cloth a flat sky, on marker paper with its dot
 * grid. The button sits a little left of centre, low, as in the mock (design/brand/mock-desktop.png),
 * with the upper right left calm, so the 4 : 5 frame beside the headline and the phone's wide crop
 * (home.module.css; the starting crop is in src/content/campaign.ts) both keep it whole. Words never
 * sit on it. scripts/drawings/write.ts writes it to public/images/drawings/shirt-cuff.svg; the copy
 * rules keep customer words from naming the green thread until production sews it (STITCHFORD.md §2.6).
 * Pure.
 */

export const CUFF_WIDTH = 1600
export const CUFF_HEIGHT = 2000

/** What the drawing shows, for the hero's alt text. */
export const CUFF_ALT = 'Drawing of the cuff of a sky blue Oxford shirt, closed with a single white button'

export interface CuffColours {
  ink: string
  /** The cloth: sky. */
  cloth: string
  /** The button: poplin. */
  button: string
  /** The cross-stitch through the cuff button: madras green. */
  thread: string
  /** Marker paper and its dots (rule). */
  paper: string
  dots: string
}

/**
 * The drawing's parts in the cuff's own frame, upright: the cuff's lower edge centred on the origin,
 * the sleeve rising to y −2600 (well above the frame), so it can be turned and placed as a whole.
 */
const CUFF = {
  /** The cuff band: rounded lower corners. */
  band: 'M-320 -340 L320 -340 L320 -72 Q320 0 248 0 L-248 0 Q-320 0 -320 -72 Z',
  /** Its edge-stitching, 22 units in. */
  stitch: 'M-298 -318 L298 -318 L298 -72 Q298 -22 248 -22 L-248 -22 Q-298 -22 -298 -72 Z',
  /** The end of the overlap, with its own line of stitching. */
  overlap: 'M-262 -340 L-262 0',
  overlapStitch: 'M-240 -318 L-240 -22',
  /** The sleeve, widening up out of the frame. */
  sleeve: 'M-285 -340 L-420 -2600 L400 -2600 L285 -340 Z',
  /** The sleeve placket with its pointed top, its stitching and the bar across its top. */
  placket: 'M-205 -340 L-205 -930 L-165 -992 L-125 -930 L-125 -340',
  placketStitch: 'M-193 -340 L-193 -925 L-165 -968 L-137 -925 L-137 -340 M-193 -880 L-137 -880',
  /** Two pleats where the sleeve is gathered into the cuff. */
  pleats: 'M58 -340 C60 -420 64 -500 70 -566 M138 -340 C141 -410 145 -470 150 -522',
} as const

const BUTTON = { x: -175, y: -170, r: 64, rim: 50, hole: 8, holeAt: 16 }
const SMALL_BUTTON = { x: -165, y: -472, r: 26, hole: 3.6, holeAt: 7 }

/** Where the cuff's frame is placed: turned 7° anticlockwise, the button at about (46%, 72%). */
const PLACE = { x: 930, y: 1587, turn: -7 }

/** The marker paper's dot grid: a dot every 100 units, half a step in from the edges. */
const DOT_STEP = 100

function holes(b: { x: number; y: number; hole: number; holeAt: number }, colour: string, fill: string): string {
  return [-1, 1]
    .flatMap((dx) => [-1, 1].map((dy) => `<circle cx="${b.x + dx * b.holeAt}" cy="${b.y + dy * b.holeAt}" r="${b.hole}" fill="${fill}" stroke="${colour}" stroke-width="2.5"/>`))
    .join('')
}

/** The hero drawing as an SVG file. */
export function cuffSvg(c: CuffColours): string {
  const b = BUTTON
  const cross = `M${b.x - b.holeAt} ${b.y - b.holeAt} L${b.x + b.holeAt} ${b.y + b.holeAt} M${b.x + b.holeAt} ${b.y - b.holeAt} L${b.x - b.holeAt} ${b.y + b.holeAt}`
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CUFF_WIDTH} ${CUFF_HEIGHT}" width="${CUFF_WIDTH}" height="${CUFF_HEIGHT}" role="img" aria-labelledby="title">`,
    `<title id="title">${CUFF_ALT}</title>`,
    `<defs><pattern id="dots" width="${DOT_STEP}" height="${DOT_STEP}" patternUnits="userSpaceOnUse"><circle cx="${DOT_STEP / 2}" cy="${DOT_STEP / 2}" r="3.2" fill="${c.dots}"/></pattern></defs>`,
    `<rect width="${CUFF_WIDTH}" height="${CUFF_HEIGHT}" fill="${c.paper}"/>`,
    `<rect width="${CUFF_WIDTH}" height="${CUFF_HEIGHT}" fill="url(#dots)"/>`,
    `<g transform="translate(${PLACE.x} ${PLACE.y}) rotate(${PLACE.turn})" fill="none" stroke="${c.ink}" stroke-linejoin="round" stroke-linecap="round">`,
    // The sleeve first, so the cuff lies over its gathered end.
    `<path d="${CUFF.sleeve}" fill="${c.cloth}" stroke-width="7"/>`,
    `<path d="${CUFF.pleats}" stroke-width="5"/>`,
    `<path d="${CUFF.placket}" fill="${c.cloth}" stroke-width="5"/>`,
    `<path d="${CUFF.placketStitch}" stroke-width="3.5" stroke-dasharray="16 12"/>`,
    `<circle cx="${SMALL_BUTTON.x}" cy="${SMALL_BUTTON.y}" r="${SMALL_BUTTON.r}" fill="${c.button}" stroke-width="5"/>`,
    holes(SMALL_BUTTON, c.ink, c.cloth),
    `<path d="${CUFF.band}" fill="${c.cloth}" stroke-width="7"/>`,
    `<path d="${CUFF.stitch}" stroke-width="3.5" stroke-dasharray="16 12"/>`,
    `<path d="${CUFF.overlap}" stroke-width="5"/>`,
    `<path d="${CUFF.overlapStitch}" stroke-width="3.5" stroke-dasharray="16 12"/>`,
    // The cuff button: white, its rim, and the madras-green cross through its four holes.
    `<circle cx="${b.x}" cy="${b.y}" r="${b.r}" fill="${c.button}" stroke-width="6"/>`,
    `<circle cx="${b.x}" cy="${b.y}" r="${b.rim}" stroke-width="3"/>`,
    holes(b, c.ink, c.cloth),
    `<path d="${cross}" stroke="${c.thread}" stroke-width="9"/>`,
    '</g>',
    '</svg>',
    '',
  ].join('\n')
}
