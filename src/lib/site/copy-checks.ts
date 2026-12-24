/**
 * The checks the office runs on words before they are saved (CONTENT.md, Safe editing):
 *
 * - **problems** block saving, each shown beside its field: a link that is not a site address,
 *   https, tel or mailto, words written like a link that no reader takes for one (`unreadLink`),
 *   a link in words that draw none (../written-links.ts),
 *   a fact inside an address that could later move it (`addressFactsProblem`),
 *   a site address with no page, a photograph without a description, a description for search
 *   engines over 160 characters, a fact that does not exist, a product that does not exist, an
 *   express fact while express delivery is switched off, a heading link another heading of the page
 *   has. A link, product, story or category that was
 *   there before the change and leads nowhere is noted instead: the shop leaves it out, and what
 *   staff did not touch never stops their change (`missingIn`);
 * - **notes** are house style (DESIGN.md §13) the editor may keep: exclamation marks, [BRACKETS],
 *   words joined with a dot, words that describe the screen, the glossary, American spelling, an
 *   amount written without the rupee sign.
 *
 * Amounts may go in any words: the shop sets each in its own face (`Typeset` in src/ui/Typeset).
 * Documents say which of their words are which with `CopyField`s (./copy-fields.ts). Facts are
 * filled in before checking.
 * Pure: the editor runs the same checks as the server, as the editor types.
 */

import { linksIn, parseInline, unreadLink } from '@/content/text'
import { isBuiltInImage } from '@/lib/images'
import { NO_LINKS, writtenAsLink } from '@/lib/written-links'
import { altProblem, HREF_PROBLEM, tidyHref } from './fields'
import { linkKind } from './link-kind'
import { addressFactsProblem, factDefinition, strayBraces, tokenFacts, unknownFacts, withFacts, type FactValues } from './facts'
import { isKnownSitePath, noPageProblem, pagePath, slugInWords, waitingAt, type SitePathIndex } from './links'

export interface CopyField {
  /** The form field's name, where its problem is shown ("blocks.3.text", "link.href"). */
  path: string
  text: string
  /**
   * - `text`: words, which may hold [label](address) links when `links` is set;
   * - `href`: an address on its own (a button, a menu item);
   * - `alt`: a photograph's description;
   * - `meta`: a description for search engines (160 characters with its facts filled in);
   * - `product`: a product's address;
   * - `photo`: a photograph's address, with its size in `photo` (an uploaded one needs it);
   * - `story`: a journal story's address part (the home page's journal section), looked up on the journal;
   * - `category`: a category's address part (a row of its newest items on the home page);
   * - `anchor`: a heading's own link, which leads to one heading of its page.
   */
  kind: 'text' | 'href' | 'alt' | 'meta' | 'product' | 'photo' | 'story' | 'category' | 'anchor'
  /** A photograph's width and height in pixels (kind `photo`). */
  photo?: { width?: number; height?: number }
  /** What the shop shows while the product, story or category chosen is not in the shop ("the newest product … is shown"); left out, it shows nothing in its place. */
  instead?: string
  /** Whether the words may hold links; `typed` where there is no Add link beside the field (a table's cells). */
  links?: boolean | 'typed'
}

export interface CopyIssue {
  path: string
  message: string
}

export interface CopyReport {
  problems: CopyIssue[]
  notes: CopyIssue[]
}

export interface CopyContext {
  facts: FactValues
  /** Site addresses that exist; without it, site addresses are not looked up. */
  sitePaths?: SitePathIndex
  /** Product addresses that exist; without it, products are not looked up. */
  productSlugs?: ReadonlySet<string>
  /**
   * Products not in the shop now, by address: their names. The shop leaves each out of the row or
   * band it was chosen for, so one is noted and never stops the rest of the words from being saved.
   */
  offShop?: ReadonlyMap<string, string>
  /**
   * Whether express delivery is switched on (Settings, Policies). While it is off, words that state
   * an express fact are refused: the shop then offers no express delivery, and no page may promise
   * it (STITCHFORD.md §5). Left out, express facts are not judged.
   */
  expressOn?: boolean
}

export const META_MAX = 160

/** Why a product, story or category that exists nowhere is refused. One that only waits to be published is noted instead (`pickedNote`). */
export const NOT_THERE = {
  product: 'This product is not in the catalogue. Choose another product.',
  story: 'This story is not in the journal. Choose another story.',
  category: 'This category is not in the catalogue. Choose another category.',
} as const

function hrefProblem(href: string, ctx: CopyContext): string | null {
  const value = tidyHref(href)
  const kind = linkKind(value)
  if (!kind) return HREF_PROBLEM
  if (kind === 'site' && ctx.sitePaths && leadsNowhere(value, ctx.sitePaths)) return noPageProblem(value)
  return null
}

const leadsNowhere = (href: string, index: SitePathIndex) => !isKnownSitePath(href, index) && !waitingAt(href, index)

/** What a product, a story or a category is chosen by, as its address in the shop. */
const PICKED = { product: '/products/', story: '/journal/', category: '/men/' } as const
type Picked = keyof typeof PICKED

/** The site addresses that words link to, or that a product, story or category chosen has. */
function addressesIn({ kind, text, links }: CopyField): string[] {
  if (kind === 'product' || kind === 'story' || kind === 'category') return text.trim() ? [`${PICKED[kind]}${text.trim()}`] : []
  const hrefs = kind === 'href' ? [text] : links ? linksIn(text).map((link) => link.href) : []
  return hrefs.filter((href) => linkKind(href.trim()) === 'site' && !href.includes('{{'))
}

/**
 * The addresses with no page that a value links to or names already: a collection of the starting menu
 * in a shop that began without products, a story removed since it was chosen for the home page. The next
 * save of that value keeps them, with a note, whatever else it changes (`SitePathIndex.missing`).
 */
export function missingIn(fields: readonly CopyField[], index: SitePathIndex): string[] {
  return [...new Set(fields.flatMap(addressesIn).filter((href) => leadsNowhere(href, index)).map(pagePath))]
}

/** What is said of a product, story or category that exists nowhere, by its address read as words. */
const NOWHERE = {
  product: (name: string) => `${name} is not in the catalogue`,
  story: (name: string) => `The story “${name}” is not in the journal`,
  category: (name: string) => `The category “${name}” is not in the catalogue`,
} as const

/** The note for a product, story or category that is not in the shop now, by its address part; null for one that is, or that was never there. */
function pickedNote(kind: Picked, slug: string, instead: string | undefined, ctx: CopyContext): string | null {
  const address = `${PICKED[kind]}${slug}`
  const name = (kind === 'product' && ctx.offShop?.get(slug)) || ctx.sitePaths?.waiting?.get(address)
  if (name && kind === 'story') return `${name} is not published yet. It is left out until it is.`
  if (name) return `${name} is not in the shop. ${instead ? `Until it is published, ${instead}.` : 'It is left out until it is published.'}`
  if (!ctx.sitePaths?.missing?.has(address)) return null
  return `${NOWHERE[kind](slugInWords(slug))}, so ${instead ?? 'it is left out'}. ${instead ? 'Choose' : 'Remove it, or choose'} another ${kind}.`
}

/** The note for a link to what is not on the shop now (a product, a page or story still a draft, or an address that has no page and was linked to before), which the shop shows as plain words or leaves out; null for any other link. */
function closedLinkNote(href: string, ctx: CopyContext): string | null {
  const product = /^\/products\/([^/?#]+)/.exec(href.trim())?.[1]
  const name = (product && ctx.offShop?.get(product)) || (ctx.sitePaths && waitingAt(href, ctx.sitePaths))
  if (name) return product ? `${name} is not in the shop. The link does not open until the product is published.` : `${name} is not published yet. The link does not open until it is.`
  return ctx.sitePaths?.missing?.has(pagePath(href)) ? `There is no page at ${pagePath(href)}. The link does not open until there is one.` : null
}

/** What is said of words written like a link that the shop would show with their brackets, named by their first 60 characters. */
function unreadProblem(written: string, links: CopyField['links']): string {
  const named = written.length > 60 ? `${written.slice(0, 59).trimEnd()}…` : written
  return `“${named}” is not recognised as a link. ${links === 'typed' ? 'Write a link as [words](address), with no spaces in the address.' : 'Please remove it and use Add link.'}`
}

/** A photograph the shop cannot show: a built-in one that does not exist, or an uploaded one without its size. */
function photoProblem(src: string, size: CopyField['photo']): string | null {
  if (!src) return 'Choose a photograph.'
  if (isBuiltInImage(src)) return null
  if (src.startsWith('/images/')) return 'This photograph is not in the library. Choose another from the library.'
  if (!size?.width || !size?.height) return 'Choose the photograph again from the library, so that its size is recorded.'
  return null
}

/** British spellings for the American ones the house avoids. */
const BRITISH: Record<string, string> = {
  color: 'colour',
  colors: 'colours',
  colored: 'coloured',
  favorite: 'favourite',
  favorites: 'favourites',
  center: 'centre',
  centered: 'centred',
  gray: 'grey',
  jewelry: 'jewellery',
  catalog: 'catalogue',
  traveled: 'travelled',
  traveling: 'travelling',
  canceled: 'cancelled',
  canceling: 'cancelling',
  realize: 'realise',
  organize: 'organise',
  organized: 'organised',
  apologize: 'apologise',
  personalize: 'personalise',
  customize: 'customise',
  recognize: 'recognise',
  fiber: 'fibre',
  fibers: 'fibres',
  meter: 'metre',
  meters: 'metres',
  labeled: 'labelled',
}
const AMERICAN = new RegExp(`\\b(${Object.keys(BRITISH).join('|')})\\b`, 'i')

/** The glossary's words (DESIGN.md §13): what customers read instead. */
const GLOSSARY: [RegExp, string][] = [
  [/\b(shipping|ships)\b/i, 'Delivery'],
  [/\b(basket|cart)\b/i, 'Bag'],
  [/\bsave for later\b/i, 'Wishlist'],
  [/\blog ?(in|out)\b|\blog-in\b/i, 'Sign in'],
]

const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December'

/** House-style notes for one string of words. */
function styleNotes(text: string): string[] {
  const notes: string[] = []
  if (/!(\s|$)/.test(text)) notes.push('Avoid exclamation marks.')
  if (/\[[A-Z][A-Z ]{2,}\](?!\()/.test(text)) notes.push('Text in capitals and square brackets looks unfinished. Please replace it.')
  if (/·/.test(text)) notes.push('Use a comma or a full phrase instead of a dot between words.')
  const screen = /\b(click|tap) here\b|\bselected\b|\btoggle\b|\bplaceholder\b|\bchoose one\b(?! of)/i.exec(text)
  if (screen) notes.push(`Avoid “${screen[0]}”. Describe what the customer will find, for example “Read our returns policy”.`)
  for (const [pattern, word] of GLOSSARY) {
    const found = pattern.exec(text)
    if (found) notes.push(`Use “${word}” instead of “${found[0]}”.`)
  }
  const american = AMERICAN.exec(text)
  if (american) notes.push(`“${american[0]}” is American spelling. Use “${BRITISH[american[0].toLowerCase()] ?? american[0]}”.`)
  if (/[A-Za-z]'[a-z]/.test(text)) notes.push('Use a curly apostrophe (’) instead of a straight one.')
  if (/\b\d{1,2}(am|pm)\b/i.test(text)) notes.push('Write times with a space, for example 10 am.')
  if (/\b(Rs\.?|INR) ?\d/i.test(text)) notes.push('Write amounts with the rupee sign, for example ₹999.')
  if (new RegExp(`\\b(${MONTHS}) \\d{1,2}\\b(?!,? \\d{4})`).test(text)) notes.push('Write dates with the day first, for example 29 October.')
  return notes
}

/** The express facts ({{expressFee}}, {{expressCutoff}}) a string of words uses, each once. */
function expressFactsIn(raw: string): string[] {
  const names = (raw.match(/\{\{\s*([a-zA-Z][a-zA-Z0-9]*)\s*\}\}/g) ?? []).map((token) => token.replace(/[{}\s]/g, ''))
  return [...new Set(names.filter((name) => factDefinition(name)?.express))]
}

/** Problems and house-style notes for a document's words. */
export function checkCopy(fields: readonly CopyField[], ctx: CopyContext): CopyReport {
  const problems: CopyIssue[] = []
  const notes: CopyIssue[] = []
  const problem = (path: string, message: string) => {
    if (!problems.some((p) => p.path === path)) problems.push({ path, message })
  }
  const anchors = new Set<string>()

  for (const field of fields) {
    const raw = field.text ?? ''
    const unknown = unknownFacts(raw)
    if (unknown.length) {
      problem(field.path, `${unknown.map((name) => `“${name}”`).join(' and ')} ${unknown.length === 1 ? 'is' : 'are'} not recognised. To add a detail such as the return window, use Insert from Settings.`)
      continue
    }
    if (strayBraces(raw)) {
      problem(field.path, 'Remove the curly brackets, or use Insert from Settings.')
      continue
    }
    const express = ctx.expressOn === false ? expressFactsIn(raw) : []
    if (express.length) {
      problem(
        field.path,
        `${express.map((name) => `“${name}”`).join(' and ')} ${express.length === 1 ? 'is about' : 'are about'} express delivery, which is turned off in Settings, Policies. Please remove ${express.length === 1 ? 'it' : 'them'}.`,
      )
      continue
    }
    const text = withFacts(raw, ctx.facts)

    switch (field.kind) {
      case 'href': {
        if (!text.trim()) break
        // Facts inside the address are judged as written: a fact's value may change after this check.
        const off = closedLinkNote(text, ctx)
        const message = addressFactsProblem(raw) ?? (off ? null : hrefProblem(text, ctx))
        if (message) problem(field.path, message)
        else if (off) notes.push({ path: field.path, message: off })
        break
      }
      case 'alt': {
        const message = altProblem(text)
        if (message) problem(field.path, message)
        break
      }
      case 'photo': {
        const message = photoProblem(text.trim(), field.photo)
        if (message) problem(field.path, message)
        break
      }
      case 'anchor': {
        if (anchors.has(text)) problem(field.path, 'Another heading on this page has this heading link. Enter a different one.')
        anchors.add(text)
        break
      }
      case 'product':
      case 'story':
      case 'category': {
        const slug = text.trim()
        const off = pickedNote(field.kind, slug, field.instead, ctx)
        const gone = field.kind === 'product' ? ctx.productSlugs && !ctx.productSlugs.has(slug) : ctx.sitePaths && !isKnownSitePath(`${PICKED[field.kind]}${slug}`, ctx.sitePaths)
        if (off) notes.push({ path: field.path, message: off })
        else if (gone) problem(field.path, NOT_THERE[field.kind])
        break
      }
      case 'meta':
      case 'text': {
        if (field.kind === 'meta' && text.length > META_MAX) {
          problem(field.path, `Keep the description for search engines to ${META_MAX} characters, including details inserted from Settings (currently ${text.length}).`)
        }
        if (field.links) {
          const written = linksIn(withFacts(raw, tokenFacts)).map((link) => ({ link, message: addressFactsProblem(link.href) }))
          const off = linksIn(text).flatMap((link) => closedLinkNote(link.href, ctx) ?? [])
          for (const message of off) notes.push({ path: field.path, message })
          const checked = linksIn(text).map((link) => ({ link, message: closedLinkNote(link.href, ctx) ? null : hrefProblem(link.href, ctx) }))
          const found = [...written, ...checked].find((entry) => entry.message)
          if (found?.message) problem(field.path, `The link “${found.link.text}”: ${found.message.charAt(0).toLowerCase()}${found.message.slice(1)}`)
          const unread = unreadLink(text)
          if (unread) problem(field.path, unreadProblem(unread, field.links))
        } else if (writtenAsLink(text)) {
          problem(field.path, NO_LINKS)
        } else if (parseInline(text).some((run) => run.kind === 'text' && (run.bold || run.italic))) {
          notes.push({ path: field.path, message: 'Bold and italic cannot be used in this field. The marks will be shown as text.' })
        }
        for (const message of styleNotes(text)) notes.push({ path: field.path, message })
        break
      }
    }
  }
  return { problems, notes }
}

/** The problems as the office's form errors: the first problem for each field, by its name. */
export function problemsByField(report: CopyReport): Record<string, string> {
  const errors: Record<string, string> = {}
  for (const p of report.problems) errors[p.path] ??= p.message
  return errors
}
