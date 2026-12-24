/**
 * Contrast between the dye book's colours (DESIGN.md §4.3): the pairs of roles that must stay
 * readable, checked for tokens.css by tests/unit/theme.test.ts and for a palette chosen in the
 * office (Settings, Appearance), which refuses one that fails and names the pair. WCAG 2.2:
 * 4.5 : 1 for text, 3 : 1 for the edges of controls. A filled button is known by its words, so it may
 * be any colour that stands out from what is behind it, a yellow among them. Pure.
 */

/** The red, green and blue of #rrggbb as amounts of light, 0 to 1. */
function lightOf(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return [r!, g!, b!]
}

/** Relative luminance of #rrggbb. */
export function luminance(hex: string): number {
  const [r, g, b] = lightOf(hex)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** The contrast ratio of two colours, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

/**
 * How far apart two colours look, in lightness and in hue together (the distance in OKLab), from 0
 * for the same colour to 1 for black and white. On the page background a yellow is 0.19 away and a
 * pale grey 0.11, though the light of the two is the same.
 */
export function colourDifference(a: string, b: string): number {
  const [x, y] = [a, b].map((hex) => {
    const [r, g, blue] = lightOf(hex)
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * blue)
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * blue)
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * blue)
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ]
  })
  return Math.hypot(...x!.map((value, i) => value - y![i]!))
}

export interface ContrastPair {
  /** The role in front ("--ink"). */
  text: string
  /** The role behind it ("--ground"). */
  ground: string
  min: number
  /** In words, for a refusal: "Muted text on the page background". */
  label: string
  /** The label names several things ("Sale prices"): "are too faint". */
  plural?: true
  /** The edges of controls, which must be seen rather than read (3 : 1). */
  edge?: true
  /** A filled button and what is behind it: `min` is how far apart the two must look (colourDifference). */
  fill?: true
}

/** The least a filled button must differ from what is behind it. */
const STANDS_OUT = 0.12

/**
 * Text roles on the light grounds, the inverse text on the dark ground, the drawings, the borders of fields, and filled
 * buttons against what is behind them. Words on the ink itself are always --surface: the inverse roles are for the dark
 * ground, which need not be dark in another palette. The words on a filled button under the pointer are not among them:
 * src/lib/site/appearance.ts gives the button a shade they can be read on.
 */
export const CONTRAST_PAIRS: readonly ContrastPair[] = [
  ...(
    [
      ['--ink', 'Text', false],
      ['--ink-muted', 'Secondary text', false],
      ['--thread-text', 'Alerts and links on hover', true],
      ['--negative', 'Error messages', true],
      ['--sale', 'Sale prices', true],
      ['--positive', '“In stock” and “Delivered”', true],
      ['--chalk', 'The line under an underlined word', false],
    ] as const
  ).flatMap(([text, label, plural]): ContrastPair[] => [
    { text, ground: '--ground', min: 4.5, label: `${label} on the page background`, ...(plural ? { plural: true as const } : {}) },
    { text, ground: '--surface', min: 4.5, label: `${label} on panels and side drawers`, ...(plural ? { plural: true as const } : {}) },
  ]),
  { text: '--ink', ground: '--tag', min: 4.5, label: 'Text on labels and badges' },
  { text: '--ink-muted', ground: '--tag', min: 4.5, label: 'Secondary text on labels and badges' },
  { text: '--sale', ground: '--tag', min: 4.5, label: 'Sale labels', plural: true },
  { text: '--ink', ground: '--surface-sunk', min: 4.5, label: 'Text on shaded panels' },
  { text: '--ink-muted', ground: '--surface-sunk', min: 4.5, label: 'Secondary text on shaded panels' },
  { text: '--surface', ground: '--ink', min: 4.5, label: 'Text on chosen sizes and filters' },
  { text: '--button-text', ground: '--button', min: 4.5, label: 'Text on filled buttons' },
  { text: '--inverse-text', ground: '--inverse', min: 4.5, label: 'Footer headings', plural: true },
  { text: '--inverse-body', ground: '--inverse', min: 4.5, label: 'Text in the footer and on dark backgrounds' },
  { text: '--inverse-muted', ground: '--inverse', min: 4.5, label: 'Secondary text in the footer' },
  { text: '--inverse-small', ground: '--inverse', min: 4.5, label: 'Small print in the footer' },
  { text: '--inverse-thread', ground: '--inverse', min: 4.5, label: 'Alerts and links on dark backgrounds', plural: true },
  { text: '--ink', ground: '--pattern-paper', min: 3, label: 'Measurement drawings', plural: true, edge: true },
  { text: '--thread-text', ground: '--pattern-paper', min: 3, label: 'The lines and letters on measurement drawings', plural: true, edge: true },
  { text: '--line', ground: '--ground', min: 3, label: 'Borders of fields and size buttons on the page background', plural: true, edge: true },
  { text: '--line', ground: '--surface', min: 3, label: 'Borders of fields and size buttons on panels and side drawers', plural: true, edge: true },
  { text: '--inverse-line', ground: '--inverse', min: 3, label: 'Borders of fields in the footer', plural: true, edge: true },
  { text: '--button', ground: '--ground', min: STANDS_OUT, label: 'Filled buttons on the page background', plural: true, fill: true },
  { text: '--button', ground: '--surface', min: STANDS_OUT, label: 'Filled buttons on panels and side drawers', plural: true, fill: true },
]

export interface ContrastFailure {
  pair: ContrastPair
  /** The contrast ratio; for a filled button, how far apart the two colours look. */
  ratio: number
}

/** What a pair is measured by, in the same terms as its `min`. */
export function measureOf(pair: ContrastPair, colour: (role: string) => string): number {
  return (pair.fill ? colourDifference : contrastRatio)(colour(pair.text), colour(pair.ground))
}

/** The pairs a palette fails. `colour(role)` gives a role's colour as #rrggbb. */
export function contrastFailures(colour: (role: string) => string): ContrastFailure[] {
  return CONTRAST_PAIRS.map((pair) => ({ pair, ratio: measureOf(pair, colour) })).filter(({ pair, ratio }) => ratio < pair.min)
}

/** Whether a palette passes with another colour in place of the page background (a journal story's own). */
export function readableOn(ground: string, colour: (role: string) => string): boolean {
  const there = (role: string) => (role === '--ground' ? ground : colour(role))
  return CONTRAST_PAIRS.every((pair) => pair.ground !== '--ground' || measureOf(pair, there) >= pair.min)
}

/** A ratio as staff read it, rounded down so a pair just short never reads as passing: 4.49 → "4.4". */
export function ratioWords(ratio: number): string {
  return (Math.floor(ratio * 10) / 10).toFixed(1).replace(/\.0$/, '')
}

/**
 * "Secondary text on the page background is too faint to read. Contrast: 3.9 to 1 (minimum 4.5 to 1)." (edges:
 * "…are too faint to see. Contrast: 2.8 to 1 (minimum 3 to 1)."; filled buttons: "… are hard to see,
 * because the two colours are too close.")
 */
export function contrastMessage({ pair, ratio }: ContrastFailure): string {
  if (pair.fill) return `${pair.label} are hard to see, because the two colours are too close.`
  const is = pair.plural ? 'are' : 'is'
  return `${pair.label} ${is} too faint to ${pair.edge ? 'see' : 'read'}. Contrast: ${ratioWords(ratio)} to 1 (minimum ${pair.min} to 1).`
}

/**
 * The colour of each role in a stylesheet like tokens.css: the custom properties of its :root,
 * following var() references, with `overrides` (named colours, "--c-ink") taking precedence.
 */
export function roleColours(css: string, overrides: Record<string, string> = {}): (role: string) => string {
  const declared = new Map<string, string>()
  for (const match of css.matchAll(/(--[\w-]+):\s*([^;]+);/g)) if (!declared.has(match[1]!)) declared.set(match[1]!, match[2]!.trim())
  const resolve = (name: string, depth = 0): string => {
    if (overrides[name]) return overrides[name]!
    const value = declared.get(name)
    if (!value) throw new Error(`no ${name} in the stylesheet`)
    const ref = /^var\((--[\w-]+)\)$/.exec(value)
    return ref && depth < 10 ? resolve(ref[1]!, depth + 1) : value
  }
  return (role) => resolve(role)
}
