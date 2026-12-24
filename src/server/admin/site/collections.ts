import 'server-only'

import { and, asc, eq, isNotNull, or, sql } from 'drizzle-orm'
import { refused } from '@/lib/admin-result'
import { EMPTY_QUERY, isSpecialCollection, runListing, sortItems, STANDING_COLLECTIONS, type CollectionKind } from '@/lib/listing'
import { MEN_ONLY, withHidden } from '@/lib/sides'
import { collectionNameSchema } from '@/lib/site/catalogue'
import { GONE_MESSAGE } from '@/lib/site/versions'
import { firstOffered } from '../../catalog'
import { db, type Tx } from '../../db/client'
import { categories, collectionProducts, collections, productPrices, products } from '../../db/schema'
import { readListingItems } from '../../listing'
import { readPickedCollections, readStandingCollections, type StandingCollection } from '../../listing-paths'
import { settleSales } from '../../sale-dates'
import { recordAction } from '../audit'
import { expireCollections, permitted } from './categories'
import { linksFound } from './menu-links'
import { renameLinks } from './renamed-links'
import { conflictFor, type Actor, type SiteResult } from './engine'

/*
 * The collections besides the categories as the owner sets them (a name, Show or Hide): New in, Sale,
 * All products and the hand-picked ones (added, filled and removed in ./picked-collections.ts); and
 * the order of the products in every other collection (content.edit).
 *
 * - **One order a product.** `products.sort` is the shop's order: each category and All products
 *   follow it, so do the menu's picture and related items. Moving a product in a category changes
 *   only who holds the places its products have, so the others keep theirs. A new product starts
 *   first (src/server/admin/products.ts).
 * - New in is newest first and Sale largest reduction first until the owner moves a product: the
 *   collection then has an order of its own (`collection_products`), which products that join it
 *   later start first, until the owner returns to the automatic one. The products not shown at that
 *   moment (unpublished, or in a hidden category) keep their places in it.
 * - New in, Sale and All products have a row once they are changed; before that they are as
 *   `STANDING_COLLECTIONS` says.
 */

const path = (slug: string) => `/men/${slug}`

export interface OfficeStandingCollection extends StandingCollection {
  path: string
  version: number
  /** How many products it holds now. */
  products: number
}

/** New in, Sale and All products, for the office's lists. */
export async function listStandingCollections(): Promise<OfficeStandingCollection[]> {
  await settleSales()
  const [standing, rows] = await Promise.all([readStandingCollections(), db.select({ slug: collections.slug, version: collections.version }).from(collections).where(eq(collections.side, 'men'))])
  return Promise.all(
    standing.map(async (collection) => ({
      ...collection,
      path: path(collection.slug),
      version: rows.find((row) => row.slug === collection.slug)?.version ?? 0,
      products: (await readListingItems('men', collection.slug, collection.slug, MEN_ONLY)).length,
    })),
  )
}

/** A collection's row, locked: New in's, Sale's and All products' made from what they start as when there is none yet (version 0: a form opened before). Null once a hand-picked one is removed. */
export async function lockCollection(tx: Tx, slug: string) {
  if (isSpecialCollection(slug)) await tx.insert(collections).values({ side: 'men', slug, ...STANDING_COLLECTIONS[slug], version: 0 }).onConflictDoNothing()
  const [row] = await tx.select().from(collections).where(and(eq(collections.side, 'men'), eq(collections.slug, slug))).for('update')
  return row ?? null
}

/** Renames a collection: its heading, its address bar title and the menu links that read the old name follow. */
export async function renameCollection(actor: Actor, slug: string, input: unknown, version: number): Promise<SiteResult> {
  const denied = permitted(actor)
  if (denied) return denied
  const parsed = collectionNameSchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: 'Please check the highlighted field. Your changes have not been saved.', fieldErrors: { name: parsed.error.issues[0]!.message } }
  const { name, inSentence } = parsed.data
  if (/[{}]/.test(name)) return { ok: false, message: 'Please check the highlighted field. Your changes have not been saved.', fieldErrors: { name: 'Curly brackets cannot be used in this field.' } }
  const result = await db.transaction(async (tx): Promise<SiteResult<{ before?: string }>> => {
    const row = await lockCollection(tx, slug)
    if (!row) return refused(GONE_MESSAGE)
    const clash = await conflictFor(tx, row, version, actor)
    if (clash) return clash
    const changed: Record<string, { from: unknown; to: unknown }> = {}
    if (row.name !== name) changed.name = { from: row.name, to: name }
    if (row.inSentence !== inSentence) changed.inSentence = { from: row.inSentence, to: inSentence }
    if (!Object.keys(changed).length) return { ok: true, version: row.version, message: 'No changes to save.' }
    const next = row.version + 1
    await tx.update(collections).set({ name, inSentence, version: next, updatedAt: new Date(), updatedBy: actor.id }).where(eq(collections.id, row.id))
    await recordAction(tx, actor, 'collection.updated', 'collection', path(slug), { id: row.id, changed })
    return { ok: true, version: next, message: `${name} saved.`, before: row.name }
  })
  if (!result.ok || !result.before) return result
  expireCollections()
  const { before, ...done } = result
  if (before === name) return done
  return { ...done, message: `${done.message}${await renameLinks(actor, path(slug), before, name)}` }
}

/** Shows a collection on the shop, or takes its page and every link to it off. Pressing it twice does no harm. */
export async function setCollectionHidden(actor: Actor, slug: string, hidden: boolean): Promise<SiteResult> {
  const denied = permitted(actor)
  if (denied) return denied
  const { links, note } = await linksFound(path(slug))
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockCollection(tx, slug)
    if (!row) return refused(GONE_MESSAGE)
    if (row.hidden === hidden) return { ok: true, version: row.version, message: hidden ? `${row.name} is already hidden.` : `${row.name} is already visible.` }
    const [taken] = hidden ? [] : await tx.select({ name: categories.name }).from(categories).where(and(eq(categories.side, 'men'), eq(categories.slug, slug)))
    if (taken) return refused(`${row.name} cannot be shown: the category ${taken.name} already uses ${path(slug)}.`)
    await tx.update(collections).set({ hidden, updatedAt: new Date(), updatedBy: actor.id }).where(eq(collections.id, row.id))
    await recordAction(tx, actor, hidden ? 'collection.hidden' : 'collection.shown', 'collection', path(slug), { id: row.id, name: row.name })
    return {
      ok: true,
      version: row.version,
      message: hidden ? `${row.name} hidden from the shop. Its page and its links are no longer visible to customers.` : `${row.name} shown in the shop at ${path(slug)}${links ? `, with ${links}` : ''}.${note}`,
    }
  })
  if (result.ok) expireCollections()
  return result
}

/* ───────────────────────── The order of the products ───────────────────────── */

export interface CollectionOrder {
  kind: CollectionKind
  /** The products' addresses, in the order the collection opens in. */
  slugs: string[]
  /** New in and Sale: the owner put them in order. */
  ownOrder: boolean
}

/** The published products of a collection, in the order customers see first: a hidden category's too, ready for when it is shown. A hand-picked collection's are all listed, published or not. */
export async function collectionOrder(slug: string): Promise<CollectionOrder> {
  await settleSales()
  const standing = (await readStandingCollections()).find((collection) => collection.slug === slug)
  const kind: CollectionKind = standing?.slug ?? ((await readPickedCollections()).some((collection) => collection.slug === slug) ? 'picked' : 'category')
  if (kind === 'picked') return { kind, slugs: await pickedSlugs(slug), ownOrder: false }
  const ownOrder = standing?.ownOrder ?? false
  const items = await readListingItems('men', kind, slug, kind === 'category' ? withHidden(MEN_ONLY) : MEN_ONLY)
  const { matches } = runListing(items, { ...EMPTY_QUERY }, { kind, ownOrder })
  return { kind, slugs: matches.map((item) => item.slug), ownOrder }
}

/** The products chosen for a hand-picked collection, in order, whatever their status. */
export async function pickedSlugs(slug: string, on: Tx | typeof db = db): Promise<string[]> {
  const rows = await on
    .select({ slug: products.slug })
    .from(collectionProducts)
    .innerJoin(collections, eq(collections.id, collectionProducts.collectionId))
    .innerJoin(products, eq(products.id, collectionProducts.productId))
    .where(and(eq(collections.side, 'men'), eq(collections.picked, true), eq(collections.slug, slug)))
    .orderBy(asc(collectionProducts.sort), asc(products.id))
  return rows.map((row) => row.slug)
}

export type Direction = 'first' | 'up' | 'down'

/** Moves a product first, up or down among a collection's products, or to a position in it, counted from 1. */
export async function moveProductInCollection(actor: Actor, slug: string, productSlug: string, place: Direction | number): Promise<SiteResult> {
  const denied = permitted(actor)
  if (denied) return denied
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    // One move at a time: each reads the order the last one left.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('catalogue.product-order'))`)
    const [product] = await tx.select({ id: products.id, name: products.name }).from(products).where(eq(products.slug, productSlug))
    const { kind, slugs } = await collectionOrder(slug)
    // Its products are saved as a list (./picked-collections.ts).
    if (kind === 'picked') return refused(GONE_MESSAGE)
    const at = slugs.indexOf(productSlug)
    if (!product || at < 0) return refused('This product is no longer in this collection. Please reload the page.')
    const to = typeof place === 'number' ? Math.min(place, slugs.length) - 1 : place === 'first' ? 0 : place === 'up' ? at - 1 : at + 1
    if (to < 0 || to >= slugs.length || to === at) return { ok: true, version: 1, message: `${product.name} is already ${typeof place === 'number' ? `in position ${at + 1} of ${slugs.length}` : place === 'down' ? 'last' : 'first'}.` }
    const order = [...slugs]
    order.splice(at, 1)
    order.splice(to, 0, productSlug)
    const rows = await tx.select({ id: products.id, slug: products.slug, sort: products.sort }).from(products)
    const idOf = new Map(rows.map((row) => [row.slug, row.id]))
    const ids = order.map((s) => idOf.get(s)!)
    const detail = { slug, product: productSlug, name: product.name, from: at + 1, to: to + 1 }
    if (kind === 'new-in' || kind === 'sale') {
      const row = (await lockCollection(tx, kind))!
      // The products customers see share out the places they had; the others keep theirs.
      const held = await productsHeld(tx, kind, row)
      const waiting = [...ids]
      const arranged = held.map((id) => (ids.includes(id) ? waiting.shift()! : id)).concat(waiting)
      await tx.delete(collectionProducts).where(eq(collectionProducts.collectionId, row.id))
      await tx.insert(collectionProducts).values(arranged.map((productId, sort) => ({ collectionId: row.id, productId, sort })))
      await tx.update(collections).set({ ownOrder: true, updatedAt: new Date(), updatedBy: actor.id }).where(eq(collections.id, row.id))
      await recordAction(tx, actor, 'collection.products_reordered', 'collection', path(slug), detail)
    } else {
      await rearrange(tx, rows, ids)
      if (kind === 'all') await recordAction(tx, actor, 'collection.products_reordered', 'collection', path(slug), detail)
      else {
        const [category] = await tx.select({ id: categories.id }).from(categories).where(and(eq(categories.side, 'men'), eq(categories.slug, slug)))
        if (!category) return refused(GONE_MESSAGE)
        await recordAction(tx, actor, 'category.products_reordered', 'category', category.id, detail)
      }
    }
    return { ok: true, version: 1, message: `${product.name} moved to position ${to + 1} of ${slugs.length}.` }
  })
  if (result.ok) expireCollections()
  return result
}

/**
 * Every product of New in or Sale in its order, shown now or not: one that is unpublished, or in a
 * hidden category, has a place to come back to if it was given one or had been in the collection
 * before. Without either it has none yet, and starts first when it is shown, as any product that joins.
 */
async function productsHeld(tx: Tx, kind: 'new-in' | 'sale', { id: collectionId, ownOrder }: { id: number; ownOrder: boolean }): Promise<number[]> {
  const placed = isNotNull(collectionProducts.sort)
  const wasOffered = sql`exists (select 1 from ${productPrices} where ${productPrices.productId} = ${products.id})`
  const rows = await tx
    .select({ id: products.id, price: products.price, priorPrice: products.priorPrice, isNew: products.isNew, shopSort: products.sort, firstOffered, place: collectionProducts.sort })
    .from(products)
    .leftJoin(collectionProducts, and(eq(collectionProducts.productId, products.id), eq(collectionProducts.collectionId, collectionId)))
    .where(
      and(
        or(eq(products.side, 'men'), eq(products.side, 'unisex')),
        kind === 'new-in' ? and(eq(products.isNew, true), or(placed, wasOffered)) : and(isNotNull(products.compareAtPrice), or(placed, isNotNull(products.priorPrice))),
      ),
    )
  const items = rows.map(({ shopSort, place, ...row }) => {
    const offered = row.firstOffered.getTime()
    return { ...row, firstOffered: offered, sort: ownOrder ? (place ?? -offered) : shopSort }
  })
  return sortItems(items, ownOrder ? 'recommended' : kind === 'new-in' ? 'new' : 'reduction').map((item) => item.id)
}

/** Gives the places these products hold in the shop's order to the same products in a new order; every other product keeps its place. */
async function rearrange(tx: Tx, all: readonly { id: number; sort: number }[], ids: readonly number[]): Promise<void> {
  // Two products may share a place (added at the same moment): each then takes one of its own first.
  const inOrder = [...all].sort((a, b) => a.sort - b.sort || a.id - b.id)
  const place = new Map(inOrder.map((row, index) => [row.id, index]))
  const places = ids.map((id) => place.get(id)!).sort((a, b) => a - b)
  ids.forEach((id, index) => place.set(id, places[index]!))
  const stored = new Map(all.map((row) => [row.id, row.sort]))
  const moved = [...place].filter(([id, sort]) => stored.get(id) !== sort)
  if (!moved.length) return
  const values = sql.join(moved.map(([id, sort]) => sql`(${id}::int, ${sort}::int)`), sql`, `)
  await tx.execute(sql`update ${products} set sort = v.sort from (values ${values}) as v(id, sort) where ${products}.id = v.id`)
}

/** Returns New in to newest first, or Sale to largest reduction first. */
export async function restoreAutomaticOrder(actor: Actor, slug: 'new-in' | 'sale'): Promise<SiteResult> {
  const denied = permitted(actor)
  if (denied) return denied
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = (await lockCollection(tx, slug))!
    await tx.delete(collectionProducts).where(eq(collectionProducts.collectionId, row.id))
    await tx.update(collections).set({ ownOrder: false, updatedAt: new Date(), updatedBy: actor.id }).where(eq(collections.id, row.id))
    await recordAction(tx, actor, 'collection.order_automatic', 'collection', path(slug), { name: row.name })
    return { ok: true, version: row.version, message: slug === 'new-in' ? `${row.name} is now in order of arrival, newest first.` : `${row.name} now starts with the largest reduction.` }
  })
  if (result.ok) expireCollections()
  return result
}
