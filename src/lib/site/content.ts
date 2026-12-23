/**
 * The schemas of the site's written content, as the office stores it: the block model
 * (src/content/types.ts) for written pages and journal stories, the pages and stories themselves,
 * the journal's index, the home page with its sections, and the collection words.
 * Limits fit the shop's layout. Stored text may hold facts ({{returnDays}}, see ./facts.ts) and
 * links written [label](address).
 */

import { z } from 'zod'
import { OTHER_OFFERS, PRODUCTS_COUNTS, PRODUCTS_MAX, type Block, type ContentPage, type ContentSection, type Figure, type JournalStory, type OneSideWording, type ShopState } from '@/content/types'
import { FILTER_KEYS, OPENING_SORTS, type FilterKey } from '@/lib/listing'
import { PAY_METHODS } from '@/lib/pay-methods'
import { normaliseShownWhen, SHOP_STATES } from '@/lib/sides'
import { ADDRESS_PART, addressPart, altSchema, cropSchema, hrefSchema, isoDateSchema, line, linkSchema, optionalProse, photoSrcSchema, productSlugSchema, prose, SEARCH_TITLE_MAX } from './fields'
import { ADDED_SECTIONS_MAX, BUILT_IN_SECTIONS, chalkProblem, HOME_WORDS, isAddedSection, JOURNAL_BAND_SIZE, type HomeWord } from './home'
import { servicesAsRows } from './home-defaults'
import { hiddenHomeParts, whileShown, withHidden } from './while-shown'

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
  /** The point kept in view where its frame is another shape; the centre when left out. */
  position: cropSchema,
  /** Set in italic before the caption. */
  title: optionalProse('the photograph’s title', 80),
  caption: optionalProse('the caption', 300),
  titleOneSide: oneSideSchema('the photograph’s title', 80, { singleLine: true }),
  captionOneSide: oneSideSchema('the caption', 300),
})

/** A photograph with its crop, for the home page. */
export const framedPhotoSchema = z.object({
  src: photoSrcSchema,
  width: pixels,
  height: pixels,
  alt: altSchema,
  position: cropSchema,
})

/* ───────────────────────── Blocks ───────────────────────── */

/** Each address once in a list: a second time is refused at its place ("look.2"). */
function onlyOnce(message: string) {
  return (list: readonly string[], ctx: z.RefinementCtx) => {
    list.forEach((item, index) => {
      if (list.indexOf(item) !== index) ctx.addIssue({ code: 'custom', path: [index], message })
    })
  }
}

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
  z.object({ type: z.literal('button'), ...linkSchema.shape, ...when }),
  z
    .object({
      type: z.literal('products'),
      title: line('the heading', 80, { min: 0 })
        .optional()
        .transform((value) => value || undefined),
      from: z.enum(['picked', 'newest'], { error: 'Choose which products to show.' }),
      slugs: z.array(productSlugSchema).max(PRODUCTS_MAX, `Choose up to ${PRODUCTS_MAX} products.`).superRefine(onlyOnce('This product is already in the list.')),
      collection: addressPart('the collection').optional(),
      count: z.literal([...PRODUCTS_COUNTS], { error: 'Choose how many products to show.' }).optional(),
      ...when,
    })
    .superRefine((section, ctx) => {
      if (section.from === 'picked' && !section.slugs.length) ctx.addIssue({ code: 'custom', path: ['slugs'], message: 'Choose at least one product.' })
      if (section.from === 'newest' && !section.collection) ctx.addIssue({ code: 'custom', path: ['collection'], message: 'Choose a collection.' })
    }),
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
  products: 'Products',
  button: 'Button',
  sizeChart: 'Size chart',
}

/* ───────────────────────── Written pages ───────────────────────── */

export const CONTENT_SECTIONS = ['help', 'legal', 'house', 'offers'] as const satisfies readonly ContentSection[]

/** Where each section's pages live, and what the office calls it. */
export const SECTION_PATHS: Record<ContentSection, { prefix: string; label: string }> = {
  help: { prefix: '/help/', label: 'Help' },
  legal: { prefix: '/legal/', label: 'Legal' },
  house: { prefix: '/about/', label: 'About' },
  offers: { prefix: '/offers/', label: 'Campaign' },
}

/**
 * Pages the shop's own screens link to by address (checkout, sign in, the newsletter, product pages,
 * the bag, the header), and About and Credits: editable, never removed or moved. A link added in code to
 * another written page means adding that page here (tests/unit/fixed-pages.test.ts). Only
 * those the shop can do without (`mayUnpublish`) can be unpublished.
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

/** The credits for the photographs, data and typefaces in use. */
export const CREDITS_PAGE = '/credits'

/** Whether a page can be unpublished: every page but the fixed ones, and of those About and Credits, which no screen of the shop links to (once no menu or page does either). */
export function mayUnpublish(href: string): boolean {
  return !isFixedPage(href) || href === '/about' || href === CREDITS_PAGE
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
  /** Campaign pages: the photograph across the page above the title. */
  hero: framedPhotoSchema.optional(),
  blocks: blocksSchema,
})
export type PageDocument = z.output<typeof pageDocumentSchema>

/** The day each page's words last changed without the page being edited, by the page's id (src/server/admin/site/page-dates.ts). */
export const pageDatesSchema = z.record(z.string(), isoDateSchema)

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

/** The kinds of story the journal starts with (STITCHFORD.md §8). The owner edits the list in Site, Journal, Journal page. */
export const JOURNAL_CATEGORIES = ['Fit', 'Fabric', 'Care'] as const

const storyCategorySchema = line('the category', 24).refine((value) => !/[{}]/.test(value), 'Curly brackets cannot be used in this field.')

export const JOURNAL_THEMES = ['slate', 'sage', 'rust'] as const

export const storyDocumentSchema = z.object({
  title: line('the title', 100),
  description: line('the description for search engines', 300, { min: 50 }),
  /** The italic line under the title. */
  standfirst: line('the summary', 300),
  /** Its kind, from the journal's list when it was chosen: one taken off the list since stays on the story. */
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
  /** The story offered as "Read next" (its address); left out, the newest other story. */
  readNext: z.preprocess((value) => value || undefined, addressPart('the Read next story').optional()),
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

/** The Journal page (/journal): its words, checked while the journal is shown, and the kinds of story. */
export const journalIndexSchema = z.preprocess(
  (index) => withHidden(index, (index as { shown?: unknown } | null)?.shown === false ? ['title', 'description', 'intro'] : []),
  z.object({
    title: whileShown(line('the title', 60)),
    description: whileShown(line('the description for search engines', 300, { min: 50 })),
    intro: whileShown(line('the introduction', 200)),
    /** Off, the journal and its stories leave the shop with every link to them. */
    shown: z.boolean().default(true),
    /** The kinds a story may be, in the order the editor offers them. */
    kinds: z
      .array(storyCategorySchema)
      .min(1, 'Add at least one category.')
      .max(8, 'Add up to 8 categories.')
      .superRefine(onlyOnce('This category is already in the list.'))
      .default([...JOURNAL_CATEGORIES]),
  }),
)
export type JournalIndexDocument = z.output<typeof journalIndexSchema>

/** The Fabrics page (/fabrics): its words, and whether the shop has a Fabrics section at all. */
export const fabricsIndexSchema = whileShown(
  z.object({
    /** False takes the section off the shop: its page, every fabric's, their links and the home page's fabric band. */
    shown: z.boolean(),
    title: line('the title', 60),
    description: line('the description for search engines', 300, { min: 50 }),
    intro: line('the introduction', 200),
    /** Under the fabrics; a line that links to a page not on the shop waits until it is. */
    closing: optionalProse('the closing line', 300),
  }),
)
export type FabricsIndexDocument = z.output<typeof fabricsIndexSchema>

/* ───────────────────────── The home page ───────────────────────── */

/** The most rows Services can hold. */
export const SERVICE_ROWS_MAX = 4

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

/** An address that may be left empty. */
const optionalHrefSchema = z.preprocess((value) => (typeof value === 'string' && !value.trim() ? undefined : value), hrefSchema.optional())

/** A row of the services section: the service's name, a line about it and the page the row opens. */
const serviceRowSchema = z.object({
  name: line('the heading', 40),
  text: prose('the text', 160),
  href: optionalHrefSchema,
})

/** A point of Why choose us: a short heading and a sentence or two. */
const makingFactSchema = z.object({
  title: line('the heading', 40),
  text: prose('the text', 200),
})

/**
 * Why choose us (DESIGN.md §7's inverse band): a title and up to three plain facts, each true of every
 * product, set in the house face; beside them the drawing on marker paper (`beside` left out), a
 * photograph, or nothing.
 */
const makingSchema = z
  .object({
    title: line('the title', 60),
    facts: z.array(makingFactSchema).min(1, 'Add at least one point.').max(3, 'Add up to three points.'),
    beside: z.enum(['drawing', 'photo', 'none'], { error: 'Choose what is shown beside the points.' }).optional(),
    photo: framedPhotoSchema.optional(),
  })
  .superRefine((making, ctx) => {
    if (making.beside === 'photo' && !making.photo) ctx.addIssue({ code: 'custom', path: ['photo', 'src'], message: 'Choose a photograph.' })
  })
export type HomeMakingBand = z.output<typeof makingSchema>

/**
 * Services: up to four rows (delivery and returns to start with), each a heading, a line and the page
 * it opens, and size assistance, with a link that opens the store's WhatsApp chat (its words left
 * empty: no link).
 */
const servicesSchema = z.preprocess(
  servicesAsRows,
  z
    .object({
      title: line('the title', 40),
      rows: z.array(serviceRowSchema).max(SERVICE_ROWS_MAX, 'Add up to four services.'),
      assistance: whileShown(
        z.object({
          shown: z.boolean(),
          text: prose('the text', 240, { min: 0 }),
          whatsappLink: line('the WhatsApp link text', 48, { min: 0 }),
        }),
      ),
    })
    .superRefine((services, ctx) => {
      if (!services.rows.length && !services.assistance.shown) ctx.addIssue({ code: 'custom', path: ['rows'], message: 'Add a service, or show size assistance. To hide the section, turn off Show.' })
    }),
)
export type HomeServicesBand = z.output<typeof servicesSchema>

/** The picture beside Shop by category: one product's photograph (`show` left out), any photograph with a caption and a link, or none. */
const categoryFeatureSchema = z
  .object({
    show: z.enum(['product', 'photo', 'none'], { error: 'Choose what is shown beside the categories.' }).optional(),
    slug: z.string().trim().max(80).default(''),
    position: cropSchema,
    photo: framedPhotoSchema.optional(),
    caption: optionalProse('the caption', 120),
    link: optionalLinkSchema,
  })
  .superRefine((feature, ctx) => {
    const show = feature.show ?? 'product'
    if (show === 'product' && !ADDRESS_PART.test(feature.slug)) ctx.addIssue({ code: 'custom', path: ['slug'], message: 'Choose a product from the list.' })
    if (show === 'photo' && !feature.photo) ctx.addIssue({ code: 'custom', path: ['photo', 'src'], message: 'Choose a photograph.' })
  })

/** The page's own headings and links, where the owner wrote their own (HOME_WORDS in ./home.ts); one left empty is dropped. */
const homeWordsSchema = z.object(
  Object.fromEntries(
    Object.keys(HOME_WORDS).map((key) => [
      key,
      whileShown(line('the text', 40, { min: 0 }).transform((value) => value || undefined)).optional(),
    ]),
  ) as unknown as Record<HomeWord, z.ZodOptional<z.ZodString>>,
)

/**
 * Why choose us and Services as they were first stored, in a document of their own (home.bands, no
 * longer edited: they are now `making` and `services` of the home page). Read only by
 * `readStoredDocument('home.men')`, for a home page stored before it held them.
 */
export const earlierBandsSchema = z.object({ making: makingSchema.optional(), services: servicesSchema.optional() })

/* The sections below the first screen, in the owner's order. */

/** One of the shop's own sections: its place and whether it shows. Its words are the page's (`making`, `journal`…). */
const builtInSectionSchema = z.object({
  type: z.enum(BUILT_IN_SECTIONS),
  shown: z.boolean(),
})

/** Photograph and text: a heading, a paragraph and up to two links, with a photograph or without (a notice, a festival). */
const wordsSectionSchema = z.object({
  type: z.literal('words'),
  shown: z.boolean(),
  heading: line('the heading', 60),
  text: optionalProse('the paragraph', 400),
  primary: optionalLinkSchema,
  /** The first link is drawn as a button. */
  button: z.boolean(),
  secondary: optionalLinkSchema,
  photo: framedPhotoSchema.optional(),
  /** Where the photograph is, from 768 px; on phones it is always above the words. */
  place: z.enum(['left', 'right', 'above'], { error: 'Choose where the photograph is shown.' }),
  /** On the page's own ground, or on the dark green. */
  ground: z.enum(['page', 'dark'], { error: 'Choose a background.' }),
})
export type HomeWordsSection = z.output<typeof wordsSectionSchema>

/** Row of products: a heading, a line and a link, over the items chosen or a category's newest. */
const itemsSectionSchema = z
  .object({
    type: z.literal('items'),
    shown: z.boolean(),
    heading: line('the heading', 60),
    text: optionalProse('the text', 200),
    link: optionalLinkSchema,
    from: z.enum(['picked', 'category'], { error: 'Choose which products to show.' }),
    /** With `from: 'picked'`: 3 to 6 products, in order. */
    products: shirts(6),
    /** With `from: 'category'`: its address, and how many of its newest products to show. */
    category: addressPart('the category').optional(),
    count: z.union([z.literal(3), z.literal(4), z.literal(6)], { error: 'Choose how many products to show.' }),
  })
  .superRefine((section, ctx) => {
    if (section.from === 'picked' && section.products.length < 3) ctx.addIssue({ code: 'custom', path: ['products'], message: 'Choose 3 to 6 products.' })
    if (section.from === 'category' && !section.category) ctx.addIssue({ code: 'custom', path: ['category'], message: 'Choose a category.' })
  })
export type HomeItemsSection = z.output<typeof itemsSectionSchema>

const homeSectionSchema = whileShown(z.discriminatedUnion('type', [builtInSectionSchema, wordsSectionSchema, itemsSectionSchema]))
export type HomeSection = z.output<typeof homeSectionSchema>

/**
 * The home page (home.men; home.women is a dormant copy the shop never shows). Fields added after the
 * starting content was first loaded may be missing from a stored value, which then reads as the page
 * was before them: the one-side words (the main words), the label
 * above the headline (the season), the featured fabric (the first with products), `newIn` and
 * `sections` (everything shown, in the shop's own order: `homeSections` in ./home.ts), `making` and
 * `services` (the words of the earlier home.bands document, else the starting words), `words` (the
 * page's own), `categoryList` (every category, with its count), `journalCount` (four). Only the picture
 * and the headline are needed on the first screen: its label, underlined word, paragraph, links and
 * caption may be empty, and are then not shown. The gifting
 * band's pieces (`gifts`) went with the band (STITCHFORD.md §8), and the page's title and description
 * for search engines are the store's (Settings, Store details): a value stored with them still parses
 * (the keys are dropped) and is saved again without them.
 */
const homePageSchema = z
  .object({
    /** The photograph beside the headline from 768 px. */
    hero: framedPhotoSchema,
    /** The phone's photograph: `hero.alt` describes both. */
    phoneHero: framedPhotoSchema.omit({ alt: true }),
    /** The italic line under the photograph. */
    heroTitle: line('the photograph caption', 100, { min: 0 }).default(''),
    /** The pieces worn in the photograph, in order (none: the caption stands alone). */
    look: shirts(4),
    /**
     * The label above the headline: one short fact, "Made in India" (DESIGN.md §7); empty, there is
     * none. Left out (a value stored before it was editable), it names the season, as it used to.
     */
    label: line('the label above the headline', 30, { min: 0 }).optional(),
    headline: z.object({
      text: line('the headline', 60),
      /** The one word with the tailor's chalk mark: a word of the headline, as written there; empty, none. */
      chalk: line('the underlined word', 30, { min: 0 }).default(''),
    }),
    intro: prose('the paragraph', 600, { min: 0 }).default(''),
    /** The paragraph while the shop sells this side only (spec/SIDES.md §5). */
    introOneSide: oneSideSchema('the paragraph', 600),
    /** The button beside the photograph. */
    primary: optionalLinkSchema,
    secondary: optionalLinkSchema,
    /** The second link while the shop sells this side only (spec/SIDES.md §5). */
    secondaryOneSide: linkOneSideSchema,
    /** The page's own headings and links, in the owner's words. */
    words: homeWordsSchema.optional(),
    /** New in, the rest of the first screen: whether it shows, the products chosen (none: the newest) and how many (three). */
    newIn: whileShown(
      z.object({
        shown: z.boolean(),
        picks: shirts(6).optional(),
        count: z.union([z.literal(3), z.literal(6)], { error: 'Choose how many products to show.' }).optional(),
      }),
    ).optional(),
    /** The sections below the first screen, in order: the shop's own and up to 8 added ones. */
    sections: z
      .array(homeSectionSchema)
      .superRefine((sections, ctx) => {
        sections.forEach((section, index) => {
          if (!isAddedSection(section) && sections.findIndex((other) => other.type === section.type) !== index) {
            ctx.addIssue({ code: 'custom', path: [index], message: 'This section is already on the page.' })
          }
        })
        if (sections.filter(isAddedSection).length > ADDED_SECTIONS_MAX) ctx.addIssue({ code: 'custom', message: `Add up to ${ADDED_SECTIONS_MAX} sections of your own.` })
      })
      .optional(),
    /** The picture beside Shop by category. */
    categoryFeature: whileShown(categoryFeatureSchema),
    /** Shop by category: whether each category's number of items shows, and the categories left out here (still in the shop). */
    categoryList: whileShown(z.object({ counts: z.boolean(), leftOut: z.array(addressPart('the category')).max(100) })).optional(),
    /**
     * The featured fabric (its address, a fabric of Catalogue, Fabrics): its swatch, words and facts are
     * the catalogue's. Left out, or with no product on sale in it, the section shows the first fabric
     * that has one.
     */
    fabric: whileShown(addressPart('the fabric')).optional(),
    /** Why choose us. */
    making: whileShown(makingSchema).optional(),
    /** Services. */
    services: whileShown(servicesSchema).optional(),
    /** How many journal stories show, the main one included. */
    journalCount: whileShown(z.number({ error: 'Choose how many stories to show.' }).int().min(1).max(JOURNAL_BAND_SIZE)).optional(),
    /** The journal stories shown (their addresses), in order; none: the newest. */
    journal: whileShown(
      z
        .array(addressPart('the story'))
        .max(4, 'Choose up to 4 stories.')
        .superRefine(onlyOnce('This story is already in the list.')),
    ),
  })
  .superRefine((home, ctx) => {
    const problem = chalkProblem(home.headline.text, home.headline.chalk)
    if (problem) ctx.addIssue({ code: 'custom', path: ['headline', 'chalk'], message: problem })
  })
/** The home page's schema, with what it hides left unfinished (every part of `hiddenHomeParts` is a `whileShown` above). */
export const homeDocumentSchema = z.preprocess((home) => withHidden(home, hiddenHomeParts(home)), homePageSchema)
export type HomeDocument = z.output<typeof homeDocumentSchema>

/* ───────────────────────── Collections ───────────────────────── */

/** A collection's key: "men/oxford-shirts", "men/new-in", "men/sale". */
export const collectionKeySchema = z
  .string()
  .trim()
  .regex(/^(women|men)\/[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Choose a collection.')

export const lookRowSchema = whileShown(
  z.object({
    side: z.enum(['women', 'men']),
    /** The collection that shows it (a category's address, new-in or sale). */
    slug: addressPart('the collection'),
    eyebrow: line('the label above the title', 40),
    title: line('the title', 60),
    caption: line('the caption', 160),
    productSlugs: shirts(4).refine((list) => list.length > 0, 'Choose at least one product.'),
    /** Its crop: the row's frame is 3:2. */
    image: framedPhotoSchema,
    /** False keeps the row's words and leaves it out of the shop. */
    shown: z.boolean().optional(),
    /** The row of products it follows; left out, the first. */
    after: z.union([z.literal(1), z.literal(2), z.literal(3)], { error: 'Choose where the section is shown.' }).optional(),
  }),
)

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
  /** By collection: its title and description for search engines; one left blank is worked out. */
  search: z
    .record(
      collectionKeySchema,
      z.object({
        title: line('the title for search engines', SEARCH_TITLE_MAX, { min: 0 })
          .optional()
          .transform((value) => value || undefined),
        description: optionalProse('the description for search engines', 200),
      }),
    )
    .optional(),
  /** By collection: the photograph beside its panel in the menu, and shown with a shared link. */
  pictures: z.record(collectionKeySchema, framedPhotoSchema).optional(),
  /** By collection: the order it opens in, in place of its own. */
  sorts: z.record(collectionKeySchema, z.enum(OPENING_SORTS)).optional(),
  /** The filters no collection offers. */
  filtersLeftOut: z.array(z.enum(FILTER_KEYS as [FilterKey, ...FilterKey[]])).max(FILTER_KEYS.length).optional(),
  /** False: sold-out items keep their place. Left out, as in a value stored before this, they are shown last (`soldOutLast` in src/content/collections.ts). */
  soldOutLast: z.boolean().optional(),
  /** What an empty collection says; missing from a value stored before it was editable (the starting words stand in). */
  empty: emptyWordsSchema.optional(),
})
export type CollectionsDocument = z.output<typeof collectionsDocumentSchema>

export { hrefSchema, linkSchema, SEARCH_TITLE_MAX }
export type { Figure }
