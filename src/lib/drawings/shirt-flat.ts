/**
 * The shirt laid flat with the measuring tape (STITCHFORD.md §2.6: the tape, in the chest measurements
 * of the shirt chart): the size guide drawer draws it inline (src/ui/SizeGuideDrawer/ShirtFlat.tsx)
 * and the help page's "How to measure" shows it as a file (public/images/drawings/measuring-a-shirt.svg,
 * written by scripts/drawings/write.ts from `measuringShirtSvg`), so both are the same drawing. Its
 * frame and points are each product's technical drawing's (public/images/products/<slug>/flat.svg,
 * from scripts/shirtgen): A chest, from armpit to armpit, where the tape lies; B length; C sleeve;
 * D shoulder. Ink lines, the measures in the thread colour, the tape in the neck label's sky with a
 * tick every 5 cm and a longer one every 10 cm, drawn to the scale of a size M's chest; the file lies
 * on marker paper with its dot grid, as the drawer's paper does. Pure.
 */

export const FLAT_WIDTH = 340
export const FLAT_HEIGHT = 440

/**
 * The file's paper is wider than the drawing by this much at each side, so the left cuff and the
 * marker at B clear its edges as the drawer's padded paper lets them (the drawing itself reaches
 * from 4 to 339.8 of its 340 units across; the top and foot of the paper are clear already).
 */
export const FLAT_FILE_MARGIN = 12
export const FLAT_FILE_WIDTH = FLAT_WIDTH + 2 * FLAT_FILE_MARGIN

/** The shirt's outline and details, in ink. */
export const FLAT_OUTLINE = {
  /** Body and sleeves: shoulders, sleeves out to the cuffs, side seams and the curved hem. */
  body: 'M134 116 L90 128 L4 300 L32 312 L80 200 L82 309 C86 330 114 346 157 349 C200 346 228 330 232 309 L234 200 L282 312 L310 300 L224 128 L180 116',
  /** Collar: the stand behind, and the two points over the placket. */
  collar: 'M134 116 C146 109 168 109 180 116 L178 150 L157 135 L136 150 Z',
  collarStand: 'M157 135 L157 143',
  placket: 'M153.7 143 L153.7 346 M160.3 143 L160.3 346',
  cuffs: 'M274 296 L302 284 M40 296 L12 284',
} as const

export type MeasurePoint = 'A' | 'B' | 'C' | 'D'

/** Each point's dashed measure, its marker and its letter. */
export const MEASURES: Record<MeasurePoint, { line: string; marker: { x: number; y: number; r: number }; letter: { x: number; y: number } }> = {
  A: { line: 'M80 199.5 L234 199.5', marker: { x: 157, y: 199.5, r: 15 }, letter: { x: 157, y: 205.5 } },
  B: { line: 'M326 116 L326 349', marker: { x: 326, y: 232, r: 13 }, letter: { x: 326, y: 238 } },
  C: { line: 'M234 128 L306 288', marker: { x: 270, y: 208, r: 15 }, letter: { x: 270, y: 214 } },
  D: { line: 'M90 128 L90 97.8 L224 97.8 L224 128', marker: { x: 157, y: 97.8, r: 15 }, letter: { x: 157, y: 103.8 } },
}

export const MEASURE_ORDER: readonly MeasurePoint[] = ['A', 'B', 'C', 'D']

/**
 * The tape laid across the chest at A: from its metal end at the left armpit, past the right one.
 * A size M's chest measures about 54 cm across, so a centimetre is 154 / 54 units.
 */
export const TAPE = {
  /** The tape's left end (its metal tab) and its right end. */
  x0: 74,
  x1: 246,
  /** Its top and bottom edges: 11 units wide, centred on A. */
  y0: 194,
  y1: 205,
  /** Where the scale's 0 is: the left armpit, where A starts. */
  zero: 80,
  /** Units in a centimetre. */
  cm: 154 / 54,
} as const

/** The tape's ticks: one every 5 cm from the armpit, every 10 cm a long one. */
export function tapeTicks(): { x: number; long: boolean }[] {
  const ticks: { x: number; long: boolean }[] = []
  for (let cm = 5; TAPE.zero + cm * TAPE.cm < TAPE.x1 - 2; cm += 5) {
    ticks.push({ x: Math.round((TAPE.zero + cm * TAPE.cm) * 10) / 10, long: cm % 10 === 0 })
  }
  return ticks
}

/** A tick as a path: a long one crosses two thirds of the tape, a short one a third, from its top edge. */
export function tickPath(tick: { x: number; long: boolean }): string {
  const length = ((TAPE.y1 - TAPE.y0) * (tick.long ? 2 : 1)) / 3
  return `M${tick.x} ${TAPE.y0} L${tick.x} ${Math.round((TAPE.y0 + length) * 10) / 10}`
}

/** The tape's metal end, at the armpit. */
export const TAPE_END = `M${TAPE.x0} ${TAPE.y0 - 1} L${TAPE.zero} ${TAPE.y0 - 1} L${TAPE.zero} ${TAPE.y1 + 1} L${TAPE.x0} ${TAPE.y1 + 1} Z`

/** The colours of the drawing as a file: tokens.css's named colours (src/lib/site/appearance.ts dyeBookFrom). */
export interface FlatColours {
  ink: string
  thread: string
  paper: string
  /** The marker paper's dots: rule. */
  dots: string
  tag: string
}

/**
 * The marker paper's dot grid, as the drawer's paper draws it (public/textures/marker-dots.svg under
 * src/ui/PatternPaper): a dot of radius 1.5 every 38 units, one centimetre where the file is shown at
 * its own size, with a dot at the centre, as the drawer's paper centres its grid.
 */
export const FLAT_DOTS = { step: 38, r: 1.5 } as const

/** "Drawing of a shirt laid flat …, marked A for chest, B for length, C for sleeve and D for shoulder" */
export const MEASURING_SHIRT_ALT =
  'Drawing of a shirt laid flat with a tape measure across the chest, marked A for chest, B for length, C for sleeve and D for shoulder'

/** The drawing as an SVG file, with every point and the tape across A, on marker paper with a margin at each side. */
export function measuringShirtSvg(colours: FlatColours): string {
  const measures = MEASURE_ORDER.map((p) => MEASURES[p])
  const ticks = tapeTicks()
    .map((tick) => `<path d="${tickPath(tick)}"/>`)
    .join('')
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${FLAT_FILE_WIDTH} ${FLAT_HEIGHT}" width="${FLAT_FILE_WIDTH}" height="${FLAT_HEIGHT}" fill="none" stroke="${colours.ink}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" role="img" aria-labelledby="title">`,
    `<title id="title">${MEASURING_SHIRT_ALT}</title>`,
    `<defs><pattern id="dots" x="${FLAT_FILE_WIDTH / 2 - FLAT_DOTS.step / 2}" y="${FLAT_HEIGHT / 2 - FLAT_DOTS.step / 2}" width="${FLAT_DOTS.step}" height="${FLAT_DOTS.step}" patternUnits="userSpaceOnUse"><circle cx="${FLAT_DOTS.step / 2}" cy="${FLAT_DOTS.step / 2}" r="${FLAT_DOTS.r}" fill="${colours.dots}" stroke="none"/></pattern></defs>`,
    `<rect width="${FLAT_FILE_WIDTH}" height="${FLAT_HEIGHT}" fill="${colours.paper}" stroke="none"/>`,
    `<rect width="${FLAT_FILE_WIDTH}" height="${FLAT_HEIGHT}" fill="url(#dots)" stroke="none"/>`,
    `<g transform="translate(${FLAT_FILE_MARGIN} 0)">`,
    `<path d="${FLAT_OUTLINE.body}"/>`,
    `<path d="${FLAT_OUTLINE.collar}"/>`,
    `<path d="${FLAT_OUTLINE.collarStand}"/>`,
    `<path d="${FLAT_OUTLINE.placket}"/>`,
    `<path d="${FLAT_OUTLINE.cuffs}"/>`,
    `<g stroke="${colours.thread}" stroke-dasharray="5 5">${measures.map((m) => `<path d="${m.line}"/>`).join('')}</g>`,
    `<g stroke-width="1.1"><path d="M${TAPE.x0} ${TAPE.y0} L${TAPE.x1} ${TAPE.y0} L${TAPE.x1} ${TAPE.y1} L${TAPE.x0} ${TAPE.y1} Z" fill="${colours.tag}"/><path d="${TAPE_END}" fill="${colours.ink}"/>${ticks}</g>`,
    `<g stroke="${colours.thread}" fill="${colours.paper}">${measures.map((m) => `<circle cx="${m.marker.x}" cy="${m.marker.y}" r="${m.marker.r}"/>`).join('')}</g>`,
    // A file cannot load the page's fonts, so the letters take a plain sans.
    `<g fill="${colours.thread}" stroke="none" font-family="'Helvetica Neue', Arial, sans-serif" font-size="17" font-weight="500" text-anchor="middle">${MEASURE_ORDER.map((p) => `<text x="${MEASURES[p].letter.x}" y="${MEASURES[p].letter.y}">${p}</text>`).join('')}</g>`,
    '</g>',
    '</svg>',
    '',
  ].join('\n')
}
