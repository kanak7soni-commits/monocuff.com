/**
 * The schemas of the site's written content, as the office stores it: the block model
 * (src/content/types.ts) for written pages and journal stories, the pages and stories themselves,
 * the journal's index, the Women and Men home pages, the bands they share and the collection words.
 * Limits fit the shop's layout. Stored text may hold facts ({{returnDays}}, see ./facts.ts) and
 * links written [label](address).
 */

import { z } from 'zod'
import { OTHER_OFFERS, type Block, type ContentPage, type ContentSection, type Figure, type JournalStory, type OneSideWording, type ShopState } from '@/content/types'
import { PAY_METHODS } from '@/lib/pay-methods'
import { normaliseShownWhen, SHOP_STATES } from '@/lib/sides'
import { ADDRESS_PART, addressPart, altSchema, cropSchema, hrefSchema, isoDateSchema, line, linkSchema, optionalProse, photoSrcSchema, productSlugSchema, prose } from './fields'
import { chalkProblem } from './home'

/* ───────────────────────── What the shop sells (spec/SIDES.md §12) ───────────────────────── */

/**
 * "Show this when the shop sells": the states an item shows in. Left out (or all three ticked) means
 * always; none ticked is refused.
 */
export const shownWhenSchema = z
  .array(z.enum(SHOP_STATES, { error: 'Choose when this is shown.' }))
  .min(1, 'Choose at least one: Women and men, Women only or Men only.')
  .optional()
  .transform((when): ShopState[] | undefined => normaliseShownWhen(when))

/** "Show only while this is offered": a way to pay, or another choice of Settings (OfferedKey). Left out means always. */
export const offeredConditionSchema = z.enum([...PAY_METHODS, ...OTHER_OFFERS]).optional()

/** "Show only while this category is on the shop" (STITCHFORD.md §4.6): a category's address, such as t-shirts. Left out means always. */
export const categoryConditionSchema = z
  .string()
  .trim()
  .max(40, 'Choose a category from the list.')
  .refine((value) => !value || ADDRESS_PART.test(value), 'Choose a category from the list.')
  .optional()
  .transform((value) => value || undefined)

/** "Wording for one side" for a field: kept only when a version is written. */
export function oneSideSchema(what: string, max: number, { singleLine = false }: { singleLine?: boolean } = {}) {
  const version = z
    .string()
    .trim()
    .max(max, `Keep the replacement text for ${what} to ${max.toLocaleString('en-IN')} characters.`)
    .refine((value) => !singleLine || !/[\r\n]/.test(value), `Keep ${what} on one line.`)
    .optional()
  return z
    .object({ women: version, men: version })
    .optional()
    .transform((wording): OneSideWording | undefined => {
      if (!wording?.women && !wording?.men) return undefined
      return { ...(wording.women ? { women: wording.women } : {}), ...(wording.men ? { men: wording.men } : {}) }
    })
}

/* ───────────────────────── Photographs ───────────────────────── */

/**
 * The width and height in pixels of an uploaded photograph, kept beside its address so the shop
 * can size it without looking it up (`editorialImage()` in src/lib/images.ts). Built-in
 * photographs leave them out: their sizes are in src/data/images.json. The office's photograph
 * picker always fills them in; the copy checks refuse an uploaded photograph without them.
 */
const pixels = z.number().int().min(1).max(20_000).optional()

export const figureSchema = z.object({
  src: photoSrcSchema,
  width: pixels,
  height: pixels,
  alt: altSchema,
  /** Set in italic before the caption. */
  title: optionalProse('the photograph’s title', 80),
  caption: optionalProse('the caption', 300),
  titleOneSide: oneSideSchema('the photograph’s title', 80, { singleLine: true }),
  captionOneSide: oneSideSchema('the caption', 300),
})

/** A photograph with its crop, for the home pages and bands. */
export const framedPhotoSchema = z.object({
  src: photoSrcSchema,
  width: pixels,
  height: pixels,
  alt: altSchema,
  position: cropSchema,
})

/* ───────────────────────── Blocks ───────────────────────── */

const anchor = z
  .string({ error: 'Enter the heading link.' })
  .trim()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lower-case letters, numbers and hyphens for the heading link, for example refunds.')
  .max(60, 'Keep the heading link to 60 characters.')

const items = <T extends z.ZodTypeAny>(item: T, what: string, max: number) => z.array(item).min(1, `Add at least one ${what}.`).max(max, `Add up to ${max} ${what}s.`)

/** A point of a list: a string, or `{ text, oneSide, shownWhen, category, offered }` when it has a condition or one-side wording (stored as a string otherwise). */
const listItemSchema = z
  .preprocess(
    (value) => (typeof value === 'string' ? { text: value } : value),
    z.object({ text: prose('the point', 400), oneSide: oneSideSchema('the point', 400), shownWhen: shownWhenSchema, category: categoryConditionSchema, offered: offeredConditionSchema }),
  )
  .transform((item) =>
    item.oneSide || item.shownWhen || item.category || item.offered
      ? { text: item.text, ...(item.oneSide ? { oneSide: item.oneSide } : {}), ...(item.shownWhen ? { shownWhen: item.shownWhen } : {}), ...(item.category ? { category: item.category } : {}), ...(item.offered ? { offered: item.offered } : {}) }
      : item.text,
  )

/** A row of a table: its cells, or `{ cells, shownWhen, category, offered }` when it has a condition (stored as the cells otherwise). */
const tableRowSchema = z
  .preprocess(
    (value) => (Array.isArray(value) ? { cells: value } : value),
    z.object({ cells: z.array(z.string().trim().max(200, 'Keep each cell to 200 characters.')), shownWhen: shownWhenSchema, category: categoryConditionSchema, offered: offeredConditionSchema }),
  )
  .transform((row) =>
    row.shownWhen || row.category || row.offered ? { cells: row.cells, ...(row.shownWhen ? { shownWhen: row.shownWhen } : {}), ...(row.category ? { category: row.category } : {}), ...(row.offered ? { offered: row.offered } : {}) } : row.cells,
  )

const cellsOf = (row: string[] | { cells: string[] }) => (Array.isArray(row) ? row : row.cells)

const when = { shownWhen: shownWhenSchema, category: categoryConditionSchema, offered: offeredConditionSchema }

export const blockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('p'), text: prose('the paragraph', 1500), oneSide: oneSideSchema('the paragraph', 1500), ...when }),
  z.object({ type: z.literal('h2'), text: line('the heading', 80), id: anchor, oneSide: oneSideSchema('the heading', 80, { singleLine: true }), ...when }),
  z.object({ type: z.literal('h3'), text: line('the heading', 80), id: anchor.optional(), oneSide: oneSideSchema('the heading', 80, { singleLine: true }), ...when }),
  z.object({ type: z.literal('list'), items: items(listItemSchema, 'point', 30), ordered: z.boolean().optional(), ...when }),
  z
    .object({
      type: z.literal('table'),
      caption: line('the caption', 120),
      head: z.array(line('the column heading', 40)).min(2, 'A table needs at least two columns.').max(8, 'A table can have up to 8 columns.'),
      rows: z.array(tableRowSchema).min(1, 'Add at least one row.').max(80, 'A table can have up to 80 rows.'),
      numeric: z.array(z.boolean()).optional(),
      ...when,
    })
    .superRefine((table, ctx) => {
      table.rows.forEach((row, index) => {
        const cells = cellsOf(row)
        if (cells.length !== table.head.length) ctx.addIssue({ code: 'custom', path: ['rows', index], message: `Row ${index + 1} has ${cells.length} cells; the table has ${table.head.length} columns.` })
      })
      if (table.numeric && table.numeric.length !== table.head.length) ctx.addIssue({ code: 'custom', path: ['numeric'], message: 'Set each column to text or numbers.' })
    }),
  z.object({ type: z.literal('note'), text: prose('the note', 400), oneSide: oneSideSchema('the note', 400), ...when }),
  z.object({ type: z.literal('dl'), items: items(z.object({ term: line('the term', 40), text: prose('the description', 300) }), 'term', 20), ...when }),
  z.object({ type: z.literal('faq'), items: items(z.object({ question: line('the question', 160), answer: prose('the answer', 1200), offered: offeredConditionSchema }), 'question', 20), ...when }),
  z.object({ type: z.literal('image'), layout: z.enum(['full', 'wide', 'aside']).optional(), ...figureSchema.shape, ...when }),
  z.object({ type: z.literal('gallery'), images: z.array(figureSchema.extend(when)).min(2, 'A gallery has two or three photographs.').max(3, 'A gallery has two or three photographs.'), ...when }),
  z.object({ type: z.literal('quote'), text: prose('the quotation', 300), cite: optionalProse('the attribution', 100), oneSide: oneSideSchema('the quotation', 300), ...when }),
  z.object({ type: z.literal('product'), slug: productSlugSchema, ...when }),
  z.object({ type: z.literal('sizeChart'), chart: z.enum(['shirts', 'tShirts']), unit: z.enum(['cm', 'in']).optional(), ...when }),
])

export const blocksSchema = z.array(blockSchema).min(1, 'Add at least one section.').max(120, 'A page can have up to 120 sections.')

/** What each kind of section is called in the office. */
export const BLOCK_LABELS: Record<Block['type'], string> = {
  p: 'Paragraph',
  h2: 'Heading',
  h3: 'Subheading',
  list: 'List',
  table: 'Table',
  note: 'Note',
  dl: 'Terms and descriptions',
  faq: 'Questions and answers',
  image: 'Photograph',
  gallery: 'Photographs side by side',
  quote: 'Quote',
  product: 'Product',
  sizeChart: 'Size chart',
}

/* ───────────────────────── Written pages ───────────────────────── */

export const CONTENT_SECTIONS = ['help', 'legal', 'house'] as const satisfies readonly ContentSection[]

/** Where each section's pages live, and what the office calls it. */
export const SECTION_PATHS: Record<ContentSection, { prefix: string; label: string }> = {
  help: { prefix: '/help/', label: 'Help' },
  legal: { prefix: '/legal/', label: 'Legal' },
  house: { prefix: '/about/', label: 'About' },
}

/**
 * Pages the shop's own screens link to by address (checkout, sign in, the newsletter, product pages,
 * the bag, the header): editable, never unpublished, removed or moved. A link added in code to
 * another written page means adding that page here (tests/unit/fixed-pages.test.ts).
 */
export const FIXED_PAGES = [
  '/about',
  '/credits',
  '/legal/terms',
  '/legal/privacy',
  '/help/delivery',
  '/help/returns',
  '/help/contact',
  '/help/size-guide',
] as const

export function isFixedPage(href: string): boolean {
  return (FIXED_PAGES as readonly string[]).includes(href)
}

/** A written page as stored: its words and sections. Its address, section and order are the row's. */
export const pageDocumentSchema = z.object({
  /** The H1, and the browser tab's title. */
  title: line('the title', 80),
  /** For search engines and link previews (checked at 160 characters with its facts filled in). */
  description: line('the description for search engines', 300, { min: 50 }),
  descriptionOneSide: oneSideSchema('the description for search engines', 300, { singleLine: true }),
  intro: optionalProse('the introduction', 400),
  introOneSide: oneSideSchema('the introduction', 400),
  /** Legal pages: "Last updated 26 October 2026". */
  updated: isoDateSchema.optional(),
  /** Buttons after the introduction; the first is the page's one filled button. */
  actions: z.array(linkSchema).max(2, 'A page can have up to two buttons.').optional(),
  blocks: blocksSchema,
})
export type PageDocument = z.output<typeof pageDocumentSchema>

/** A stored page with its row's address: the shape the shop's ContentPage renders. */
export function toContentPage(row: { href: string; section: ContentSection; slug: string }, document: PageDocument): ContentPage {
  return { slug: row.slug, href: row.href as ContentPage['href'], section: row.section, ...document } as ContentPage
}

/** A page's words without its address, as stored. */
export function pageDocumentOf(page: ContentPage): PageDocument {
  const document: Record<string, unknown> = { ...page }
  for (const key of ['slug', 'href', 'section']) delete document[key]
  return document as PageDocument
}

/* ───────────────────────── Journal ───────────────────────── */

export const JOURNAL_CATEGORIES = ['Fit', 'Fabric', 'Care'] as const

/*
 * The journal holds shirt guides (STITCHFORD.md §8), so its kinds are Fit, Fabric and Care. A story
 * stored under one of the kinds the shop started with (or an earlier version of one, restored) reads
 * as the kind nearest to it rather than failing its checks and dropping off the journal, and is saved
 * again under it: Fittings as Fit, Making as Fabric and Travel as Care. Stitchford offers no fittings,
 * so a story about one is about fit at most.
 */
const EARLIER_CATEGORIES: Readonly<Record<string, (typeof JOURNAL_CATEGORIES)[number]>> = { Fittings: 'Fit', Making: 'Fabric', Travel: 'Care' }

const storyCategorySchema = z.preprocess(
  (value) => (typeof value === 'string' && Object.hasOwn(EARLIER_CATEGORIES, value) ? EARLIER_CATEGORIES[value] : value),
  z.enum(JOURNAL_CATEGORIES, { error: 'Choose a category for the story.' }),
)
export const JOURNAL_THEMES = ['slate', 'sage', 'rust'] as const

export const storyDocumentSchema = z.object({
  title: line('the title', 100),
  description: line('the description for search engines', 300, { min: 50 }),
  /** The italic line under the title. */
  standfirst: line('the summary', 300),
  category: storyCategorySchema,
  /** Which journal it belongs to: Women, Men or both. */
  side: z.enum(['women', 'men', 'both'], { error: 'Choose Women, Men or both.' }),
  author: line('the author’s name', 60),
  photographer: optionalProse('the photographer’s name', 60),
  date: isoDateSchema,
  hero: figureSchema,
  /** The card's photograph, when it is not the hero. */
  teaser: figureSchema.optional(),
  /** The seasonal ground (DESIGN.md §4.5); never shown in words. */
  theme: z.enum(JOURNAL_THEMES).optional(),
  blocks: blocksSchema,
  /** "Shop the story", in order. */
  productSlugs: z.array(productSlugSchema).max(6, 'Choose up to 6 products.'),
  /** The story offered as "Read next" (its address). */
  readNext: addressPart('the Read next story'),
})
export type StoryDocument = z.output<typeof storyDocumentSchema>

/** A stored story with its address and reading time: the shape the journal renders. */
export function toJournalStory(slug: string, document: StoryDocument, readMinutes: number): JournalStory {
  return { slug, href: `/journal/${slug}`, ...document, readMinutes } as JournalStory
}

/** A story's words without its address and reading time (worked out from its words when shown). */
export function storyDocumentOf(story: JournalStory): StoryDocument {
  const document: Record<string, unknown> = { ...story }
  for (const key of ['slug', 'href', 'readMinutes']) delete document[key]
  return document as StoryDocument
}

export const journalIndexSchema = z.object({
  title: line('the title', 60),
  description: line('the description for search engines', 300, { min: 50 }),
  intro: line('the introduction', 200),
})
export type JournalIndexDocument = z.output<typeof journalIndexSchema>

/* ───────────────────────── Home pages ───────────────────────── */

/** Each address once in a list: a second time is refused at its place ("look.2"). */
function onlyOnce(message: string) {
  return (list: readonly string[], ctx: z.RefinementCtx) => {
    list.forEach((item, index) => {
      if (list.indexOf(item) !== index) ctx.addIssue({ code: 'custom', path: [index], message })
    })
  }
}

const shirts = (max: number) =>
  z.array(productSlugSchema).max(max, `Choose up to ${max} products.`).superRefine(onlyOnce('This product is already in the list.'))

/** A link that may be left empty (both its words and address blank): kept only when written. */
const optionalLinkSchema = z.preprocess((value) => {
  if (!value || typeof value !== 'object') return undefined
  const { label, href } = value as { label?: unknown; href?: unknown }
  return !String(label ?? '').trim() && !String(href ?? '').trim() ? undefined : value
}, linkSchema.optional())

/** "Wording for one side" for a link: the link used instead while the shop sells only women or only men. */
const linkOneSideSchema = z
  .object({ women: optionalLinkSchema, men: optionalLinkSchema })
  .optional()
  .transform((wording) => {
    if (!wording?.women && !wording?.men) return undefined
    return { ...(wording.women ? { women: wording.women } : {}), ...(wording.men ? { men: wording.men } : {}) }
  })

/**
 * One side's home page (home.women, home.men): the campaign of src/content/campaign.ts. Fields added
 * after the starting content was first loaded (`title`, the one-side words, the neck label and the
 * fabric story's fabric) may be missing from a stored value: the shop then uses the side's own title,
 * the main words, the season and the first fabric with shirts. The gifting band's pieces (`gifts`)
 * went with the band (STITCHFORD.md §8): a value stored with them still parses (the key is dropped) and
 * is saved again without them.
 */
export const homeDocumentSchema = z
  .object({
    /** The browser tab's and search results' title, before " | Stitchford": "Women’s clothing". */
    title: line('the title', 60).optional(),
    description: line('the description for search engines', 300, { min: 50 }),
    /** The full-width photograph from 768 px. */
    hero: framedPhotoSchema,
    /** The phone's photograph. */
    phoneHero: framedPhotoSchema,
    /** The italic line under the photograph. */
    heroTitle: line('the photograph caption', 100),
    /** The pieces worn in the photograph, in order (none: the caption stands alone). */
    look: shirts(4),
    /**
     * The label above the headline: one short fact, "Made in India" (DESIGN.md §7). Left out (a
     * value stored before it was editable), the label names the season, as it used to.
     */
    label: line('the label above the headline', 30).optional(),
    headline: z.object({
      text: line('the headline', 60),
      /** The one word with the tailor's chalk mark: a word of the headline, as written there. */
      chalk: line('the underlined word', 30),
    }),
    intro: prose('the paragraph', 600),
    /** The paragraph while the shop sells this side only (spec/SIDES.md §5). */
    introOneSide: oneSideSchema('the paragraph', 600),
    /** The page's one filled button. */
    primary: linkSchema,
    secondary: linkSchema,
    /** The second link while the shop sells this side only (spec/SIDES.md §5). */
    secondaryOneSide: linkOneSideSchema,
    /** The product beside Shop by category. */
    categoryFeature: z.object({ slug: productSlugSchema, position: cropSchema }),
    /**
     * The fabric the fabric story tells (its address, a fabric of Catalogue, Fabrics): its swatch,
     * words and facts are the catalogue's. Left out, or with no shirt on sale in it, the band tells the
     * first fabric that has one.
     */
    fabric: addressPart('the fabric').optional(),
    /** The journal stories the band shows (their addresses), in order; none: the newest four. */
    journal: z
      .array(addressPart('the story'))
      .max(4, 'Choose up to 4 stories.')
      .superRefine(onlyOnce('This story is already in the list.')),
  })
  .superRefine((home, ctx) => {
    const problem = chalkProblem(home.headline.text, home.headline.chalk)
    if (problem) ctx.addIssue({ code: 'custom', path: ['headline', 'chalk'], message: problem })
  })
export type HomeDocument = z.output<typeof homeDocumentSchema>

/** A row of the services band: the service's name and a line about it. */
const serviceRowSchema = z.object({
  name: line('the heading', 40),
  text: prose('the text', 160),
})

/** A fact of the making band: a short heading and a sentence or two. */
const makingFactSchema = z.object({
  title: line('the heading', 40),
  text: prose('the text', 200),
})

/**
 * The bands both home pages share (home.bands): the making band and Our services. Either may be
 * missing from a value stored before it was editable, and the returns row from Our services: each
 * then reads as the starting content (`servicesWith` and `MAKING_BAND` in src/content/campaign.ts).
 * Stitchford has no gifting season, no atelier and no fittings, alterations or repairs
 * (STITCHFORD.md §8): the gifting band, the atelier band, the fitting link and the alterations and
 * repairs rows are gone, and a value stored with them still parses (their keys are dropped) and is
 * saved again without them.
 */
export const homeBandsSchema = z.object({
  /**
   * The making band (DESIGN.md §7), on the inverse ground: a title and up to three plain facts about
   * how the shirts are made, set in the house face beside a drawing on marker paper.
   */
  making: z
    .object({
      title: line('the title', 60),
      facts: z.array(makingFactSchema).min(1, 'Add at least one point.').max(3, 'Add up to three points.'),
    })
    .optional(),
  /**
   * Our services: delivery, returns and help with size, near the foot of both pages: its words only.
   * Its links open fixed addresses (the delivery row /help/delivery, the returns row /help/returns,
   * the chat the store's WhatsApp address). Every word but the title is set in the shop face, so the
   * rows can state the amounts the settings decide.
   */
  services: z
    .object({
      title: line('the title', 40),
      sentence: prose('the text', 240),
      whatsappLink: line('the WhatsApp link text', 48),
      delivery: serviceRowSchema,
      returns: serviceRowSchema.optional(),
    })
    .optional(),
})
export type HomeBandsDocument = z.output<typeof homeBandsSchema>
export type HomeServicesBand = NonNullable<HomeBandsDocument['services']>
export type HomeMakingBand = NonNullable<HomeBandsDocument['making']>

/* ───────────────────────── Collections ───────────────────────── */

/** A collection's key: "men/oxford-shirts", "men/new-in", "men/sale". */
export const collectionKeySchema = z
  .string()
  .trim()
  .regex(/^(women|men)\/[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Choose a collection.')

export const lookRowSchema = z.object({
  side: z.enum(['women', 'men']),
  /** The collection that shows it (a category's address, new-in or sale). */
  slug: addressPart('the collection'),
  eyebrow: line('the label above the title', 40),
  title: line('the title', 60),
  caption: line('the caption', 160),
  productSlugs: shirts(4).refine((list) => list.length > 0, 'Choose at least one product.'),
  image: framedPhotoSchema.omit({ position: true }),
})

const emptySentenceSchema = z.object({
  before: line('the text before the category name', 60),
  after: line('the text after the category name', 80),
})

/** What an empty collection says (spec/SIDES.md §6 for the one-side words). */
export const emptyWordsSchema = z.object({
  title: line('the heading', 60),
  category: z.object({ women: emptySentenceSchema, men: emptySentenceSchema }),
  categoryOneSide: z.object({ women: emptySentenceSchema, men: emptySentenceSchema }),
  newIn: line('the New in message', 160),
  saleTitle: line('the Sale heading', 60),
  sale: line('the Sale message', 160),
})

/*
 * The collections' words. The fittings tile that filled a short last row, and the list of
 * collections it was hidden in, went with the fittings (STITCHFORD.md §8): a value stored with them
 * still parses (their keys are dropped) and is saved again without them.
 */
export const collectionsDocumentSchema = z.object({
  /** The paragraph beside a collection's heading, by collection; a collection without one shows its category's description. */
  introductions: z.record(collectionKeySchema, prose('the introduction', 400)),
  /** Full-width "shop the look" rows inside a collection's grid, one per collection at most. */
  lookRows: z
    .array(lookRowSchema)
    .max(40, 'Add up to 40 Shop the look sections.')
    .superRefine((rows, ctx) => {
      rows.forEach((row, index) => {
        if (rows.findIndex((other) => other.side === row.side && other.slug === row.slug) !== index) {
          ctx.addIssue({ code: 'custom', path: [index, 'slug'], message: 'This collection already has a Shop the look section.' })
        }
      })
    }),
  /** What an empty collection says; missing from a value stored before it was editable (the starting words stand in). */
  empty: emptyWordsSchema.optional(),
})
export type CollectionsDocument = z.output<typeof collectionsDocumentSchema>

export { hrefSchema, linkSchema }
export type { Figure }
