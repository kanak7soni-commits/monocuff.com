/**
 * The checks the office runs on words before they are saved (CONTENT.md, Safe editing):
 *
 * - **problems** block saving, each shown beside its field: a link that is not a site address,
 *   https, tel or mailto, a fact inside an address that could later move it (`addressFactsProblem`),
 *   a site address with no page, a photograph without a description, a description for search
 *   engines over 160 characters, a fact that does not exist, a product that does not exist, an
 *   express fact while express delivery is switched off;
 * - **notes** are house style (DESIGN.md §13) the editor may keep: exclamation marks, [BRACKETS],
 *   words joined with a dot, words that describe the screen, the glossary, American spelling, an
 *   amount written without the rupee sign.
 *
 * Amounts may go in any words: the shop sets each in its own face (`Typeset` in src/ui/Typeset).
 * Documents say which of their words are which with `CopyField`s (./copy-fields.ts). Facts are
 * filled in before checking.
 * Pure: the editor runs the same checks as the server, as the editor types.
 */

import { linksIn, parseInline } from '@/content/text'
import { isBuiltInImage } from '@/lib/images'
import { altProblem, HREF_PROBLEM, linkKind } from './fields'
import { addressFactsProblem, factDefinition, strayBraces, unknownFacts, withFacts, type FactValues } from './facts'
import { isKnownSitePath, waitingAt, type SitePathIndex } from './links'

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
   * - `category`: a category's address part (a row of its newest items on the home page).
   */
  kind: 'text' | 'href' | 'alt' | 'meta' | 'product' | 'photo' | 'story' | 'category'
  /** A photograph's width and height in pixels (kind `photo`). */
  photo?: { width?: number; height?: number }
  links?: boolean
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

function hrefProblem(href: string, ctx: CopyContext): string | null {
  const value = href.trim()
  const kind = linkKind(value)
  if (!kind) return HREF_PROBLEM
  if (kind === 'site' && ctx.sitePaths && !isKnownSitePath(value, ctx.sitePaths) && !waitingAt(value, ctx.sitePaths)) {
    return `There is no page at ${value.split(/[?#]/)[0]}. Check the address, or choose a page from the list.`
  }
  return null
}

/** The note for a product that is not in the shop now, by its address part; null for one that is. */
function offShopNote(slug: string, ctx: CopyContext): string | null {
  const name = ctx.offShop?.get(slug) ?? ctx.sitePaths?.waiting?.get(`/products/${slug}`)
  return name ? `${name} is not in the shop. It is left out until it is published.` : null
}

/** The note for a link to what is not on the shop now (a product, or a page or story still a draft), which the shop shows as plain words or leaves out; null for any other link. */
function closedLinkNote(href: string, ctx: CopyContext): string | null {
  const product = /^\/products\/([^/?#]+)/.exec(href.trim())?.[1]
  const name = (product && ctx.offShop?.get(product)) || (ctx.sitePaths && waitingAt(href, ctx.sitePaths))
  if (!name) return null
  return product ? `${name} is not in the shop. The link does not open until the product is published.` : `${name} is not published yet. The link does not open until it is.`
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
      case 'product': {
        const off = offShopNote(text.trim(), ctx)
        if (off) notes.push({ path: field.path, message: off })
        else if (ctx.productSlugs && !ctx.productSlugs.has(text.trim())) problem(field.path, 'This product is not in the shop. Choose a product from the list.')
        break
      }
      case 'story': {
        if (ctx.sitePaths && !isKnownSitePath(`/journal/${text.trim()}`, ctx.sitePaths)) problem(field.path, 'This story is not published. Choose a story from the list.')
        break
      }
      case 'category': {
        if (ctx.sitePaths && !isKnownSitePath(`/men/${text.trim()}`, ctx.sitePaths)) problem(field.path, 'This category has been removed. Choose another category.')
        break
      }
      case 'meta':
      case 'text': {
        if (field.kind === 'meta' && text.length > META_MAX) {
          problem(field.path, `Keep the description for search engines to ${META_MAX} characters, including details inserted from Settings (currently ${text.length}).`)
        }
        if (field.links) {
          const written = linksIn(raw).map((link) => ({ link, message: addressFactsProblem(link.href) }))
          const off = linksIn(text).flatMap((link) => closedLinkNote(link.href, ctx) ?? [])
          for (const message of off) notes.push({ path: field.path, message })
          const checked = linksIn(text).map((link) => ({ link, message: closedLinkNote(link.href, ctx) ? null : hrefProblem(link.href, ctx) }))
          const found = [...written, ...checked].find((entry) => entry.message)
          if (found?.message) problem(field.path, `The link “${found.link.text}”: ${found.message.charAt(0).toLowerCase()}${found.message.slice(1)}`)
        } else if (/\[[^\]]+\]\([^)]*\)/.test(text)) {
          notes.push({ path: field.path, message: 'Links cannot be used in this field. The square brackets will be shown as text.' })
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
