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
  /** In words, for a refusal: "Text on the page". */
  label: string
}

/** Text roles on the light grounds, the inverse text on indigo deep, and the controls' edge. */
export const CONTRAST_PAIRS: readonly ContrastPair[] = [
  ...(
    [
      ['--ink', 'Text'],
      ['--ink-muted', 'Secondary text'],
      ['--thread-text', 'Alerts and the thread in text'],
      ['--negative', 'Errors'],
      ['--sale', 'Sale prices'],
      ['--positive', 'In stock and delivered'],
      ['--chalk', 'The chalk mark'],
    ] as const
  ).flatMap(([text, label]) => [
    { text, ground: '--ground', min: 4.5, label: `${label} on the page` },
    { text, ground: '--surface', min: 4.5, label: `${label} on panels` },
  ]),
  { text: '--ink', ground: '--tag', min: 4.5, label: 'Text on labels and tags' },
  { text: '--ink-muted', ground: '--tag', min: 4.5, label: 'Secondary text on labels and tags' },
  { text: '--surface', ground: '--ink', min: 4.5, label: 'Text on filled buttons' },
  { text: '--inverse-text', ground: '--inverse', min: 4.5, label: 'Text on the footer' },
  { text: '--inverse-muted', ground: '--inverse', min: 4.5, label: 'Secondary text on the footer' },
  { text: '--inverse-small', ground: '--inverse', min: 4.5, label: 'Small print on the footer' },
  { text: '--line', ground: '--ground', min: 3, label: 'The edges of fields and size buttons' },
]

export interface ContrastFailure {
  pair: ContrastPair
  ratio: number
}

/** The pairs a palette fails. `colour(role)` gives a role's colour as #rrggbb. */
export function contrastFailures(colour: (role: string) => string): ContrastFailure[] {
  return CONTRAST_PAIRS.map((pair) => ({ pair, ratio: contrastRatio(colour(pair.text), colour(pair.ground)) })).filter(({ pair, ratio }) => ratio < pair.min)
}

/** "Secondary text on the page is 3.9 : 1; it needs 4.5 : 1." */
export function contrastMessage({ pair, ratio }: ContrastFailure): string {
  return `${pair.label} is ${(Math.floor(ratio * 100) / 100).toFixed(2)} : 1; it needs ${pair.min} : 1.`
}

/**
 * The colour of each role in a stylesheet like tokens.css: the custom properties of its :root,
 * following var() references, with `overrides` (named colours, "--c-indigo") taking precedence.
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
