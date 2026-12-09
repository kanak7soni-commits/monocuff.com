/**
 * Pure helpers for the office's section editor (src/ui/admin/BlockEditor): the kinds of section it
 * offers with a line on each, a fresh section of each kind, the one line that sums a section up in
 * the list, a heading's address worked out from its words, and the helpers for a table's columns.
 * "Section" is what staff read for a block of the content model (src/content/types.ts).
 */

import { plainText } from '@/content/text'
import type { Block, ListItem, TableRow } from '@/content/types'
import { normaliseShownWhen, shownWhenLine } from '@/lib/sides'
import { BLOCK_LABELS } from './content'

export type BlockType = Block['type']

export interface BlockKind {
  type: BlockType
  label: string
  /** What it is for, in one line, under its name in the menu. */
  description: string
}

/** The menu's sections, in the order offered. */
export const BLOCK_KINDS: readonly BlockKind[] = [
  { type: 'p', label: BLOCK_LABELS.p, description: 'Words, with links and facts.' },
  { type: 'h2', label: BLOCK_LABELS.h2, description: 'Starts a part of the page; listed under On this page.' },
  { type: 'h3', label: BLOCK_LABELS.h3, description: 'A heading inside a part.' },
  { type: 'list', label: BLOCK_LABELS.list, description: 'Points, with bullets or numbered.' },
  { type: 'table', label: BLOCK_LABELS.table, description: 'Rows and columns, such as sizes or delivery times.' },
  { type: 'note', label: BLOCK_LABELS.note, description: 'A short notice set apart from the words.' },
  { type: 'dl', label: BLOCK_LABELS.dl, description: 'Pairs such as Telephone and its number.' },
  { type: 'faq', label: BLOCK_LABELS.faq, description: 'Questions that open to show their answers.' },
  { type: 'image', label: BLOCK_LABELS.image, description: 'One photograph, with its caption.' },
  { type: 'gallery', label: BLOCK_LABELS.gallery, description: 'Two or three photographs in a row.' },
  { type: 'quote', label: BLOCK_LABELS.quote, description: 'A few words set large, with who said them.' },
  { type: 'product', label: BLOCK_LABELS.product, description: 'A product from the shop, with its price and a link.' },
  { type: 'sizeChart', label: BLOCK_LABELS.sizeChart, description: 'A size chart from Catalogue, Size guide.' },
]

/** The size charts, as staff know them. */
export const SIZE_CHART_LABELS: Record<Extract<Block, { type: 'sizeChart' }>['chart'], string> = {
  women: 'Women’s sizes',
  menCoats: 'Men’s coats and tailoring',
  menKnitwear: 'Men’s knitwear',
  gloves: 'Gloves',
}

/** A photograph's places on the page. */
export const IMAGE_LAYOUTS = [
  { value: 'wide', label: 'Wide', hint: 'As wide as the words, or wider in a story.' },
  { value: 'full', label: 'The whole width', hint: 'Across the whole page.' },
  { value: 'aside', label: 'Small, beside the words', hint: 'In the column beside the words.' },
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
    case 'sizeChart':
      return { type: 'sizeChart', chart: 'women', unit: 'cm' }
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
    case 'sizeChart':
      // The women's chart is shown in one unit at a time, so two of them are told apart by it.
      return block.chart === 'women' ? `${SIZE_CHART_LABELS.women}, ${block.unit === 'in' ? 'inches' : 'centimetres'}` : SIZE_CHART_LABELS[block.chart]
  }
}

/** "Heading: Refunds" for buttons and announcements ("Move Heading: Refunds up"). */
export function blockName(block: Block, index: number, productName?: (slug: string) => string | undefined, fill?: (text: string) => string): string {
  const excerpt = blockExcerpt(block, productName, fill)
  return excerpt ? `${BLOCK_LABELS[block.type]}: ${excerpt}` : `${BLOCK_LABELS[block.type]} ${index + 1}`
}

/** When a section shows, in the list's muted line; null when it always does. */
export function blockWhenLine(block: Block): string | null {
  return shownWhenLine(normaliseShownWhen(block.shownWhen))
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

/* ───────────────────────── Points and rows ───────────────────────── */

/** A point as the editor holds it (always an object). */
export function asListItem(item: string | ListItem): ListItem {
  return typeof item === 'string' ? { text: item } : item
}

/** A point as stored: a plain string when it has no condition and no one-side wording. */
export function storedListItem(item: ListItem): string | ListItem {
  const shownWhen = normaliseShownWhen(item.shownWhen)
  const oneSide = item.oneSide && (item.oneSide.women || item.oneSide.men) ? item.oneSide : undefined
  if (!shownWhen && !oneSide) return item.text
  return { text: item.text, ...(oneSide ? { oneSide } : {}), ...(shownWhen ? { shownWhen } : {}) }
}

/** A row as the editor holds it (always an object). */
export function asTableRow(row: string[] | TableRow): TableRow {
  return Array.isArray(row) ? { cells: row } : row
}

/** A row as stored: plain cells when it has no condition. */
export function storedTableRow(row: TableRow): string[] | TableRow {
  const shownWhen = normaliseShownWhen(row.shownWhen)
  return shownWhen ? { cells: row.cells, shownWhen } : row.cells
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

/** The product slugs a list of sections shows (product sections). */
export function productSlugsIn(blocks: readonly Block[]): string[] {
  return [...new Set(blocks.flatMap((block) => (block.type === 'product' && block.slug ? [block.slug] : [])))]
}
