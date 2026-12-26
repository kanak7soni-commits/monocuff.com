/**
 * The block model for the site's written content: help, legal and house pages, and journal
 * stories. Content is plain typed data; pages render it with the shared components.
 *
 * Inline marks: running text (paragraphs, points, notes, answers, table cells, introductions) may
 * hold links written as [label](href), **bold** and _italic_, and nothing else in the text is
 * markup. `parseInline()` in ./text.ts splits a string into text and link runs.
 * An href is either a site path ("/help/returns", "/legal/terms#refunds"), an https:// address,
 * a tel: number or a mailto: address.
 *
 * Typography: everything here is customer copy, written to design/DESIGN.md §13. Amounts (₹)
 * never appear in titles, h2, h3, quotes or journal text, because those are set in the house
 * face, where amounts never go. The unit test enforces this.
 */

import type { PayMethod } from '@/lib/pay-methods'
import type { Side } from '@/theme/store'

export type { Side }

/** An ISO calendar date, for example "2026-10-26". */
export type IsoDate = `${number}-${number}-${number}`

/**
 * What the shop sells (spec/SIDES.md): both sides, Women only or Men only. Words that hold for one
 * state only carry their own conditions, so every page reads right in all three (src/lib/sides.ts).
 */
export type ShopState = 'both' | 'women' | 'men'

/**
 * "Wording for one side": the words shown instead while the shop sells only women or only men,
 * beside the field they replace (a block's `oneSide` replaces its `text`; elsewhere the field's name
 * is the prefix: `descriptionOneSide`, `titleOneSide`). An empty version uses the main words.
 */
export interface OneSideWording {
  women?: string
  men?: string
}

/**
 * "Show this when the shop sells": the states an item shows in. Absent means always; with both
 * sides open everything whose condition includes 'both' shows, so the shop reads as it does today.
 */
export interface Conditional {
  shownWhen?: ShopState[]
  /**
   * "Show only while this category is on the shop" (STITCHFORD.md §4.6): the address of a category
   * ("t-shirts", for /men/t-shirts). The part is left out while the category is hidden in Catalogue,
   * Categories, so a page never speaks of what customers cannot see. Absent means always.
   */
  category?: string
  /** "Show only while this is offered": something Settings may turn off (OfferedKey). Absent means always. */
  offered?: OfferedKey
}

/**
 * What a part of a page can depend on, by its choice in Settings: the ways to pay, a delivery code,
 * Notify me, customer reviews, PIN codes the shop does not deliver to, a home state outside the express cities,
 * exchanges, a return fee, items in the shop that cannot be returned or can only be exchanged, who sends a return back
 * (the courier collects it, `pickup`, or the customer sends the parcel, `customerSends`), and packing instructions.
 */
export type OfferedKey = PayMethod | (typeof OTHER_OFFERS)[number]
export const OTHER_OFFERS = ['deliveryCode', 'notify', 'reviews', 'limitedArea', 'homeState', 'exchanges', 'returnFee', 'returnLimits', 'pickup', 'customerSends', 'packing'] as const

/** A question with its answer; one about something the shop may stop offering says what (`Conditional.offered`). */
export interface FaqItem extends Pick<Conditional, 'offered'> {
  question: string
  answer: string
}

/** A point of a list with a condition or one-side wording (a plain string otherwise). */
export interface ListItem extends Conditional {
  text: string
  oneSide?: OneSideWording
}

/** A row of a table with a condition (a plain array of cells otherwise). */
export interface TableRow extends Conditional {
  cells: string[]
}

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
  /** The point kept in view where its frame is another shape ("50% 20%"); the centre when left out. */
  position?: string
  /** Set in italic before the caption, as on the boards: "One layer at a time." */
  title?: string
  /** What the frame shows, then the model's height and size where a model is shown. */
  caption?: string
  titleOneSide?: OneSideWording
  captionOneSide?: OneSideWording
  /** In a gallery: the states this photograph shows in (an image section's own condition otherwise). */
  shownWhen?: ShopState[]
  /** In a gallery: the category it shows with (`Conditional.category`). */
  category?: string
}

export type Block = (
  /** A paragraph. In journal stories the first paragraph takes the drop cap. */
  | { type: 'p'; text: string; oneSide?: OneSideWording }
  /** A section heading. `id` is the anchor for "On this page" lists and links such as /legal/terms#refunds. */
  | { type: 'h2'; text: string; id: string; oneSide?: OneSideWording }
  | { type: 'h3'; text: string; id?: string; oneSide?: OneSideWording }
  /** Points: plain strings, or `ListItem`s where a point has a condition or one-side wording. */
  | { type: 'list'; items: (string | ListItem)[]; ordered?: boolean }
  /**
   * A data table. The first cell of each row is the row header. `numeric` marks columns of
   * digits (sizes, measurements), which are right-aligned in tabular figures. A row is an array of
   * cells, or a `TableRow` where it has a condition.
   */
  | { type: 'table'; caption: string; head: string[]; rows: (string[] | TableRow)[]; numeric?: boolean[] }
  /** A short notice set apart from the text (the `Notice` component, info tone). */
  | { type: 'note'; text: string; oneSide?: OneSideWording }
  /** Term and description pairs: contact routes, company details. Renders as a <dl>. */
  | { type: 'dl'; items: { term: string; text: string }[] }
  /** Questions and answers. Renders as an `Accordion`, all closed, and as FAQPage structured data. */
  | { type: 'faq'; items: FaqItem[] }
  /**
   * A captioned photograph. `full` runs the width of the page, `wide` the width of the text
   * grid, and `aside` sits in the right-hand column beside the paragraphs that follow it.
   */
  | ({ type: 'image'; layout?: 'full' | 'wide' | 'aside' } & Figure)
  /** Two (or three) photographs side by side, each with its own caption. */
  | { type: 'gallery'; images: Figure[] }
  /** A pull quote (journal) with the tailor's chalk bracket; `cite` names the speaker and role. */
  | { type: 'quote'; text: string; cite?: string; oneSide?: OneSideWording }
  /** A product card beside the text, with "Shop the Oxford Shirt". `slug` is a catalogue product slug. */
  | { type: 'product'; slug: string }
  /** A link drawn as a button (outlined: the page's own button after its introduction is the filled one). */
  | { type: 'button'; label: string; href: string }
  /**
   * A row of product cards under an optional heading: the products chosen (`slugs`, in order), or
   * the newest of a collection (`collection`: a category's address, "new-in" or "sale", with
   * `count` of them). Left out, with its heading, while none of them is in the shop.
   */
  | { type: 'products'; title?: string; from: 'picked' | 'newest'; slugs: string[]; collection?: string; count?: ProductsCount }
  /**
   * A size chart as a table, drawn from the live size charts (Catalogue, Size guide in the office)
   * when the page renders, so the size guide page and drawer always agree. `unit` chooses
   * centimetres (the default) or inches.
   */
  | { type: 'sizeChart'; chart: SizeChartKey; unit?: 'cm' | 'in' }
) &
  /** Every section can say when it shows (SIDES.md §12.1, STITCHFORD.md §4.6). */
  Conditional

/** The size charts: shirts, and T-shirts, which are cut and sized differently (STITCHFORD.md §4.6). */
export type SizeChartKey = 'shirts' | 'tShirts'

export type BlockType = Block['type']

/** How many of a collection's newest a Products section can show; as many can be chosen by hand. */
export const PRODUCTS_COUNTS = [3, 4, 6, 8] as const
export type ProductsCount = (typeof PRODUCTS_COUNTS)[number]
export const PRODUCTS_MAX = 8

/** `offers` holds the campaign pages at /offers/…: a festival, a launch, a sale. */
export type ContentSection = 'help' | 'legal' | 'house' | 'offers'

/** A page of written content: help, legal, about, credits, campaigns. */
export interface ContentPage {
  slug: string
  /** The route the page is served at. */
  href: `/${string}`
  section: ContentSection
  /** The H1, and the document title before " | Stitchford". */
  title: string
  /** The meta description: one or two plain sentences, under 160 characters. */
  description: string
  descriptionOneSide?: OneSideWording
  /** The standfirst under the H1. */
  intro?: string
  introOneSide?: OneSideWording
  /** Shown as "Last updated 26 October 2026" (legal pages). */
  updated?: IsoDate
  /** Links shown as buttons after the intro, at most one primary (the first). */
  actions?: { label: string; href: string }[]
  /** Campaign pages: the photograph across the page above the title, with the point its frame keeps in view. */
  hero?: Pick<Figure, 'src' | 'width' | 'height' | 'alt'> & { position?: string }
  blocks: Block[]
}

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
  /** Its kind ("Fit"), shown above the title, from the owner's list (Site, Journal, Journal page). */
  category: string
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
  /** The slug of the story offered as "Read next"; left out, the newest other story. */
  readNext?: string
}
