/**
 * The block model for the site's written content: help, legal and house pages, and journal
 * stories. Content is plain typed data; pages render it with the shared components.
 *
 * Inline links: any text field may contain links written as [label](href), and nothing else in
 * the text is markup. `parseInline()` in ./text.ts splits a string into text and link runs.
 * An href is either a site path ("/help/returns", "/legal/terms#refunds"), an https:// address,
 * a tel: number or a mailto: address.
 *
 * Typography: everything here is customer copy, written to design/DESIGN.md §13. Amounts (₹)
 * never appear in titles, h2, h3, quotes or journal text, because those are set in the house
 * serif, which has no rupee sign. The unit test enforces this.
 */

import type { Side } from '@/theme/store'

/** An ISO calendar date, for example "2026-10-26". */
export type IsoDate = `${number}-${number}-${number}`

/**
 * A photograph: a built-in one from /public/images (`src` is a key of src/data/images.json) or one
 * uploaded to the office's library (`src` is its address, with `width` and `height`). Size it with
 * `editorialImage(figure)` from src/lib/images.ts.
 */
export interface Figure {
  src: string
  /** An uploaded photograph's size in pixels (built-in ones are in src/data/images.json): see `editorialImage()` in src/lib/images.ts. */
  width?: number
  height?: number
  /** What is actually in the frame, for screen readers. */
  alt: string
  /** Set in italic before the caption, as on the boards: "One layer at a time." */
  title?: string
  /** What the frame shows, then the model's height and size where a model is shown. */
  caption?: string
}

export type Block =
  /** A paragraph. In journal stories the first paragraph takes the drop cap. */
  | { type: 'p'; text: string }
  /** A section heading. `id` is the anchor for "On this page" lists and links such as /legal/terms#refunds. */
  | { type: 'h2'; text: string; id: string }
  | { type: 'h3'; text: string; id?: string }
  | { type: 'list'; items: string[]; ordered?: boolean }
  /**
   * A data table. The first cell of each row is the row header. `numeric` marks columns of
   * digits (sizes, measurements), which are right-aligned in tabular figures.
   */
  | { type: 'table'; caption: string; head: string[]; rows: string[][]; numeric?: boolean[] }
  /** A short notice set apart from the text (the `Notice` component, info tone). */
  | { type: 'note'; text: string }
  /** Term and description pairs: contact routes, company details. Renders as a <dl>. */
  | { type: 'dl'; items: { term: string; text: string }[] }
  /** Questions and answers. Renders as an `Accordion`, all closed, and as FAQPage structured data. */
  | { type: 'faq'; items: { question: string; answer: string }[] }
  /**
   * A captioned photograph. `full` runs the width of the page, `wide` the width of the text
   * grid, and `aside` sits in the right-hand column beside the paragraphs that follow it.
   */
  | ({ type: 'image'; layout?: 'full' | 'wide' | 'aside' } & Figure)
  /** Two (or three) photographs side by side, each with its own caption. */
  | { type: 'gallery'; images: Figure[] }
  /** A pull quote (journal) with the tailor's chalk bracket; `cite` names the speaker and role. */
  | { type: 'quote'; text: string; cite?: string }
  /** A product card beside the text, with "Shop the Reading Coat". `slug` is a catalogue product slug. */
  | { type: 'product'; slug: string }
  /**
   * A size chart as a table, drawn from the live size charts (Catalogue, Size guide in the office)
   * when the page renders, so the size guide page and drawer always agree. `unit` chooses
   * centimetres or inches for the women's chart; the others show both.
   */
  | { type: 'sizeChart'; chart: SizeChartKey; unit?: 'cm' | 'in' }

/** The size charts: women's, men's coats and tailoring, men's knitwear, gloves. */
export type SizeChartKey = 'women' | 'menCoats' | 'menKnitwear' | 'gloves'

export type BlockType = Block['type']

export type ContentSection = 'help' | 'legal' | 'house'

/** A page of written content: help, legal, about, services, gift cards, credits. */
export interface ContentPage {
  slug: string
  /** The route the page is served at. */
  href: `/${string}`
  section: ContentSection
  /** The H1, and the document title before " | Tenter". */
  title: string
  /** The meta description: one or two plain sentences, under 160 characters. */
  description: string
  /** The standfirst under the H1. */
  intro?: string
  /** Shown as "Last updated 26 October 2026" (legal pages). */
  updated?: IsoDate
  /** Links shown as buttons after the intro, at most one primary (the first). */
  actions?: { label: string; href: string }[]
  blocks: Block[]
}

export type JournalCategory = 'Making' | 'Care' | 'Fittings' | 'Travel'

/**
 * Seasonal grounds a story may borrow from its photographs (design/DESIGN.md §4.5). These are
 * internal names and never appear in customer copy.
 */
export type JournalTheme = 'slate' | 'sage' | 'rust'

export interface JournalStory {
  slug: string
  href: `/journal/${string}`
  title: string
  /** The meta description. */
  description: string
  /** The italic line under the title. */
  standfirst: string
  category: JournalCategory
  /** Which side's journal the story belongs to; 'both' appears on Women and Men. */
  side: Side | 'both'
  /** Reading time, worked out from the text and photographs by `readingMinutes()` in ./text.ts. */
  readMinutes: number
  author: string
  /** Who took the photographs, for the byline. Omitted when they come from several photographers. */
  photographer?: string
  date: IsoDate
  hero: Figure
  /** The image on journal cards (home page, journal index, Read next), when it differs from the hero. */
  teaser?: Figure
  theme?: JournalTheme
  blocks: Block[]
  /** Catalogue slugs for "Shop the story", in order. */
  productSlugs: string[]
  /** The slug of the story offered as "Read next". */
  readNext: string
}
