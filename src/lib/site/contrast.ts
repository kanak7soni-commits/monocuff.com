/**
 * Contrast between the dye book's colours (DESIGN.md §4.3): the pairs of roles that must stay
 * readable, checked for tokens.css by tests/unit/theme.test.ts and for a palette chosen in the
 * office (Settings, Appearance), which refuses one that fails and names the pair. WCAG 2.2:
 * 4.5 : 1 for text, 3 : 1 for the edges of controls. Pure.
 */

/** Relative luminance of #rrggbb. */
export function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

/** The contrast ratio of two colours, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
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
}

/** Text roles on the light grounds, the inverse text on the dark ground, and the controls' edge. */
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
  { text: '--surface', ground: '--ink', min: 4.5, label: 'Text on chosen sizes and filters' },
  { text: '--button-text', ground: '--button', min: 4.5, label: 'Text on filled buttons' },
  { text: '--inverse-text', ground: '--inverse', min: 4.5, label: 'Footer headings', plural: true },
  { text: '--inverse-muted', ground: '--inverse', min: 4.5, label: 'Secondary text in the footer' },
  { text: '--inverse-small', ground: '--inverse', min: 4.5, label: 'Small print in the footer' },
  { text: '--line', ground: '--ground', min: 3, label: 'Borders of fields and size buttons on the page background', plural: true, edge: true },
]

export interface ContrastFailure {
  pair: ContrastPair
  ratio: number
}

/** The pairs a palette fails. `colour(role)` gives a role's colour as #rrggbb. */
export function contrastFailures(colour: (role: string) => string): ContrastFailure[] {
  return CONTRAST_PAIRS.map((pair) => ({ pair, ratio: contrastRatio(colour(pair.text), colour(pair.ground)) })).filter(({ pair, ratio }) => ratio < pair.min)
}

/** A ratio as staff read it, rounded down so a pair just short never reads as passing: 4.49 → "4.4". */
export function ratioWords(ratio: number): string {
  return (Math.floor(ratio * 10) / 10).toFixed(1).replace(/\.0$/, '')
}

/**
 * "Secondary text on the page background is too faint to read. Contrast: 3.9 to 1 (minimum 4.5 to 1)." (edges:
 * "…are too faint to see. Contrast: 2.8 to 1 (minimum 3 to 1).")
 */
export function contrastMessage({ pair, ratio }: ContrastFailure): string {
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
