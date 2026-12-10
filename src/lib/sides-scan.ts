/**
 * "Worth reading again" (spec/SIDES.md §20.3): what the owner may want to read before turning a side
 * off. Advice, never a refusal. Pure and unit tested (tests/unit/sides-office.test.ts); the server
 * (src/server/admin/site/sides.ts) gathers what still shows in the new state and passes it here.
 *
 * What is looked for, in what still shows (pages and stories resolved for the new state, so items
 * whose "Show this when the shop sells" or "Wording for one side" already covers it are skipped):
 * - photographs and product sections of pieces that will be hidden, Read next that will be
 *   replaced, Shop the story left with nothing;
 * - links to addresses that will be hidden (pages, stories, menus, footer, announcement, home pages,
 *   collection introductions);
 * - the closed side's words, its product names and the names of the fabrics that will be hidden,
 *   everywhere; the words of its category names the open side does not use, in link labels and
 *   menus only ("tailoring" is also the craft in running text);
 * - the open side's categories with nothing on sale.
 */

import { otherSide, sideName, sidePossessive, type Side } from './sides'
import { inSentence, pieceList } from '@/ui/ShopTheLook/words'
import type { WorthReading } from './admin-sides'

const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
const inWords = (n: number) => NUMBER_WORDS[n] ?? String(n)

/** The closed side's words (§20.3), as whole words, either apostrophe. */
export const CLOSED_SIDE_WORDS: Record<Side, readonly string[]> = {
  men: ['men', 'men’s', "men's", 'man', 'menswear', 'gentlemen', 'his'],
  women: ['women', 'women’s', "women's", 'woman', 'womenswear', 'ladies', 'her', 'heel'],
}

/** The words of a side's category names the other side does not use (scanned in link labels and menus only). */
export function categoryWordsOnlyOf(closedNames: readonly string[], openNames: readonly string[]): string[] {
  const words = (names: readonly string[]) => new Set(names.flatMap((n) => n.toLowerCase().split(/[^\p{L}]+/u)).filter((w) => w.length > 2 && w !== 'and'))
  const open = words(openNames)
  return [...words(closedNames)].filter((w) => !open.has(w))
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A whole-word, case-blind pattern for any of these words or names. */
export function wordsPattern(words: readonly string[]): RegExp | null {
  const list = [...new Set(words.filter(Boolean))].sort((a, b) => b.length - a.length).map(escape)
  return list.length ? new RegExp(`(?<![\\p{L}\\p{N}])(${list.join('|')})(?![\\p{L}\\p{N}])`, 'iu') : null
}

/** A short excerpt around a match: "…loden from the Tyrol…". */
export function excerpt(text: string, match: RegExpExecArray, around = 28): string {
  const plain = text.replace(/\[([^\]]+)\]\([^()\s]+\)/g, '$1')
  const at = plain.toLowerCase().indexOf(match[0].toLowerCase())
  if (at < 0) return match[0]
  const start = Math.max(0, plain.lastIndexOf(' ', Math.max(0, at - around)) + 1)
  const endSpace = plain.indexOf(' ', at + match[0].length + around)
  const end = endSpace < 0 ? plain.length : endSpace
  return `${start > 0 ? '…' : ''}${plain.slice(start, end).trim()}${end < plain.length ? '…' : ''}`
}

/** Something that still shows in the new state, with its words and links, for the scan. */
export interface ScanItem {
  /** "Wool that lasts", "About monocuff", "Menus and footer". */
  where: string
  /** Its editor in the office. */
  href: string | null
  /** Running text, titles, captions and descriptions (scanned for words, product and fabric names). */
  texts: string[]
  /** Link labels and menu items (scanned for the closed side's category words too). */
  labels: string[]
  /** Links, as `{ label, href }`: one leading to an address that will be hidden is listed. */
  links: { label: string; href: string }[]
  /** A story: its photographs of hidden pieces, its product sections of hidden pieces, Read next and Shop the story. */
  story?: { hiddenPhotos: string[]; hiddenProducts: string[]; readNextHidden: boolean; shopTheStoryEmpty: boolean }
  /** A page: its photographs and product sections of hidden pieces. */
  page?: { hiddenPhotos: string[]; hiddenProducts: string[] }
  /** A home page's picks with a stand-in (§5.4), in words. */
  standIns?: string[]
}

export interface ScanContext {
  /** The side being turned off. */
  closed: Side
  /** The names of its products that will be hidden ("The Reading Coat"). */
  productNames: readonly string[]
  /** The names of the fabrics that will be hidden ("Loden"). */
  fabricNames: readonly string[]
  /** Its category names, and the open side's (for the category words). */
  closedCategoryNames: readonly string[]
  openCategoryNames: readonly string[]
  /** Whether a link still leads somewhere once the side is off. */
  linkIsOpen: (href: string) => boolean
  /** The open side's categories (shown) with nothing on sale in the new state, and how many it shows. */
  emptyCategories: readonly string[]
  shownCategories: number
}

/** Every entry of "Worth reading again" for turning `context.closed` off, in a stable order. */
export function worthReadingAgain(items: readonly ScanItem[], context: ScanContext): WorthReading[] {
  const own = sidePossessive(context.closed)
  const entries: WorthReading[] = []
  const words = wordsPattern([...CLOSED_SIDE_WORDS[context.closed]])
  const names = wordsPattern([...context.productNames.flatMap((n) => [n, n.replace(/^The /, '')]), ...context.fabricNames])
  const categoryWords = wordsPattern(categoryWordsOnlyOf(context.closedCategoryNames, context.openCategoryNames))

  // Stories and pages: photographs and product sections of hidden pieces.
  for (const item of items) {
    const hidden = item.story ?? item.page
    if (!hidden) continue
    const pieces = [...new Set([...hidden.hiddenPhotos, ...hidden.hiddenProducts])]
    if (hidden.hiddenPhotos.length) {
      const n = hidden.hiddenPhotos.length
      entries.push({ text: `${item.where}: ${inWords(n)} ${n === 1 ? 'photograph shows' : 'photographs show'} ${namesOf(hidden.hiddenPhotos)}, so ${n === 1 ? 'it' : 'they'} will not show.`, href: item.href })
    }
    const products = hidden.hiddenProducts.filter((p) => !hidden.hiddenPhotos.includes(p))
    if (products.length) {
      entries.push({ text: `${item.where}: ${products.length === 1 ? 'a product section shows' : `${inWords(products.length)} product sections show`} ${namesOf(products)}, so ${products.length === 1 ? 'it' : 'they'} will not show.`, href: item.href })
    }
    void pieces
  }

  // Read next replaced, grouped: "A and B: their Read next is a men's story, so the newest other story shows instead."
  const readNext = items.filter((i) => i.story?.readNextHidden)
  if (readNext.length) {
    const where = listOf(readNext.map((i) => i.where))
    entries.push({
      text: `${where}: ${readNext.length === 1 ? 'its' : 'their'} Read next is a ${own} story, so the newest other story shows instead.`,
      href: readNext.length === 1 ? readNext[0]!.href : '/admin/site/journal',
    })
  }
  for (const item of items.filter((i) => i.story?.shopTheStoryEmpty)) {
    entries.push({ text: `${item.where}: no piece in Shop the story stays on sale, so the story ends with Read next.`, href: item.href })
  }

  // Home pages: the picks that take a stand-in.
  for (const item of items) for (const line of item.standIns ?? []) entries.push({ text: `${item.where}: ${line}`, href: item.href })

  // Links to hidden addresses.
  for (const item of items) {
    const closedLinks = item.links.filter((l) => l.href.startsWith('/') && !context.linkIsOpen(l.href))
    if (!closedLinks.length) continue
    const labels = [...new Set(closedLinks.map((l) => `“${l.label}”`))]
    entries.push({
      text: `${item.where}: ${listOf(labels)} ${labels.length === 1 ? 'links' : 'link'} to a page that will be hidden, so ${labels.length === 1 ? 'it shows' : 'they show'} as words without a link, or ${labels.length === 1 ? 'is' : 'are'} left out of a menu.`,
      href: item.href,
    })
  }

  // Words: the closed side's, its products' and hidden fabrics' names (everywhere); its category words (labels only).
  for (const item of items) {
    const hits: string[] = []
    for (const text of item.texts) {
      for (const pattern of [words, names]) {
        const match = pattern?.exec(text)
        if (match) hits.push(`“${excerpt(text, match)}”`)
      }
    }
    for (const label of item.labels) {
      for (const pattern of [words, names, categoryWords]) {
        const match = pattern?.exec(label)
        if (match) hits.push(`“${label}”`)
      }
    }
    const unique = [...new Set(hits)].slice(0, 3)
    if (unique.length) entries.push({ text: `${item.where}: ${unique.join(', ')} ${unique.length === 1 ? 'reads' : 'read'} oddly with ${sideName(context.closed)} off.`, href: item.href })
  }

  // The open side's categories with nothing on sale (decision 34).
  if (context.emptyCategories.length) {
    const n = context.emptyCategories.length
    const open = sidePossessive(otherSide(context.closed))
    entries.push({
      text: `${listOf(context.emptyCategories)} ${n === 1 ? 'has' : 'have'} no items, so ${n === 1 ? 'one' : inWords(n)} of the ${inWords(context.shownCategories)} links in the ${open} menu ${n === 1 ? 'leads' : 'lead'} to an empty page. You can hide ${n === 1 ? 'it' : 'them'} in Categories until ${n === 1 ? 'it has' : 'they have'} something in ${n === 1 ? 'it' : 'them'}.`,
      href: '/admin/categories',
    })
  }
  return entries
}

/** "the Reading Coat" / "the Reading Coat and the Moss Crew" (inside a sentence). */
function namesOf(names: readonly string[]): string {
  return pieceList([...new Set(names)].map(inSentence))
}

/** "A", "A and B", "A, B and C". */
function listOf(items: readonly string[]): string {
  if (items.length < 2) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`
}
