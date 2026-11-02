import 'server-only'

import { asc, desc, eq, inArray } from 'drizzle-orm'
import { firstSentence } from '@/content/campaign'
import { collectionKey, withEmptyWords } from '@/content/collections'
import type { CollectionsDocument, HomeBandsDocument, HomeDocument } from '@/lib/site/content'
import { factValues, withFacts } from '@/lib/site/facts'
import { defaultHomeTitle, homeKey } from '@/lib/site/home'
import { isProductShown, isStoryShown } from '@/lib/site/shown'
import { SPECIAL_COLLECTIONS, type CollectionKind } from '@/lib/listing'
import { scopeOf, type ShopState, type Side } from '@/lib/sides'
import { db } from '../../db/client'
import { categories, journalStories, products } from '../../db/schema'
import { readStoredSettings } from '../../site/stored'
import { documentHistory, readDocument, type EditableDocument } from './documents'
import { editorContext, type EditorContext } from './editor'
import { changedPaths, type Revision } from './engine'
import { pickedProducts, type PickedProduct } from './products'

/*
 * What the office's Site, Home pages and Site, Collections screens read before they render
 * (request-time, inside Suspense): the document (its draft when there is one) with its versions,
 * the facts and the site's addresses, the products and stories its picks name (with whether each is
 * shown on the shop now, src/lib/site/shown.ts), the stories the journal band can offer, and every
 * collection of each side (its categories, New in and Sale). Client components get plain data.
 */

/** A story the journal band can show: on the journal now. */
export interface StoryChoice {
  slug: string
  /** As staff read it, facts filled in. */
  title: string
  side: 'women' | 'men' | 'both'
  category: string
  date: string
}

export interface HomeEditorData {
  side: Side
  document: EditableDocument<'home.women' | 'home.men'>
  history: Revision[]
  context: EditorContext
  /** The products the look, the gifts and the category photograph name, by address. */
  products: Record<string, PickedProduct>
  /** The addresses of the products shown on the shop now (a pick not among them takes its stand-in). */
  shownProducts: string[]
  /** The stories on the journal now, newest first. */
  stories: StoryChoice[]
  /** What the shop sells now. */
  state: ShopState
  /** The bands both pages share: whether a draft of them is waiting. */
  bandsHasDraft: boolean
}

/*
 * A value stored before a field was editable has none: the editors start from what the shop shows
 * in its place (the side's title, the gifting band on and opening with the announcement's first
 * sentence, the starting empty-collection words), so saving keeps the page as it is.
 */

export function homeWithDefaults(side: Side, value: HomeDocument): HomeDocument {
  return { ...value, title: value.title ?? defaultHomeTitle(side) }
}

export function bandsWithDefaults(value: HomeBandsDocument, announcementText: string): HomeBandsDocument {
  return { ...value, gifting: { ...value.gifting, on: value.gifting.on ?? true, line: value.gifting.line ?? firstSentence(announcementText) } }
}

export function collectionsWithDefaults(value: CollectionsDocument): CollectionsDocument {
  return withEmptyWords(value)
}

async function productsFor(slugs: readonly string[]): Promise<Record<string, PickedProduct>> {
  return Object.fromEntries((await pickedProducts(slugs)).map((p) => [p.slug, p]))
}

/** The products shown on the shop now, by address (uncached: the office reads fresh). */
async function shownProductSlugsNow(state: ReturnType<typeof scopeOf>): Promise<string[]> {
  const rows = await db.select({ slug: products.slug, status: products.status, side: products.side }).from(products)
  return rows.filter((row) => isProductShown(row, state)).map((row) => row.slug)
}

/** The journal's stories shown on the shop now, newest first, as the band offers them. */
export async function journalBandChoices(): Promise<StoryChoice[]> {
  const [rows, settings] = await Promise.all([
    db
      .select({ slug: journalStories.slug, status: journalStories.status, date: journalStories.storyDate, published: journalStories.published })
      .from(journalStories)
      .where(eq(journalStories.status, 'published'))
      .orderBy(desc(journalStories.storyDate), asc(journalStories.id)),
    readStoredSettings(),
  ])
  const facts = factValues(settings)
  const scope = scopeOf(settings.sides)
  return rows.flatMap((row) => {
    const story = (row.published ?? {}) as { title?: string; side?: StoryChoice['side']; category?: string }
    const side = story.side ?? 'both'
    if (!isStoryShown({ published: row.status === 'published', side }, scope)) return []
    return [{ slug: row.slug, title: story.title ? withFacts(story.title, facts) : row.slug, side, category: story.category ?? '', date: row.date }]
  })
}

/** A side's home page for its editor. */
export async function loadHomeEditor(side: Side): Promise<HomeEditorData> {
  const key = homeKey(side)
  const document = await readDocument(key)
  const value = document.value as HomeDocument
  const slugs = [...(value.look ?? []), ...(value.gifts ?? []), value.categoryFeature?.slug].filter((s): s is string => Boolean(s))
  const [history, context, picked, stories, settings, bands] = await Promise.all([
    documentHistory(key),
    editorContext(),
    productsFor(slugs),
    journalBandChoices(),
    readStoredSettings(),
    readDocument('home.bands'),
  ])
  const scope = scopeOf(settings.sides)
  return {
    side,
    document: { ...document, value: homeWithDefaults(side, document.value as HomeDocument) },
    history,
    context,
    products: picked,
    shownProducts: await shownProductSlugsNow(scope),
    stories,
    state: scope.state,
    bandsHasDraft: bands.info.hasDraft,
  }
}

/** The bands both home pages share, for their editor. */
export async function loadBandsEditor() {
  const [document, history, context, settings] = await Promise.all([readDocument('home.bands'), documentHistory('home.bands'), editorContext(), readStoredSettings()])
  return { document: { ...document, value: bandsWithDefaults(document.value, settings.announcement.text) }, history, context }
}

/** The collection words with the starting empty-collection words filled in where missing, draft and published alike. */
async function readCollections(): Promise<EditableDocument<'collections'>> {
  const document = await readDocument('collections')
  return { ...document, value: collectionsWithDefaults(document.value), published: collectionsWithDefaults(document.published) }
}

/* ───────────────────────── Collections ───────────────────────── */

/** A collection as the office lists it: each side's categories (hidden ones too, marked), New in and Sale. */
export interface OfficeCollection {
  side: Side
  kind: CollectionKind
  /** The address part: a category's, new-in or sale. */
  slug: string
  /** The words' key: "women/coats-jackets". */
  key: string
  name: string
  path: string
  /** The category's own description from the catalogue: shown when the collection has no introduction. */
  description: string | null
  /** Hidden from the shop in Catalogue, Categories. */
  hidden: boolean
}

const SPECIAL_NAMES: Record<(typeof SPECIAL_COLLECTIONS)[number], string> = { 'new-in': 'New in', sale: 'Sale' }

/** Every collection of each side, in the order the menus show them: its categories, then New in and Sale. */
export async function officeCollections(): Promise<OfficeCollection[]> {
  const rows = await db
    .select({ side: categories.side, slug: categories.slug, name: categories.name, description: categories.description, hidden: categories.hidden })
    .from(categories)
    .where(inArray(categories.side, ['women', 'men']))
    .orderBy(asc(categories.sort), asc(categories.id))
  return (['women', 'men'] as const).flatMap((side): OfficeCollection[] => [
    ...rows
      .filter((row) => row.side === side)
      .map((row) => ({ side, kind: 'category' as const, slug: row.slug, key: collectionKey(side, 'category', row.slug), name: row.name, path: `/${side}/${row.slug}`, description: row.description, hidden: row.hidden })),
    ...SPECIAL_COLLECTIONS.map((slug) => ({ side, kind: slug, slug, key: collectionKey(side, slug, slug), name: SPECIAL_NAMES[slug], path: `/${side}/${slug}`, description: null, hidden: false })),
  ])
}

/** One collection, or null when there is none at that address. */
export async function officeCollection(side: string, slug: string): Promise<OfficeCollection | null> {
  if (side !== 'women' && side !== 'men') return null
  return (await officeCollections()).find((c) => c.side === side && c.slug === slug) ?? null
}

/** Which parts of the collection words differ between two values: each collection's key, and "shared" for the tile and the empty words. */
export function collectionsChanged(a: CollectionsDocument, b: CollectionsDocument): Set<string> {
  const changed = new Set<string>()
  const keys = new Set([...Object.keys(a.introductions), ...Object.keys(b.introductions), ...a.lookRows.map((r) => `${r.side}/${r.slug}`), ...b.lookRows.map((r) => `${r.side}/${r.slug}`), ...a.fittingsTileHiddenIn, ...b.fittingsTileHiddenIn])
  // Compared by value, never as JSON text: the database keeps an object's keys in its own order.
  const same = (x: unknown, y: unknown) => changedPaths(x ?? null, y ?? null).length === 0
  const rowOf = (doc: CollectionsDocument, key: string) => doc.lookRows.find((r) => `${r.side}/${r.slug}` === key) ?? null
  for (const key of keys) {
    if ((a.introductions[key] ?? null) !== (b.introductions[key] ?? null) || !same(rowOf(a, key), rowOf(b, key)) || a.fittingsTileHiddenIn.includes(key) !== b.fittingsTileHiddenIn.includes(key)) changed.add(key)
  }
  if (!same(a.fittingsTile, b.fittingsTile) || !same(a.empty, b.empty)) changed.add('shared')
  return changed
}

export interface CollectionsOverview {
  document: EditableDocument<'collections'>
  collections: OfficeCollection[]
  /** The collections (and "shared") whose words wait in the draft. */
  waiting: string[]
}

/** Every collection with its words, for the list. */
export async function loadCollectionsOverview(): Promise<CollectionsOverview> {
  const [document, collections] = await Promise.all([readCollections(), officeCollections()])
  const waiting = document.info.hasDraft ? [...collectionsChanged(document.published, document.value)] : []
  return { document, collections, waiting }
}

export interface CollectionEditorData {
  collection: OfficeCollection
  document: EditableDocument<'collections'>
  history: Revision[]
  context: EditorContext
  products: Record<string, PickedProduct>
  shownProducts: string[]
  /** The other collections whose words wait in the same draft (publishing puts them on the shop too). */
  waiting: { key: string; label: string }[]
}

const sideLabel = (side: Side) => (side === 'men' ? 'Men' : 'Women')

/** Names the collections whose changes wait in the draft, as staff read them. */
function waitingLabels(keys: readonly string[], collections: readonly OfficeCollection[]): { key: string; label: string }[] {
  return keys.map((key) => {
    if (key === 'shared') return { key, label: 'The fittings tile and empty collections' }
    const found = collections.find((c) => c.key === key)
    return { key, label: found ? `${found.name} (${sideLabel(found.side)})` : key }
  })
}

/** One collection's words for its editor (the document whole, so it saves as one), or null. */
export async function loadCollectionEditor(side: string, slug: string): Promise<CollectionEditorData | null> {
  const collections = await officeCollections()
  const collection = collections.find((c) => c.side === side && c.slug === slug)
  if (!collection) return null
  const document = await readCollections()
  const row = document.value.lookRows.find((r) => r.side === collection.side && r.slug === collection.slug)
  const [history, context, picked, settings] = await Promise.all([documentHistory('collections'), editorContext(), productsFor(row?.productSlugs ?? []), readStoredSettings()])
  const waiting = document.info.hasDraft ? [...collectionsChanged(document.published, document.value)].filter((key) => key !== collection.key) : []
  return {
    collection,
    document,
    history,
    context,
    products: picked,
    shownProducts: await shownProductSlugsNow(scopeOf(settings.sides)),
    waiting: waitingLabels(waiting, collections),
  }
}

/** The fittings tile and the empty-collection words, for their editor. */
export async function loadCollectionsSharedEditor() {
  const [document, history, context, collections] = await Promise.all([readCollections(), documentHistory('collections'), editorContext(), officeCollections()])
  const waiting = document.info.hasDraft ? [...collectionsChanged(document.published, document.value)].filter((key) => key !== 'shared') : []
  return { document, history, context, collections, waiting: waitingLabels(waiting, collections) }
}
