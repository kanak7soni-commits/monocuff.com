/**
 * Helpers for reading the content model: split text into link runs for rendering, list every
 * customer-visible string of a block (for tests and search), count words for reading time, and
 * show a page or story as the shop reads it in a state (both sides, Women only, Men only).
 */

import { SPECIAL_COLLECTIONS } from '@/lib/listing'
import { oneSide, shownIn } from '@/lib/sides'
import type { Block, Conditional, ContentPage, Figure, JournalStory, ListItem, OfferedKey, OneSideWording, ShopState, TableRow } from './types'

/** Words set in one way: plain, bold, italic, or both. */
export interface TextRun {
  text: string
  bold?: true
  italic?: true
}

/** A run of words, or a link. `text` is always the plain words; a link with bold or italic in it gives its words as `runs` too. */
export type InlineRun = ({ kind: 'text' } & TextRun) | { kind: 'link'; text: string; href: string; runs?: TextRun[] }

/** A piece of a link's address, which has no spaces, and round brackets only in pairs ("https://en.wikipedia.org/wiki/Madras_(cloth)"). */
export const ADDRESS_PIECE = String.raw`(?:[^()\s]|\([^()\s]*\))`
/** A link in running text, [words](address): the one expression every reader of links uses. */
const LINK = new RegExp(String.raw`\[([^\]]+)\]\((${ADDRESS_PIECE}+)\)`, 'g')
const WHOLE_ADDRESS = new RegExp(`^${ADDRESS_PIECE}+$`)
/** **bold**: from the first word to the last, so "4 ** 5" stays as typed. */
const BOLD = /\*\*(?=[^\s*])([^*]*[^\s*])\*\*/g
/** _italic_: only around whole words, so an address or a name such as first_last keeps its underscores. */
const ITALIC = /(?<![\p{L}\p{N}_])_(?=[^\s_])([^_]*[^\s_])_(?![\p{L}\p{N}_])/gu

/** The words between two places in a text, split where bold or italic starts and ends, their marks left out. */
type Styled = (start: number, end: number) => TextRun[]

function styledRuns(text: string): Styled {
  // The marks are looked for outside the links' addresses, which may hold underscores of their own.
  const words = text.replace(LINK, (whole, label: string, href: string) => `[${label}](${href.replace(/[_*]/g, '-')})`)
  const dropped = new Set<number>()
  const spans = { bold: [] as [number, number][], italic: [] as [number, number][] }
  for (const [kind, pattern, width] of [
    ['bold', BOLD, 2],
    ['italic', ITALIC, 1],
  ] as const) {
    for (const match of words.matchAll(pattern)) {
      const end = match.index + match[0].length
      spans[kind].push([match.index, end])
      for (let i = 0; i < width; i++) dropped.add(match.index + i).add(end - 1 - i)
    }
  }
  const within = (list: readonly [number, number][], at: number) => list.some(([from, to]) => at >= from && at < to)
  return (start, end) => {
    if (!dropped.size) return start < end ? [{ text: text.slice(start, end) }] : []
    const runs: TextRun[] = []
    for (let at = start; at < end; at++) {
      if (dropped.has(at)) continue
      const bold = within(spans.bold, at)
      const italic = within(spans.italic, at)
      const last = runs.at(-1)
      if (last && Boolean(last.bold) === bold && Boolean(last.italic) === italic) last.text += text[at]!
      else runs.push({ text: text[at]!, ...(bold ? { bold } : {}), ...(italic ? { italic } : {}) })
    }
    return runs
  }
}

/** "Read our [returns policy](/help/returns)." → text, link, text runs; **bold** and _italic_ words as runs of their own. */
export function parseInline(text: string): InlineRun[] {
  const styled = styledRuns(text)
  const plain = (start: number, end: number) => styled(start, end).map((run): InlineRun => ({ kind: 'text', ...run }))
  const runs: InlineRun[] = []
  let last = 0
  for (const match of text.matchAll(LINK)) {
    runs.push(...plain(last, match.index))
    const words = styled(match.index + 1, match.index + 1 + match[1]!.length)
    runs.push({ kind: 'link', text: words.map((run) => run.text).join(''), href: match[2]!, ...(words.some((run) => run.bold || run.italic) ? { runs: words } : {}) })
    last = match.index + match[0].length
  }
  runs.push(...plain(last, text.length))
  return runs
}

/** The text as a reader sees it, without the marks of links, bold and italic. */
export function plainText(text: string): string {
  return parseInline(text)
    .map((run) => run.text)
    .join('')
}

/** Every link in a string. */
export function linksIn(text: string): { text: string; href: string }[] {
  return parseInline(text).flatMap((r) => (r.kind === 'link' ? [{ text: r.text, href: r.href }] : []))
}

/** What is written like a link and is not read as one ("[our size guide](our size guide)"), so that the shop shows its brackets; null when there is none. */
export function unreadLink(text: string): string | null {
  return /(?:\[[^\]]*)?\]*\]\([^)\n]*\)?/.exec(text.replace(LINK, ' '))?.[0] ?? null
}

/** A link as it is written in running text. Round brackets that are not in pairs would end the address early, so they are encoded. */
export function linkWritten(words: string, href: string): string {
  return `[${words}](${WHOLE_ADDRESS.test(href) ? href : href.replaceAll('(', '%28').replaceAll(')', '%29')})`
}

/**
 * Running text with the words of its links changed and everything else in it as it was typed:
 * `change` is given each link as a reader sees it, and answers its new words, or null to leave it.
 * Bold and italic marks around a link's words stay; marks on part of them go with the old words.
 */
export function withLinkWords(text: string, change: (link: { text: string; href: string }) => string | null): string {
  const links = linksIn(text)
  let index = 0
  return text.replace(LINK, (whole, label: string, href: string) => {
    const link = links[index++]!
    const words = change(link)
    if (words === null) return whole
    const at = label.indexOf(link.text)
    if (at >= 0) return `[${label.slice(0, at)}${words}${label.slice(at + link.text.length)}](${href})`
    // A mark that starts among the words and ends beyond the link is part of the text around it.
    return plainText(label) === link.text ? `[${words}](${href})` : whole
  })
}

/** Running text with the addresses of its links changed and its words as they were typed: `change` is given each address, and answers the new one, or null to leave it. */
export function withLinkAddresses(text: string, change: (href: string) => string | null): string {
  return text.replace(LINK, (whole, label: string, href: string) => {
    const next = change(href)
    return next === null ? whole : linkWritten(label, next)
  })
}

/** Site paths start with a single slash; everything else (https:, tel:, mailto:) is external. */
export function isSitePath(href: string): boolean {
  return href.startsWith('/') && !href.startsWith('//')
}

/* ───────────────────────── Items with conditions ───────────────────────── */

/** A list's point as words, whether a plain string or a `ListItem`. */
export function itemText(item: string | ListItem): string {
  return typeof item === 'string' ? item : item.text
}

/** A table row's cells, whether a plain array or a `TableRow`. */
export function rowCells(row: string[] | TableRow): string[] {
  return Array.isArray(row) ? row : row.cells
}

/** The one-side versions of a field, as strings (for checks and tests). */
function versions(wording: OneSideWording | undefined): string[] {
  return [wording?.women, wording?.men].filter((s): s is string => !!s)
}

function figureStrings(f: Figure): string[] {
  return [f.alt, f.title, f.caption, ...versions(f.titleOneSide), ...versions(f.captionOneSide)].filter((s): s is string => !!s)
}

/** Every string in a block that a customer can read or hear, still carrying link syntax. */
export function blockStrings(block: Block): string[] {
  switch (block.type) {
    case 'p':
    case 'h2':
    case 'h3':
    case 'note':
      return [block.text, ...versions(block.oneSide)]
    case 'list':
      return block.items.flatMap((item) => [itemText(item), ...(typeof item === 'string' ? [] : versions(item.oneSide))])
    case 'table':
      return [block.caption, ...block.head, ...block.rows.flatMap(rowCells)]
    case 'dl':
      return block.items.flatMap((i) => [i.term, i.text])
    case 'faq':
      return block.items.flatMap((i) => [i.question, i.answer])
    case 'image':
      return figureStrings(block)
    case 'gallery':
      return block.images.flatMap(figureStrings)
    case 'quote':
      return [block.text, block.cite, ...versions(block.oneSide)].filter((s): s is string => !!s)
    case 'button':
      return [block.label]
    case 'products':
      return block.title ? [block.title] : []
    case 'product':
    case 'sizeChart':
      return []
  }
}

/** Every customer-visible string on a page, including its title, description and actions. */
export function pageStrings(page: ContentPage): string[] {
  return [
    page.title,
    page.description,
    ...versions(page.descriptionOneSide),
    ...(page.intro ? [page.intro] : []),
    ...versions(page.introOneSide),
    ...(page.actions ?? []).map((a) => a.label),
    ...page.blocks.flatMap(blockStrings),
  ]
}

export function storyStrings(story: JournalStory): string[] {
  return [
    story.title,
    story.description,
    story.standfirst,
    ...figureStrings(story.hero),
    ...(story.teaser ? figureStrings(story.teaser) : []),
    ...story.blocks.flatMap(blockStrings),
  ]
}

/** Words in the running text (paragraphs, headings, lists and quotes; not captions or alt text). */
export function wordCount(blocks: Block[]): number {
  return blocks
    .flatMap((b) => {
      switch (b.type) {
        case 'p':
        case 'h2':
        case 'h3':
        case 'quote':
          return [b.text]
        case 'list':
          return b.items.map(itemText)
        case 'faq':
          return b.items.flatMap((i) => [i.question, i.answer])
        default:
          return []
      }
    })
    .map((t) => plainText(t).split(/\s+/).filter(Boolean).length)
    .reduce((a, b) => a + b, 0)
}

/** Photographs in the running text (single images and each image of a gallery). */
export function photographCount(blocks: Block[]): number {
  return blocks.reduce((n, b) => n + (b.type === 'image' ? 1 : b.type === 'gallery' ? b.images.length : 0), 0)
}

/** Words a minute for a considered read of illustrated long-form text. */
export const WORDS_PER_MINUTE = 180

/**
 * Minutes to read a story: its words at 180 a minute, plus time to look at each photograph
 * (12 seconds for the first, a second less for each one after, never under 3 seconds, as
 * long-form publishers count it). The hero counts as the first photograph. Never less than 2.
 */
export function readingMinutes(blocks: Block[], { hero = true }: { hero?: boolean } = {}): number {
  const photographs = photographCount(blocks) + (hero ? 1 : 0)
  let seconds = (wordCount(blocks) / WORDS_PER_MINUTE) * 60
  for (let i = 0; i < photographs; i++) seconds += Math.max(3, 12 - i)
  return Math.max(2, Math.round(seconds / 60))
}

/** "6-minute read" */
export function readTimeLabel(minutes: number): string {
  return `${minutes}-minute read`
}

/* ───────────────────────── As the shop sells ───────────────────────── */

/** A figure in a state: its one-side title and caption. */
function figureFor<F extends Figure>(figure: F, state: ShopState): F {
  if (state === 'both') return figure
  const title = oneSide(figure.title, figure.titleOneSide, state)
  const caption = oneSide(figure.caption, figure.captionOneSide, state)
  return { ...figure, ...(title === undefined ? {} : { title }), ...(caption === undefined ? {} : { caption }) }
}

/**
 * The sections as the shop shows them in a state (SIDES.md §11.2, §12): sections, points, rows
 * and gallery photographs whose condition leaves the state out are left out, one-side wording
 * replaces the words, and a gallery left with one photograph becomes a photograph beside the text.
 * With both sides open, nothing whose condition includes 'both' changes.
 */
export function blocksFor(blocks: readonly Block[], state: ShopState): Block[] {
  return blocks.flatMap((block): Block[] => {
    if (!shownIn(block.shownWhen, state)) return []
    switch (block.type) {
      case 'p':
      case 'h2':
      case 'h3':
      case 'note':
      case 'quote':
        return [{ ...block, text: oneSide(block.text, block.oneSide, state) }]
      case 'list': {
        const items = block.items.flatMap((item): (string | ListItem)[] =>
          typeof item === 'string' ? [item] : shownIn(item.shownWhen, state) ? [{ ...item, text: oneSide(item.text, item.oneSide, state) }] : [],
        )
        return items.length ? [{ ...block, items }] : []
      }
      case 'table': {
        const rows = block.rows.filter((row) => Array.isArray(row) || shownIn(row.shownWhen, state))
        return rows.length ? [{ ...block, rows }] : []
      }
      case 'image':
        return [figureFor(block, state)]
      case 'gallery': {
        const images = block.images.filter((figure) => shownIn(figure.shownWhen, state)).map((figure) => figureFor(figure, state))
        if (!images.length) return []
        if (images.length === 1) return [{ type: 'image', layout: 'aside', ...images[0]!, shownWhen: block.shownWhen }]
        return [{ ...block, images }]
      }
      default:
        return [block]
    }
  })
}

/** A written page as the shop shows it in a state (description, introduction and sections). */
export function pageFor(page: ContentPage, state: ShopState): ContentPage {
  return {
    ...page,
    description: oneSide(page.description, page.descriptionOneSide, state),
    ...(page.intro === undefined ? {} : { intro: oneSide(page.intro, page.introOneSide, state) }),
    blocks: blocksFor(page.blocks, state),
  }
}

/** A journal story as the shop shows it in a state: its sections, its photographs' wording, and its reading time worked out from what shows. */
export function storyFor(story: JournalStory, state: ShopState): JournalStory {
  const blocks = blocksFor(story.blocks, state)
  return {
    ...story,
    hero: figureFor(story.hero, state),
    ...(story.teaser ? { teaser: figureFor(story.teaser, state) } : {}),
    blocks,
    readMinutes: readingMinutes(blocks),
  }
}

/* ───────────────────────── Without what is off the shop (SIDES.md §11.2, §12.5; STITCHFORD.md §4.6) ───────────────────────── */

/** What is off the shop with a side that is off or a hidden category: their products, those products' own photographs, the addresses that no longer answer, and the page parts tied to the category or to something no longer offered. */
export interface OffShop {
  /** Whether a category is on the shop, by its address ("t-shirts"): a part that shows only with one it does not find is left out. */
  categoryShown: (slug: string) => boolean
  /** The addresses (slugs) of the products hidden with the side or the category. */
  products: ReadonlySet<string>
  /** The photographs (`src`) that are a hidden product's own (`product_images.src`). */
  photographs: ReadonlySet<string>
  /** Whether something a part depends on is offered now (`Conditional.offered`: a way to pay). */
  isOffered: (key: OfferedKey) => boolean
  /** Whether a link still leads somewhere on the shop (src/lib/sides.ts `linkIsOpen`). */
  linkIsOpen: (href: string) => boolean
}

/** Running text with the links to hidden addresses taken out, their words kept, so a sentence never breaks (§12.5). */
export function withOpenLinks(text: string, off: Pick<OffShop, 'linkIsOpen'>): string {
  return text.replace(LINK, (whole, label: string, href: string) => (isSitePath(href) && !off.linkIsOpen(href) ? label : whole))
}

/**
 * The sections without what is off the shop (§11.2): the sections, points, rows and gallery
 * photographs that show only with a category that is hidden, or while a way to pay is offered that is
 * off (a question too); a product section of a hidden piece; a
 * photograph that is one of a hidden piece's own (a gallery left with one becomes a photograph
 * beside the text, as for a condition); and the links to hidden addresses (their words stay).
 */
export function blocksOnShop(blocks: readonly Block[], off: OffShop): Block[] {
  const text = (value: string) => withOpenLinks(value, off)
  const shown = (part: Pick<Conditional, 'category' | 'offered'>) => (part.category === undefined || off.categoryShown(part.category)) && (part.offered === undefined || off.isOffered(part.offered))
  const figure = <F extends Figure>(f: F): F => ({ ...f, ...(f.caption === undefined ? {} : { caption: text(f.caption) }) })
  return blocks.flatMap((block): Block[] => {
    if (!shown(block)) return []
    switch (block.type) {
      case 'p':
      case 'h2':
      case 'h3':
      case 'note':
      case 'quote':
        return [{ ...block, text: text(block.text) }]
      case 'list': {
        const items = block.items.filter((item) => typeof item === 'string' || shown(item)).map((item) => (typeof item === 'string' ? text(item) : { ...item, text: text(item.text) }))
        return items.length ? [{ ...block, items }] : []
      }
      case 'table': {
        const rows = block.rows.filter((row) => Array.isArray(row) || shown(row)).map((row) => (Array.isArray(row) ? row.map(text) : { ...row, cells: row.cells.map(text) }))
        return rows.length ? [{ ...block, rows }] : []
      }
      case 'dl':
        return [{ ...block, items: block.items.map((item) => ({ ...item, text: text(item.text) })) }]
      case 'faq': {
        const items = block.items.filter(shown).map((item) => ({ ...item, answer: text(item.answer) }))
        return items.length ? [{ ...block, items }] : []
      }
      case 'product':
        return off.products.has(block.slug) ? [] : [block]
      case 'button':
        return isSitePath(block.href) && !off.linkIsOpen(block.href) ? [] : [block]
      case 'products': {
        if (block.from === 'newest') return block.collection && ((SPECIAL_COLLECTIONS as readonly string[]).includes(block.collection) || off.categoryShown(block.collection)) ? [block] : []
        const slugs = block.slugs.filter((slug) => !off.products.has(slug))
        return slugs.length ? [{ ...block, slugs }] : []
      }
      case 'image':
        return off.photographs.has(block.src) ? [] : [figure(block)]
      case 'gallery': {
        const images = block.images.filter((f) => shown(f) && !off.photographs.has(f.src)).map(figure)
        if (!images.length) return []
        if (images.length === 1) return [{ type: 'image', layout: 'aside', ...images[0]!, shownWhen: block.shownWhen }]
        return [{ ...block, images }]
      }
      default:
        return [block]
    }
  })
}

/** A written page without what is off the shop: its sections, the links in its introduction, and a button to a hidden address. */
export function pageOnShop(page: ContentPage, off: OffShop): ContentPage {
  return {
    ...page,
    ...(page.intro === undefined ? {} : { intro: withOpenLinks(page.intro, off) }),
    ...(page.actions ? { actions: page.actions.filter((action) => !isSitePath(action.href) || off.linkIsOpen(action.href)) } : {}),
    blocks: blocksOnShop(page.blocks, off),
  }
}

/** A journal story without what is off the shop; Shop the story keeps the pieces on sale, and its reading time follows what is left. */
export function storyOnShop(story: JournalStory, off: OffShop): JournalStory {
  const blocks = blocksOnShop(story.blocks, off)
  return { ...story, blocks, productSlugs: story.productSlugs.filter((slug) => !off.products.has(slug)), readMinutes: readingMinutes(blocks) }
}
