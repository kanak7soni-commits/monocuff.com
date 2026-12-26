/**
 * Pure helpers for the office's section editor (src/ui/admin/BlockEditor): the kinds of section it
 * offers with a line on each, a fresh section of each kind, the one line that sums a section up in
 * the list, a heading's address worked out from its words, and the helpers for a table's columns.
 * "Section" is what staff read for a block of the content model (src/content/types.ts).
 */

import { plainText } from '@/content/text'
import { OTHER_OFFERS, type Block, type Conditional, type ListItem, type OfferedKey, type TableRow } from '@/content/types'
import { PAY_BY_WORDS, type PayMethod } from '@/lib/pay-methods'
import { normaliseShownWhen, shownWhenLine } from '@/lib/sides'
import { BLOCK_LABELS } from './content'
import { SIZE_CHART_LABELS } from './size-charts'

export type BlockType = Block['type']

export interface BlockKind {
  type: BlockType
  label: string
  /** What it is for, in one line, under its name in the menu. */
  description: string
}

/** The menu's sections, in the order offered. */
export const BLOCK_KINDS: readonly BlockKind[] = [
  { type: 'p', label: BLOCK_LABELS.p, description: 'Text, with links and details from Settings.' },
  { type: 'h2', label: BLOCK_LABELS.h2, description: 'Starts a new section, listed under On this page.' },
  { type: 'h3', label: BLOCK_LABELS.h3, description: 'A heading within a section.' },
  { type: 'list', label: BLOCK_LABELS.list, description: 'Bulleted or numbered points.' },
  { type: 'table', label: BLOCK_LABELS.table, description: 'Rows and columns, such as sizes or delivery times.' },
  { type: 'note', label: BLOCK_LABELS.note, description: 'A short notice set apart from the text.' },
  { type: 'dl', label: BLOCK_LABELS.dl, description: 'Pairs such as Telephone and its number.' },
  { type: 'faq', label: BLOCK_LABELS.faq, description: 'Questions that open to show their answers.' },
  { type: 'image', label: BLOCK_LABELS.image, description: 'One photograph with a caption.' },
  { type: 'gallery', label: BLOCK_LABELS.gallery, description: 'Two or three photographs in a row.' },
  { type: 'quote', label: BLOCK_LABELS.quote, description: 'A short quotation in large text, with its source.' },
  { type: 'product', label: BLOCK_LABELS.product, description: 'A product from the shop, with its price and a link.' },
  { type: 'products', label: BLOCK_LABELS.products, description: 'Up to eight products, or the newest products in a collection.' },
  { type: 'button', label: BLOCK_LABELS.button, description: 'A link drawn as a button.' },
  { type: 'sizeChart', label: BLOCK_LABELS.sizeChart, description: 'A size chart from Catalogue, Size guide.' },
]

export { SIZE_CHART_LABELS }

/** A photograph's places on the page. */
export const IMAGE_LAYOUTS = [
  { value: 'wide', label: 'Wide', hint: 'As wide as the text, or wider in a story.' },
  { value: 'full', label: 'Full width', hint: 'Across the whole page.' },
  { value: 'aside', label: 'Small, beside the text', hint: 'In the column beside the text.' },
] as const

/** A fresh section of a kind, ready to fill in. */
export function newBlock(type: BlockType): Block {
  switch (type) {
    case 'p':
      return { type: 'p', text: '' }
    case 'h2':
      return { type: 'h2', text: '', id: '' }
    case 'h3':
      return { type: 'h3', text: '' }
    case 'list':
      return { type: 'list', items: [''] }
    case 'table':
      return { type: 'table', caption: '', head: ['', ''], rows: [['', '']], numeric: [false, false] }
    case 'note':
      return { type: 'note', text: '' }
    case 'dl':
      return { type: 'dl', items: [{ term: '', text: '' }] }
    case 'faq':
      return { type: 'faq', items: [{ question: '', answer: '' }] }
    case 'image':
      return { type: 'image', src: '', alt: '' }
    case 'gallery':
      return {
        type: 'gallery',
        images: [
          { src: '', alt: '' },
          { src: '', alt: '' },
        ],
      }
    case 'quote':
      return { type: 'quote', text: '' }
    case 'product':
      return { type: 'product', slug: '' }
    case 'products':
      return { type: 'products', from: 'picked', slugs: [] }
    case 'button':
      return { type: 'button', label: '', href: '' }
    case 'sizeChart':
      return { type: 'sizeChart', chart: 'shirts', unit: 'cm' }
  }
}

const clipped = (text: string, max = 70) => {
  const plain = plainText(text).replace(/\s+/g, ' ').trim()
  return plain.length > max ? `${plain.slice(0, max - 1).trimEnd()}…` : plain
}

/**
 * The words that sum a section up in the list: its heading, its first words, its photograph's
 * description. `fill` fills in facts before the words are cut short and their links taken out, so
 * a fact that is a link ({{phoneLink}}) reads as its words.
 */
export function blockExcerpt(block: Block, productName?: (slug: string) => string | undefined, fill: (text: string) => string = (text) => text): string {
  const clip = (text: string, max = 70) => clipped(fill(text), max)
  switch (block.type) {
    case 'p':
    case 'h2':
    case 'h3':
    case 'note':
    case 'quote':
      return clip(block.text)
    case 'list': {
      const first = block.items[0]
      const text = first === undefined ? '' : typeof first === 'string' ? first : first.text
      return `${block.items.length} ${block.items.length === 1 ? 'point' : 'points'}${text ? `: ${clip(text, 50)}` : ''}`
    }
    case 'table':
      return block.caption ? clip(block.caption) : `${block.head.length} columns, ${block.rows.length} ${block.rows.length === 1 ? 'row' : 'rows'}`
    case 'dl':
      return clip(
        block.items
          .map((i) => i.term)
          .filter(Boolean)
          .join(', '),
      )
    case 'faq':
      return `${block.items.length} ${block.items.length === 1 ? 'question' : 'questions'}${block.items[0]?.question ? `: ${clip(block.items[0].question, 50)}` : ''}`
    case 'image':
      return clip(block.title || block.alt)
    case 'gallery':
      return `${block.images.length} photographs`
    case 'product':
      return block.slug ? (productName?.(block.slug) ?? block.slug) : ''
    case 'button':
      return clip(block.label)
    case 'products': {
      if (block.title) return clip(block.title)
      if (block.from === 'newest') return block.collection ? 'Newest products in a collection' : ''
      return clip(block.slugs.map((slug) => productName?.(slug) ?? slug).join(', '))
    }
    case 'sizeChart':
      // A chart is shown in one unit at a time, so two of them are told apart by it.
      return `${SIZE_CHART_LABELS[block.chart]}, ${block.unit === 'in' ? 'inches' : 'centimetres'}`
  }
}

/** "Heading: Refunds" for buttons and announcements ("Move Heading: Refunds up"). */
export function blockName(block: Block, index: number, productName?: (slug: string) => string | undefined, fill?: (text: string) => string): string {
  const excerpt = blockExcerpt(block, productName, fill)
  return excerpt ? `${BLOCK_LABELS[block.type]}: ${excerpt}` : `${BLOCK_LABELS[block.type]} ${index + 1}`
}

const OFFER_LINES: Record<(typeof OTHER_OFFERS)[number], string> = {
  deliveryCode: 'Shown only while a delivery code is used',
  notify: 'Shown only while Notify me is on',
  reviews: 'Shown only while ratings and reviews are shown',
  limitedArea: 'Shown only while some PIN codes are not served',
  homeState: 'Shown only while part of your home state is outside the express cities and remote areas',
  exchanges: 'Shown only while exchanges are offered',
  returnFee: 'Shown only while there is a return fee',
  returnLimits: 'Shown only while some items cannot be returned',
  pickup: 'Shown only while returns are collected by doorstep pickup',
  customerSends: 'Shown only while customers send their returns',
  packing: 'Shown only while there are packing instructions',
}

/** "Shown only while customers can pay by UPI", for a part that follows a choice in Settings; null for the rest. */
export function offeredLine(offered: OfferedKey | undefined): string | null {
  if (!offered) return null
  return offered in OFFER_LINES ? OFFER_LINES[offered as keyof typeof OFFER_LINES] : `Shown only while customers can pay by ${PAY_BY_WORDS[offered as PayMethod]}`
}

/** When a section shows, in the list's muted line; null when it always does. */
export function blockWhenLine(block: Block): string | null {
  return [shownWhenLine(normaliseShownWhen(block.shownWhen)), offeredLine(block.offered)].filter(Boolean).join('. ') || null
}

/**
 * A heading's address worked out from its words ("Refunds and exchanges" → "refunds-and-exchanges"),
 * kept to 60 characters and made different from the addresses already taken ("refunds-2").
 */
export function anchorFor(text: string, taken: readonly string[] = []): string {
  const base =
    plainText(text)
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[’']/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 56)
      .replace(/-+$/g, '') || 'section'
  if (!taken.includes(base)) return base
  for (let n = 2; ; n++) if (!taken.includes(`${base}-${n}`)) return `${base}-${n}`
}

/** Every heading address in the sections but the one at `except`. */
export function anchorsIn(blocks: readonly Block[], except?: number): string[] {
  return blocks.flatMap((block, index) => (index !== except && (block.type === 'h2' || block.type === 'h3') && block.id ? [block.id] : []))
}

/* ───────────────────────── Bold and italic ───────────────────────── */

/** A copy of a section, to go below it: the same words, and a heading link of its own. */
export function copyBlock(blocks: readonly Block[], index: number): Block {
  const copy = structuredClone(blocks[index]!)
  if ('id' in copy && copy.id) copy.id = anchorFor(copy.text, anchorsIn(blocks))
  return copy
}

/**
 * What Bold and Italic put in the words, for a selection from `start` to `end`: the words marked
 * (**words**, _words_), without the spaces around them; the word the cursor is in when nothing is
 * highlighted; words to type over at an empty place; and the words without their marks when they had
 * them. `from` and `to` are what `words` replaces.
 */
export function markedWords(text: string, start: number, end: number, mark: '**' | '_'): { from: number; to: number; words: string } {
  let from = start
  let to = end
  if (from === to) {
    while (from > 0 && /[\p{L}\p{N}’-]/u.test(text[from - 1]!)) from--
    while (to < text.length && /[\p{L}\p{N}’-]/u.test(text[to]!)) to++
    if (from === to) return { from, to, words: `${mark}${mark === '**' ? 'bold' : 'italic'} text${mark}` }
  }
  while (from < to && /\s/.test(text[from]!)) from++
  while (to > from && /\s/.test(text[to - 1]!)) to--
  const words = text.slice(from, to)
  const size = mark.length
  if (text.slice(from - size, from) === mark && text.slice(to, to + size) === mark) return { from: from - size, to: to + size, words }
  if (words.length > 2 * size && words.startsWith(mark) && words.endsWith(mark)) return { from, to, words: words.slice(size, -size) }
  return { from, to, words: `${mark}${words}${mark}` }
}

/* ───────────────────────── Points and rows ───────────────────────── */

/** A point as the editor holds it (always an object). */
export function asListItem(item: string | ListItem): ListItem {
  return typeof item === 'string' ? { text: item } : item
}

/** The conditions the editor does not change, kept with a point or row it stores again. */
function kept({ category, offered }: Conditional): Conditional {
  return { ...(category ? { category } : {}), ...(offered ? { offered } : {}) }
}

/** A point as stored: a plain string when it has no condition and no one-side wording. */
export function storedListItem(item: ListItem): string | ListItem {
  const shownWhen = normaliseShownWhen(item.shownWhen)
  const oneSide = item.oneSide && (item.oneSide.women || item.oneSide.men) ? item.oneSide : undefined
  if (!shownWhen && !oneSide && !item.category && !item.offered) return item.text
  return { text: item.text, ...(oneSide ? { oneSide } : {}), ...(shownWhen ? { shownWhen } : {}), ...kept(item) }
}

/** A row as the editor holds it (always an object). */
export function asTableRow(row: string[] | TableRow): TableRow {
  return Array.isArray(row) ? { cells: row } : row
}

/** A row as stored: plain cells when it has no condition. */
export function storedTableRow(row: TableRow): string[] | TableRow {
  const shownWhen = normaliseShownWhen(row.shownWhen)
  return shownWhen || row.category || row.offered ? { cells: row.cells, ...(shownWhen ? { shownWhen } : {}), ...kept(row) } : row.cells
}

type Table = Extract<Block, { type: 'table' }>

/** The table with a new empty column at the end. */
export function addColumn(table: Table): Table {
  return {
    ...table,
    head: [...table.head, ''],
    numeric: [...(table.numeric ?? table.head.map(() => false)), false],
    rows: table.rows.map((row) => {
      const r = asTableRow(row)
      return storedTableRow({ ...r, cells: [...r.cells, ''] })
    }),
  }
}

/** The table without the column at `index` (its cells in every row go too). */
export function removeColumn(table: Table, index: number): Table {
  const drop = <T>(list: readonly T[]) => list.filter((_, i) => i !== index)
  return {
    ...table,
    head: drop(table.head),
    numeric: drop(table.numeric ?? table.head.map(() => false)),
    rows: table.rows.map((row) => {
      const r = asTableRow(row)
      return storedTableRow({ ...r, cells: drop(r.cells) })
    }),
  }
}

/** The table with the column at `from` moved one place (its cells in every row move too). */
export function moveColumn(table: Table, from: number, by: -1 | 1): Table {
  const to = from + by
  if (to < 0 || to >= table.head.length) return table
  const swap = <T>(list: readonly T[]) => {
    const copy = [...list]
    ;[copy[from], copy[to]] = [copy[to]!, copy[from]!]
    return copy
  }
  return {
    ...table,
    head: swap(table.head),
    numeric: swap(table.numeric ?? table.head.map(() => false)),
    rows: table.rows.map((row) => {
      const r = asTableRow(row)
      return storedTableRow({ ...r, cells: swap(r.cells) })
    }),
  }
}

/** The product slugs a list of sections shows (Product and Products sections). */
export function productSlugsIn(blocks: readonly Block[]): string[] {
  return [...new Set(blocks.flatMap((block) => (block.type === 'product' && block.slug ? [block.slug] : block.type === 'products' && block.from === 'picked' ? block.slugs : [])))]
}
