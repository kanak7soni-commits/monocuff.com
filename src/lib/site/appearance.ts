/**
 * Settings, Appearance as the shop and the office read it: the dye book of tokens.css (its named
 * colours and the roles that use them), each colour's name and the roles in plain words, the
 * contrast check of a palette (DESIGN.md §4.3, src/lib/site/contrast.ts) with its refusal by
 * colour, and what the root layout sets on <html>: only the values that differ from tokens.css,
 * so the starting appearance changes nothing on the page. Pure (the stylesheet's text is passed in).
 */

import { HOUSE_FACES, STARTING_HOUSE_FACE, type HouseFaceKey } from '@/theme/faces'
import { CONTRAST_PAIRS, contrastFailures, contrastMessage, contrastRatio, type ContrastFailure } from './contrast'
import { NAMED_COLOURS, type AppearanceSettings, type NamedColour } from './settings'

/** The dye book of a stylesheet like tokens.css: each named colour's value, and which named colour each role points at. */
export interface DyeBook {
  colours: Record<NamedColour, string>
  /** "--ink" → "indigo": every role whose value is a named colour, or worked out from one (the scrim). */
  roles: Record<string, NamedColour>
  /** The wordmark's letter spacing in em. */
  wordmarkTracking: number
}

/** Reads tokens.css: the named colours (#rrggbb) and the roles that use each. */
export function dyeBookFrom(css: string): DyeBook {
  const colours = {} as Record<NamedColour, string>
  for (const name of NAMED_COLOURS) {
    const match = new RegExp(`--c-${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(css)
    if (!match) throw new Error(`No --c-${name} in tokens.css`)
    colours[name] = match[1]!.toLowerCase()
  }
  const roles: Record<string, NamedColour> = {}
  const named = new Set<string>(NAMED_COLOURS)
  for (const match of css.matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
    const [, role, value] = match
    if (!role || role.startsWith('--c-') || roles[role]) continue
    const ref = /var\(--c-([\w-]+)\)/.exec(value!)
    if (ref && named.has(ref[1]!)) roles[role] = ref[1] as NamedColour
  }
  const tracking = /--tracking-wordmark:\s*([\d.]+)em\s*;/.exec(css)
  return { colours, roles, wordmarkTracking: tracking ? Number(tracking[1]) : 0.34 }
}

/** What staff call a named colour: "Chambray deep", "Madder on dark". */
export function colourName(key: NamedColour): string {
  const dark: Partial<Record<NamedColour, string>> = {
    'inv-text': 'Headings on dark',
    'inv-body': 'Body text on dark',
    'inv-muted': 'Muted text on dark',
    'inv-small': 'Small print on dark',
    'inv-thread': 'Field edges on dark',
    'inv-madder': 'Madder on dark',
    'inv-hairline': 'Hairlines on dark',
  }
  const words = dark[key] ?? key.replace(/-/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Each role in the words of the shop: where the colour shows. Roles not listed here are internal. */
export const ROLE_WORDS: Record<string, string> = {
  '--ground': 'Page background',
  '--surface': 'Panels, drawers and fields',
  '--surface-sunk': 'Photograph placeholders and sunk panels',
  '--tag': 'Woven labels and tags',
  '--ink': 'Text, icons and filled buttons',
  '--ink-muted': 'Muted text and captions',
  '--line': 'Edges of fields, sizes and swatches',
  '--hairline': 'Hairlines between parts of a page',
  '--thread': 'The selvedge thread at the top of every page',
  '--thread-text': 'Alerts and link hovers',
  '--positive': '“In stock” and “Delivered”',
  '--negative': 'Error messages',
  '--sale': 'Sale prices and the Sale link',
  '--chalk': 'The chalk mark under a word',
  '--chalk-inverse': 'The chalk mark on dark grounds',
  '--pattern-paper': 'Pattern paper behind photographs',
  '--inverse': 'The footer and dark bands',
  '--inverse-text': 'Headings on the footer',
  '--inverse-body': 'Text on the footer',
  '--inverse-muted': 'Muted text on the footer',
  '--inverse-small': 'Small print on the footer',
  '--inverse-line': 'Edges of fields on the footer',
  '--inverse-thread': 'The thread on dark grounds',
  '--inverse-hairline': 'Hairlines on the footer',
  '--focus': 'The focus ring',
  '--focus-inverse': 'The focus ring on dark grounds',
  '--c-scrim': 'The shade behind drawers and dialogs',
}

/** Where each named colour shows, in words, in the order of ROLE_WORDS: "Text, icons and filled buttons; The focus ring". */
export function rolesOf(book: DyeBook, key: NamedColour): string[] {
  const out = Object.keys(ROLE_WORDS).filter((role) => book.roles[role] === key).map((role) => ROLE_WORDS[role]!)
  // The scrim and shadows are made from indigo deep (color-mix in tokens.css).
  if (key === 'indigo-deep' && !out.includes(ROLE_WORDS['--c-scrim']!)) out.push(ROLE_WORDS['--c-scrim']!)
  return out
}

/** Each named colour as it would be with these settings: a colour left out keeps tokens.css's. */
export function paletteOf(appearance: Pick<AppearanceSettings, 'colours'>, book: DyeBook): Record<NamedColour, string> {
  return Object.fromEntries(NAMED_COLOURS.map((key) => [key, (appearance.colours[key] ?? book.colours[key]).toLowerCase()])) as Record<NamedColour, string>
}

/** The pairs of DESIGN.md §4.3 a palette fails (the same check as tests/unit/theme.test.ts). */
export function appearanceFailures(appearance: Pick<AppearanceSettings, 'colours'>, book: DyeBook): ContrastFailure[] {
  const palette = paletteOf(appearance, book)
  return contrastFailures((role) => {
    const key = book.roles[role]
    if (!key) throw new Error(`The role ${role} is not a named colour in tokens.css`)
    return palette[key]
  })
}

/**
 * Why a palette is refused, in words, by the colour field that shows it ("colours.washed-indigo"):
 * each failing pair is said beside the colours it is made of that were changed (both, if both
 * were), or beside the colour in front if neither was. Empty when every pair passes.
 */
export function appearanceProblems(appearance: Pick<AppearanceSettings, 'colours'>, book: DyeBook): Record<string, string> {
  const palette = paletteOf(appearance, book)
  const problems: Record<string, string> = {}
  for (const failure of appearanceFailures(appearance, book)) {
    const keys = [book.roles[failure.pair.text]!, book.roles[failure.pair.ground]!]
    const changed = keys.filter((key) => palette[key] !== book.colours[key])
    for (const key of changed.length ? changed : [keys[0]!]) problems[`colours.${key}`] ??= contrastMessage(failure)
  }
  return problems
}

/** Every pair checked, with its ratio now: the live check beside the colours. */
export function contrastReport(appearance: Pick<AppearanceSettings, 'colours'>, book: DyeBook): { label: string; ratio: number; min: number; ok: boolean; message: string | null }[] {
  const failing = new Map(appearanceFailures(appearance, book).map((f) => [f.pair, f]))
  const palette = paletteOf(appearance, book)
  const colour = (role: string) => palette[book.roles[role]!]
  return CONTRAST_PAIRS.map((pair) => {
    const failure = failing.get(pair)
    const ratio = contrastRatio(colour(pair.text), colour(pair.ground))
    return { label: pair.label, ratio, min: pair.min, ok: !failure, message: failure ? contrastMessage(failure) : null }
  })
}

/** The CSS variable that names a house face's family (src/theme/fonts.ts loads each under its own). */
export function houseFaceVariable(key: HouseFaceKey): string {
  return key === STARTING_HOUSE_FACE ? '--font-house' : `--font-house-${key}`
}

/** A house face's name as staff read it ("Brygada 1918"). */
export function houseFaceLabel(key: HouseFaceKey): string {
  return HOUSE_FACES.find((face) => face.key === key)?.label ?? key
}

/**
 * What the root layout sets on <html> (and a staff preview on its frame): each named colour, the
 * house face and the wordmark's spacing that differ from tokens.css, as CSS custom properties.
 * Empty for the starting appearance, so the page is exactly as tokens.css draws it.
 */
export function appearanceStyle(appearance: AppearanceSettings, book: DyeBook): Record<string, string> {
  const style: Record<string, string> = {}
  for (const key of NAMED_COLOURS) {
    const value = appearance.colours[key]?.toLowerCase()
    if (value && value !== book.colours[key]) style[`--c-${key}`] = value
  }
  if (appearance.houseFace !== STARTING_HOUSE_FACE) style['--font-house-face'] = `var(${houseFaceVariable(appearance.houseFace)})`
  if (appearance.wordmarkTracking !== null && Math.abs(appearance.wordmarkTracking - book.wordmarkTracking) > 1e-9) style['--tracking-wordmark'] = `${appearance.wordmarkTracking}em`
  return style
}

/** The browser bar's colour on phones: the page background (chambray) as these settings make it. */
export function themeColourOf(appearance: Pick<AppearanceSettings, 'colours'>, book: DyeBook): string {
  return paletteOf(appearance, book)[book.roles['--ground'] ?? 'chambray']
}

/** The starting appearance: every colour, the face and the spacing as tokens.css and src/theme/faces.ts give them ("Restore the starting colours"). */
export function startingAppearance(book: DyeBook): AppearanceSettings {
  return { colours: { ...book.colours }, houseFace: STARTING_HOUSE_FACE, wordmarkTracking: book.wordmarkTracking }
}
