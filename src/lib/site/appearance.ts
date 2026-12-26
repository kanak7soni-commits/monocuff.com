/**
 * Settings, Appearance as the shop and the office read it: the dye book of tokens.css (its named
 * colours and the roles that use them), each colour's name and the roles in plain words, the
 * contrast check of a palette (DESIGN.md §4.3, src/lib/site/contrast.ts) with its refusal by
 * colour, and what the root layout sets on <html>: only the values that differ from tokens.css,
 * so the starting appearance changes nothing on the page. Pure (the stylesheet's text is passed in).
 */

import { STARTING_HOUSE_FACE, type HouseFaceKey } from '@/theme/faces'
import { JOURNAL_THEMES } from './content'
import { CONTRAST_PAIRS, contrastFailures, contrastMessage, contrastRatio, measureOf, readableOn, type ContrastFailure } from './contrast'
import { NAMED_COLOURS, type AppearanceSettings, type NamedColour } from './settings'

/** A background colour that a journal story may have ("slate"). */
export type StoryGround = (typeof JOURNAL_THEMES)[number]

/** The dye book of a stylesheet like tokens.css: each named colour's value, and which named colour each role points at. */
export interface DyeBook {
  colours: Record<NamedColour, string>
  /** "--ink-muted" → "graphite": every role whose value is a named colour, or worked out from one (the scrim). */
  roles: Record<string, NamedColour>
  /** The background colours of journal stories: light ones, the same in every palette (DESIGN.md §4.5). */
  storyGrounds: Record<StoryGround, string>
  /** The wordmark's letter spacing in em. */
  wordmarkTracking: number
}

/** Reads tokens.css: the named colours (#rrggbb) and the roles that use each. */
export function dyeBookFrom(css: string): DyeBook {
  const colours = {} as Record<NamedColour, string>
  for (const name of NAMED_COLOURS) {
    const match = new RegExp(`--c-${name}:\\s*(#[0-9a-fA-F]{6}|var\\(--c-[\\w-]+\\))\\s*;`).exec(css)
    // The buttons' colour is another's (the ink, before them in the list) until it has its own.
    const value = match && (match[1]!.startsWith('#') ? match[1]!.toLowerCase() : colours[match[1]!.slice('var(--c-'.length, -1) as NamedColour])
    if (!value) throw new Error(`No --c-${name} in tokens.css`)
    colours[name] = value
  }
  const roles: Record<string, NamedColour> = {}
  const named = new Set<string>(NAMED_COLOURS)
  for (const match of css.matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
    const [, role, value] = match
    if (!role || role.startsWith('--c-') || roles[role]) continue
    const ref = /var\(--c-([\w-]+)\)/.exec(value!)
    if (ref && named.has(ref[1]!)) roles[role] = ref[1] as NamedColour
  }
  const storyGrounds = {} as Record<StoryGround, string>
  for (const theme of JOURNAL_THEMES) {
    const ground = new RegExp(`--c-${theme}-ground:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(css)
    if (!ground) throw new Error(`No --c-${theme}-ground in tokens.css`)
    storyGrounds[theme] = ground[1]!.toLowerCase()
  }
  const tracking = /--tracking-wordmark:\s*([\d.]+)\s*;/.exec(css)
  return { colours, roles, storyGrounds, wordmarkTracking: tracking ? Number(tracking[1]) : 0.34 }
}

/** A colour's code as staff type it, with or without its #, or null while it is not one: "1A6047" → "#1a6047". */
export function colourCode(text: string): string | null {
  const code = /^#?([0-9a-f]{6})$/i.exec(text.trim())
  return code ? `#${code[1]!.toLowerCase()}` : null
}

/** What staff call a named colour: "Oxford deep", "Madras green", "Field borders on dark". */
export function colourName(key: NamedColour): string {
  const dark: Partial<Record<NamedColour, string>> = {
    button: 'Buttons',
    'inv-text': 'Headings on dark',
    'inv-body': 'Body text on dark',
    'inv-muted': 'Secondary text on dark',
    'inv-small': 'Small print on dark',
    'inv-line': 'Field borders on dark',
    'inv-hairline': 'Divider lines on dark',
  }
  const words = dark[key] ?? key.replace(/-/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Each role in the words of the shop: where the colour shows. Roles not listed here are internal. */
export const ROLE_WORDS: Record<string, string> = {
  '--ground': 'Page background',
  '--surface': 'Panels, side drawers and fields',
  '--surface-sunk': 'Loading photographs and shaded panels',
  '--tag': 'Labels and badges',
  '--ink': 'Text, icons and chosen sizes',
  '--button': 'Filled buttons, such as Add to bag, and the Bag button in the header',
  '--ink-muted': 'Secondary text and captions',
  '--line': 'Borders of fields, sizes and swatches',
  '--hairline': 'Divider lines between sections',
  '--thread': 'The stripe at the top of every page and side drawer',
  '--thread-text': 'Alerts, and links on hover',
  '--positive': '“In stock” and “Delivered”',
  '--negative': 'Error messages',
  '--sale': 'Sale prices and the Sale link',
  '--chalk': 'The line under an underlined word',
  '--chalk-inverse': 'The line under an underlined word on dark backgrounds',
  '--pattern-paper': 'Background of drawings',
  '--inverse': 'Footer and dark sections',
  '--inverse-text': 'Footer headings',
  '--inverse-body': 'Footer text',
  '--inverse-muted': 'Secondary text in the footer',
  '--inverse-small': 'Small print in the footer',
  '--inverse-line': 'Borders of fields in the footer',
  '--inverse-thread': 'The stripe on dark backgrounds',
  '--inverse-hairline': 'Divider lines in the footer',
  '--focus': 'Keyboard focus outline',
  '--focus-inverse': 'Keyboard focus outline on dark backgrounds',
  '--c-scrim': 'The overlay behind side drawers and dialogs',
}

/** Where each named colour shows, in words, in the order of ROLE_WORDS: "Text, icons and chosen sizes; Keyboard focus outline". */
export function rolesOf(book: DyeBook, key: NamedColour): string[] {
  const out = Object.keys(ROLE_WORDS).filter((role) => book.roles[role] === key).map((role) => ROLE_WORDS[role]!)
  // The scrim and shadows are made from ink (color-mix in tokens.css).
  if (key === 'ink' && !out.includes(ROLE_WORDS['--c-scrim']!)) out.push(ROLE_WORDS['--c-scrim']!)
  return out
}

/** Each named colour as it would be with these settings: a colour left out keeps tokens.css's, and the buttons' then follows the ink. */
export function paletteOf({ colours }: Pick<AppearanceSettings, 'colours'>, book: DyeBook): Record<NamedColour, string> {
  const colour = (key: NamedColour) => (colours[key] ?? (key === 'button' ? colours.ink : undefined) ?? book.colours[key]).toLowerCase()
  return Object.fromEntries(NAMED_COLOURS.map((key) => [key, colour(key)])) as Record<NamedColour, string>
}

/** The colour of the words on a filled button: the panels' light colour or the ink, whichever reads better on it. */
function onButton(palette: Record<NamedColour, string>): 'poplin' | 'ink' {
  return contrastRatio(palette.ink, palette.button) > contrastRatio(palette.poplin, palette.button) ? 'ink' : 'poplin'
}

/** The named colour a role shows in a palette. */
function colourOfRole(role: string, palette: Record<NamedColour, string>, book: DyeBook): NamedColour {
  const key = role === '--button-text' ? onButton(palette) : book.roles[role]
  if (!key) throw new Error(`The role ${role} is not a named colour in tokens.css`)
  return key
}

/** The pairs of DESIGN.md §4.3 a palette fails (the same check as tests/unit/theme.test.ts). */
export function appearanceFailures(appearance: Pick<AppearanceSettings, 'colours'>, book: DyeBook): ContrastFailure[] {
  const palette = paletteOf(appearance, book)
  return contrastFailures((role) => palette[colourOfRole(role, palette, book)])
}

/**
 * The background colours of journal stories on which the shop's words cannot be read in these colours: all three in a
 * dark look. A story that has one is shown on the page background.
 */
export function storyGroundsLeftOut(appearance: Pick<AppearanceSettings, 'colours'>, book: DyeBook): StoryGround[] {
  const palette = paletteOf(appearance, book)
  return JOURNAL_THEMES.filter((theme) => !readableOn(book.storyGrounds[theme], (role) => palette[colourOfRole(role, palette, book)]))
}

/**
 * Why a palette is refused, in words, by the colour field that shows it ("colours.graphite"):
 * each failing pair is said beside the colours it is made of that were changed (both, if both
 * were), or beside the colour in front if neither was. Empty when every pair passes.
 */
export function appearanceProblems(appearance: Pick<AppearanceSettings, 'colours'>, book: DyeBook): Record<string, string> {
  const palette = paletteOf(appearance, book)
  const problems: Record<string, string> = {}
  for (const failure of appearanceFailures(appearance, book)) {
    const keys = [colourOfRole(failure.pair.text, palette, book), colourOfRole(failure.pair.ground, palette, book)]
    const changed = keys.filter((key) => palette[key] !== book.colours[key])
    for (const key of changed.length ? changed : [keys[0]!]) problems[`colours.${key}`] ??= contrastMessage(failure)
  }
  return problems
}

/** Every pair checked, with its ratio now: the live check beside the colours. */
export function contrastReport(appearance: Pick<AppearanceSettings, 'colours'>, book: DyeBook): { label: string; ratio: number; min: number; ok: boolean; message: string | null }[] {
  const failing = new Map(appearanceFailures(appearance, book).map((f) => [f.pair, f]))
  const palette = paletteOf(appearance, book)
  const colour = (role: string) => palette[colourOfRole(role, palette, book)]
  return CONTRAST_PAIRS.map((pair) => {
    const failure = failing.get(pair)
    return { label: pair.label, ratio: measureOf(pair, colour), min: pair.min, ok: !failure, message: failure ? contrastMessage(failure) : null }
  })
}

/** What the drawings are made in. They are files, so their ink and letters stay as tokens.css has them, whatever the owner's colours. */
const DRAWN_IN = ['--ink', '--thread-text'] as const

/** The CSS variable that names a house face's family (src/theme/fonts.ts loads each under its own). */
export function houseFaceVariable(key: HouseFaceKey): string {
  return key === STARTING_HOUSE_FACE ? '--font-house' : `--font-house-${key}`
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
    if (key !== 'button' && value && value !== book.colours[key]) style[`--c-${key}`] = value
  }
  const palette = paletteOf(appearance, book)
  if (palette.button !== palette.ink) {
    // A colour of their own: words that read on it, and on hover a shade further from those words.
    const words = onButton(palette)
    style['--c-button'] = palette.button
    style['--button-text'] = `var(--c-${words})`
    style['--button-hover'] = `color-mix(in srgb, var(--c-button) 85%, var(--c-${words === 'ink' ? 'poplin' : 'ink'}))`
  } else if (contrastRatio(palette.poplin, palette[book.roles['--inverse'] ?? 'madras-green-deep']) < 4.5) {
    // They take the colour of the footer on hover, on which their words cannot be read here: a lighter ink instead.
    style['--button-hover'] = 'color-mix(in srgb, var(--c-button) 85%, var(--c-poplin))'
  }
  const paper = book.roles['--pattern-paper'] ?? 'marker-paper'
  if (DRAWN_IN.some((role) => contrastRatio(book.colours[book.roles[role]!], palette[paper]) < 3)) {
    // A dark look: the drawings cannot be seen on its paper, and lie on the light one they were drawn for.
    style['--drawing-paper'] = book.colours[paper]
  }
  if (appearance.houseFace !== STARTING_HOUSE_FACE) style['--font-house-face'] = `var(${houseFaceVariable(appearance.houseFace)})`
  if (appearance.wordmarkTracking !== null && Math.abs(appearance.wordmarkTracking - book.wordmarkTracking) > 1e-9) style['--tracking-wordmark'] = String(appearance.wordmarkTracking)
  return style
}

/**
 * What the root layout adds for paper in a dark look: the colours as tokens.css has them, for a page
 * that is printed (a customer's tax invoice, an order). Paper is white, and a browser leaves the
 * backgrounds out, so the light words of a dark look could not be read on it. Null for a look whose
 * words read on paper, which prints in its own colours.
 */
export function paperStyle(appearance: AppearanceSettings, book: DyeBook): string | null {
  const palette = paletteOf(appearance, book)
  if (['--ink', '--ink-muted'].every((role) => contrastRatio(palette[book.roles[role]!], '#ffffff') >= 4.5)) return null
  const changed = Object.keys(appearanceStyle(appearance, book))
  const starting: Record<string, string> = { ...Object.fromEntries(NAMED_COLOURS.map((key) => [`--c-${key}`, key === 'button' ? 'var(--c-ink)' : book.colours[key]])), '--button-text': `var(--c-${onButton(book.colours)})` }
  // Over the values on <html> itself, which are set in its style attribute.
  const lines = changed.filter((key) => starting[key]).map((key) => `${key}:${starting[key]}!important`)
  return `@media print{:root{${lines.join(';')}}}`
}

/** The browser bar's colour on phones: the page background (oxford) as these settings make it. */
export function themeColourOf(appearance: Pick<AppearanceSettings, 'colours'>, book: DyeBook): string {
  return paletteOf(appearance, book)[book.roles['--ground'] ?? 'oxford']
}

/** The starting appearance: every colour, the face and the spacing as tokens.css and src/theme/faces.ts give them ("Restore default colours"). */
export function startingAppearance(book: DyeBook): AppearanceSettings {
  return { colours: { ...book.colours }, houseFace: STARTING_HOUSE_FACE, wordmarkTracking: book.wordmarkTracking }
}
