import 'server-only'

import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { collectionKey, withEmptyWords } from '@/content/collections'
import type { CollectionsDocument, HomeDocument } from '@/lib/site/content'
import { factValues, withFacts } from '@/lib/site/facts'
import { homeKey } from '@/lib/site/home'
import { homeWithDefaults } from '@/lib/site/home-defaults'
import { isProductShown, isStoryShown } from '@/lib/site/shown'
import type { CollectionKind } from '@/lib/listing'
import { scopeOf, type ShopState, type Side } from '@/lib/sides'
import { db } from '../../db/client'
import { categories, collectionProducts, collections, fabrics, products } from '../../db/schema'
import { fabricsSectionShown } from '../../fabric-places'
import { readPickedCollections, readStandingCollections } from '../../listing-paths'
import { storyRows } from '../../site/rows'
import { readStoredSettings } from '../../site/stored'
import { documentHistory, readDocument, type EditableDocument } from './documents'
import { editorContext, type EditorContext } from './editor'
import { changedPaths, type Revision } from './engine'
import { pickedProducts, type PickedProduct } from './products'

/*
 * What the office's Site, Home page and Site, Collections screens read before they render
 * (request-time, inside Suspense): the document (its draft when there is one) with its versions,
 * the facts and the site's addresses, the products and stories its picks name (with whether each is
 * shown on the shop now, src/lib/site/shown.ts), the stories the journal section can offer, and every
 * collection of each side (its categories, New in, Sale and All products). Client components get plain data.
 */

/** A fabric the page can feature, with how many products are on sale in it (none: the section shows another). */
export interface FabricChoice {
  slug: string
  name: string
  inSentence: string | null
  shirts: number
  /** Hidden from the shop, by itself or with the Fabrics section: the page shows another. */
  hidden: boolean
}

/** A category or hand-picked collection the page can list, and a row of items be filled from. */
export interface CategoryChoice {
  slug: string
  name: string
  /** Hidden in Catalogue, Categories: the row waits until it is shown. */
  hidden: boolean
  /** How many of its products are published: a category with none is not listed. */
  products: number
}

/** A story the journal section can show: on the journal now. */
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
  /** The products the look, New in, the category photograph and the rows of items name, by address. */
  products: Record<string, PickedProduct>
  /** The stories on the journal now, newest first. */
  stories: StoryChoice[]
  /** What the shop sells now. */
  state: ShopState
  /** Every fabric, in the catalogue's order, for the featured fabric. */
  fabrics: FabricChoice[]
  /** Every category and hand-picked collection, in the shop's order, for Shop by category and a row of items. */
  categories: CategoryChoice[]
}

/** The collection words, with the starting empty-collection words where a value stored before they were editable has none. */
export function collectionsWithDefaults(value: CollectionsDocument): CollectionsDocument {
  return withEmptyWords(value)
}

async function productsFor(slugs: readonly string[]): Promise<Record<string, PickedProduct>> {
  return Object.fromEntries((await pickedProducts(slugs)).map((p) => [p.slug, p]))
}

/** The products shown on the shop now, by address (uncached: the office reads fresh). */
async function shownProductSlugsNow(state: ReturnType<typeof scopeOf>): Promise<string[]> {
  const rows = await db
    .select({ slug: products.slug, status: products.status, side: products.side, categoryHidden: categories.hidden })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
  return rows.filter((row) => isProductShown(row, state)).map((row) => row.slug)
}

/** The journal's stories shown on the shop now, newest first, as the section offers them. */
export async function journalBandChoices(): Promise<StoryChoice[]> {
  const [rows, settings] = await Promise.all([
    storyRows(),
    readStoredSettings(),
  ])
  const facts = factValues(settings)
  const scope = scopeOf(settings.sides)
  return rows.flatMap((row) => {
    const story = (row.published ?? {}) as { title?: string; side?: StoryChoice['side']; category?: string }
    const side = story.side ?? 'both'
    if (!isStoryShown({ published: row.status === 'published', side }, scope)) return []
    return [{ slug: row.slug, title: story.title ? withFacts(story.title, facts) : row.slug, side, category: story.category ?? '', date: row.storyDate }]
  })
}

/** A side's home page for its editor. */
export async function loadHomeEditor(side: Side): Promise<HomeEditorData> {
  const key = homeKey(side)
  const document = await readDocument(key)
  const value = document.value as HomeDocument
  const rows = (value.sections ?? []).flatMap((section) => (section.type === 'items' ? section.products : []))
  const slugs = [...(value.look ?? []), ...(value.newIn?.picks ?? []), value.categoryFeature?.slug, ...rows].filter((s): s is string => Boolean(s))
  const [history, context, picked, stories, settings, fabricChoices, categoryChoices] = await Promise.all([
    documentHistory(key),
    editorContext(),
    productsFor(slugs),
    journalBandChoices(),
    readStoredSettings(),
    fabricStoryChoices(),
    collectionChoices(),
  ])
  const scope = scopeOf(settings.sides)
  return {
    side,
    document: { ...document, value: homeWithDefaults(document.value as HomeDocument) },
    history,
    context,
    products: picked,
    stories,
    state: scope.state,
    fabrics: fabricChoices,
    categories: categoryChoices,
  }
}

/** The categories, then the hand-picked collections, each with how many of its products are published. */
async function collectionChoices(): Promise<CategoryChoice[]> {
  const [own, picked] = await Promise.all([
    db
      .select({
        slug: categories.slug,
        name: categories.name,
        hidden: categories.hidden,
        products: sql<number>`(select count(*)::int from ${products} p where p.category_id = ${categories}.${sql.identifier('id')} and p.status = 'active')`,
      })
      .from(categories)
      .where(eq(categories.side, 'men'))
      .orderBy(asc(categories.sort), asc(categories.id)),
    db
      .select({
        slug: collections.slug,
        name: collections.name,
        hidden: collections.hidden,
        products: sql<number>`(select count(*)::int from ${collectionProducts} cp join ${products} p on p.id = cp.product_id join ${categories} c on c.id = p.category_id where cp.collection_id = ${collections}.${sql.identifier('id')} and p.status = 'active' and not c.hidden)`,
      })
      .from(collections)
      .where(and(eq(collections.side, 'men'), eq(collections.picked, true)))
      .orderBy(asc(collections.sort), asc(collections.id)),
  ])
  return [...own, ...picked]
}

/** Every fabric with the number of products on sale in it, in the catalogue's order (uncached: the office reads fresh). */
async function fabricStoryChoices(): Promise<FabricChoice[]> {
  const section = await fabricsSectionShown()
  const rows = await db
    .select({
      slug: fabrics.slug,
      name: fabrics.name,
      inSentence: fabrics.inSentence,
      hidden: fabrics.hidden,
      shirts: sql<number>`(select count(*)::int from ${products} p join ${categories} c on c.id = p.category_id where p.fabric_id = ${fabrics}.${sql.identifier('id')} and p.status = 'active' and not c.hidden)`,
    })
    .from(fabrics)
    .orderBy(asc(fabrics.sort), asc(fabrics.id))
  return rows.map((row) => ({ ...row, hidden: row.hidden || !section }))
}

/** The collection words with the starting empty-collection words filled in where missing, draft and published alike. */
async function readCollections(): Promise<EditableDocument<'collections'>> {
  const document = await readDocument('collections')
  return { ...document, value: collectionsWithDefaults(document.value), published: collectionsWithDefaults(document.published) }
}

/* ───────────────────────── Collections ───────────────────────── */

/** A collection as the office lists it, hidden ones marked: the categories, the hand-picked collections, New in, Sale and All products. */
export interface OfficeCollection {
  side: Side
  kind: CollectionKind
  /** The address part: a category's or hand-picked collection's own, new-in, sale or all. */
  slug: string
  /** The words' key: "men/oxford-shirts". */
  key: string
  name: string
  /** The name inside a sentence as the owner wrote it; null works it out. */
  inSentence: string | null
  path: string
  /** The category's own description from the catalogue: shown when the collection has no introduction. */
  description: string | null
  /** Hidden from the shop in Catalogue, Categories. */
  hidden: boolean
}

/**
 * Every collection of the shop, in the order the menu shows them: its categories, the hand-picked
 * collections, then New in, Sale and All products. The shop sells men only, so these are the collections under /men/; words stored for a
 * women's collection stay in the document, never shown and not offered.
 */
export async function officeCollections(): Promise<OfficeCollection[]> {
  const [rows, picked, standing] = await Promise.all([
    db
      .select({ side: categories.side, slug: categories.slug, name: categories.name, inSentence: categories.inSentence, description: categories.description, hidden: categories.hidden })
      .from(categories)
      .where(inArray(categories.side, ['men']))
      .orderBy(asc(categories.sort), asc(categories.id)),
    readPickedCollections(),
    readStandingCollections(),
  ])
  const own = (side: Side, kind: CollectionKind, { slug, name, inSentence, hidden }: { slug: string; name: string; inSentence?: string | null; hidden: boolean }, description: string | null = null): OfficeCollection => ({
    side,
    kind,
    slug,
    key: collectionKey(side, slug),
    name,
    inSentence: inSentence ?? null,
    path: `/${side}/${slug}`,
    description,
    hidden,
  })
  return (['men'] as const).flatMap((side): OfficeCollection[] => [
    ...rows.filter((row) => row.side === side).map((row) => own(side, 'category', row, row.description)),
    ...picked.map((row) => own(side, 'picked', row)),
    ...standing.map((row) => own(side, row.slug, row)),
  ])
}

/** Which parts of the collection words differ between two values: each collection's key, and "shared" for the filters and the empty words. */
export function collectionsChanged(a: CollectionsDocument, b: CollectionsDocument): Set<string> {
  const changed = new Set<string>()
  const keys = new Set([a, b].flatMap((doc) => [...[doc.introductions, doc.search, doc.pictures, doc.sorts].flatMap((part) => Object.keys(part ?? {})), ...doc.lookRows.map((r) => `${r.side}/${r.slug}`)]))
  // Compared by value, never as JSON text: the database keeps an object's keys in its own order.
  const same = (x: unknown, y: unknown) => changedPaths(x ?? null, y ?? null).length === 0
  const rowOf = (doc: CollectionsDocument, key: string) => doc.lookRows.find((r) => `${r.side}/${r.slug}` === key) ?? null
  const partsOf = (doc: CollectionsDocument, key: string) => [doc.introductions[key], doc.search?.[key], doc.pictures?.[key], doc.sorts?.[key], rowOf(doc, key)]
  for (const key of keys) {
    const other = partsOf(b, key)
    if (partsOf(a, key).some((part, index) => !same(part, other[index]))) changed.add(key)
  }
  if (!same(a.empty, b.empty) || !same(a.filtersLeftOut ?? [], b.filtersLeftOut ?? [])) changed.add('shared')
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

/** Names the collections whose changes wait in the draft, as staff read them. */
function waitingLabels(keys: readonly string[], collections: readonly OfficeCollection[]): { key: string; label: string }[] {
  return keys.map((key) => {
    if (key === 'shared') return { key, label: 'Filters and empty collections' }
    const found = collections.find((c) => c.key === key)
    return { key, label: found ? found.name : key }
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

/** The empty-collection words, for their editor. */
export async function loadCollectionsSharedEditor() {
  const [document, history, context, collections] = await Promise.all([readCollections(), documentHistory('collections'), editorContext(), officeCollections()])
  const waiting = document.info.hasDraft ? [...collectionsChanged(document.published, document.value)].filter((key) => key !== 'shared') : []
  return { document, history, context, collections, waiting: waitingLabels(waiting, collections) }
}
