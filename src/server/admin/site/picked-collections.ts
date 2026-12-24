import 'server-only'

import { and, asc, eq, inArray, max, sql } from 'drizzle-orm'
import { refused, type AdminFailure, type ProductOutcome } from '@/lib/admin-result'
import { categoryAddressProblem, menusWithout, newCollectionSchema, PICKED_PRODUCTS_MAX } from '@/lib/site/catalogue'
import { checkCopy } from '@/lib/site/copy-checks'
import { collectionsFields } from '@/lib/site/copy-fields'
import { factValues } from '@/lib/site/facts'
import { GONE_MESSAGE } from '@/lib/site/versions'
import { db } from '../../db/client'
import { categories, collectionProducts, collections, products } from '../../db/schema'
import type { PickedCollection } from '../../listing-paths'
import { readStoredSettings } from '../../site/stored'
import { recordAction } from '../audit'
import { discountsOfCollection } from '../discounts'
import { expireCollections, permitted, wordsWithout } from './categories'
import { lockCollection, pickedSlugs, type Direction } from './collections'
import { amendDocument } from './documents'
import { conflictFor, type Actor, type SiteResult } from './engine'
import { addMenuLink, changeMenus } from './menu-links'
import { takenAddresses } from './paths'
import { placesSentence, whereLinked, type Place } from './usage'

/*
 * Hand-picked collections (Catalogue, Categories): "The Diwali edit", "Office wear". The owner adds
 * one, chooses its products and their order, shows or hides it and removes it (content.edit).
 *
 * - A product keeps its one category, which gives it its breadcrumb, size chart and HSN code, and
 *   may be in any number of these collections. One that leaves the shop (a draft, a hidden
 *   category) keeps its place and is left out of the collection's page meanwhile.
 * - They are listed wherever categories are (`getCategories` in src/server/catalog.ts): Shop by
 *   category, the menu's panel, search and the sitemap, once they hold a product on the shop.
 * - Their words are in the collections document with every other collection's; the name, Show or
 *   Hide and the page itself are New in's (./collections.ts).
 */

const path = (slug: string) => `/men/${slug}`
const CHECK_FIELDS = 'Please check the highlighted fields. Your changes have not been saved.'

export interface OfficePickedCollection extends PickedCollection {
  path: string
  version: number
  /** How many products were chosen for it, and how many of them customers can see. */
  chosen: number
  products: number
}

/** Every hand-picked collection, in the owner's order. */
export async function listPickedCollections(): Promise<OfficePickedCollection[]> {
  const rows = await db
    .select({
      slug: collections.slug,
      name: collections.name,
      inSentence: collections.inSentence,
      hidden: collections.hidden,
      version: collections.version,
      chosen: sql<number>`count(${collectionProducts.productId})::int`,
      products: sql<number>`(count(*) filter (where ${products.status} = 'active' and not ${categories.hidden}))::int`,
    })
    .from(collections)
    .leftJoin(collectionProducts, eq(collectionProducts.collectionId, collections.id))
    .leftJoin(products, eq(products.id, collectionProducts.productId))
    .leftJoin(categories, eq(categories.id, products.categoryId))
    .where(and(eq(collections.side, 'men'), eq(collections.picked, true)))
    .groupBy(collections.id)
    .orderBy(asc(collections.sort), asc(collections.id))
  return rows.map((row) => ({ ...row, path: path(row.slug) }))
}

/** Where a collection is linked from in the site's words, its menus apart. */
export async function collectionLinks(slug: string): Promise<Place[]> {
  return (await whereLinked(path(slug))).filter((place) => place.officeHref !== '/admin/site/menus')
}

/** Adds a hand-picked collection with no products yet: they are chosen on its page. Words left at its address by a collection the shop no longer has are not this one's, and go. */
export async function addPickedCollection(actor: Actor, input: unknown): Promise<SiteResult<{ slug?: string }>> {
  const denied = permitted(actor)
  if (denied) return denied
  const parsed = newCollectionSchema.safeParse(input)
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {}
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message
    return { ok: false, message: CHECK_FIELDS, fieldErrors }
  }
  const { name, slug, introduction, addToMenu, hidden } = parsed.data
  if (/[{}]/.test(name)) return { ok: false, message: CHECK_FIELDS, fieldErrors: { name: 'Curly brackets cannot be used in this field.' } }
  const key = `men/${slug}`
  // The form has no Add link beside the introduction: a link in it is typed.
  const words = collectionsFields({ introductions: introduction ? { [key]: introduction } : {}, lookRows: [] }).map((field) => ({ ...field, links: 'typed' as const }))
  const report = checkCopy(words, { facts: factValues(await readStoredSettings()) })
  if (report.problems.length) return { ok: false, message: CHECK_FIELDS, fieldErrors: { introduction: report.problems[0]!.message }, notes: report.notes }

  const result = await db.transaction(async (tx): Promise<SiteResult<{ slug?: string }>> => {
    // Shared with the categories: two people cannot take the same address.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('catalogue.categories'))`)
    const problem = categoryAddressProblem(slug, 'men', await takenAddresses(tx))
    if (problem) return { ok: false, message: 'Please check the highlighted field. Your changes have not been saved.', fieldErrors: { slug: problem } }
    const [{ last } = { last: 0 }] = await tx.select({ last: sql<number>`coalesce(max(${collections.sort}), 0)::int` }).from(collections)
    const [row] = await tx.insert(collections).values({ side: 'men', slug, name, picked: true, hidden, sort: last + 1, updatedBy: actor.id }).returning({ id: collections.id })
    await recordAction(tx, actor, 'collection.created', 'collection', path(slug), { id: row!.id, name, hidden, addToMenu })
    return { ok: true, version: 1, slug, notes: report.notes, message: hidden ? `${name} added. It is hidden until you show it.` : `${name} added at ${path(slug)}.` }
  })
  if (!result.ok) return result
  await amendDocument(actor, 'collections', (words) => {
    const own = wordsWithout(words, { side: 'men', slug })
    return introduction ? { ...(own ?? words), introductions: { ...(own ?? words).introductions, [key]: introduction } } : own
  })
  expireCollections()
  if (!addToMenu) return result
  const menu = await addMenuLink(actor, { label: name, href: path(slug) }, 'menu')
  return {
    ...result,
    message: menu.ok
      ? `${result.message} ${hidden ? 'Its menu link will appear when you show it.' : 'It has been added to the menu.'}`
      : `${result.message} It could not be added to the menu: ${menu.message} Add it in Site, Menus and footer.`,
  }
}

/** Saves the products of a hand-picked collection, in order. `was` is the list the form was opened with: refused when someone has changed it since. */
export async function setPickedProducts(actor: Actor, slug: string, chosen: readonly string[], was: readonly string[]): Promise<SiteResult> {
  const denied = permitted(actor)
  if (denied) return denied
  const slugs = [...new Set(chosen)]
  if (slugs.length > PICKED_PRODUCTS_MAX) return refused(`Choose up to ${PICKED_PRODUCTS_MAX} products.`)
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockCollection(tx, slug)
    if (!row?.picked) return refused(GONE_MESSAGE)
    const now = await pickedSlugs(slug, tx)
    if (now.join() !== was.join()) return refused(`The products of ${row.name} have been changed since you opened this page. Please reload the page and try again.`)
    if (now.join() === slugs.join()) return { ok: true, version: row.version, message: 'No changes to save.' }
    const rows = slugs.length ? await tx.select({ id: products.id, slug: products.slug }).from(products).where(inArray(products.slug, slugs)) : []
    const idOf = new Map(rows.map((product) => [product.slug, product.id]))
    // A product removed from the catalogue meanwhile is left out.
    const ids = slugs.flatMap((s) => idOf.get(s) ?? [])
    await tx.delete(collectionProducts).where(eq(collectionProducts.collectionId, row.id))
    if (ids.length) await tx.insert(collectionProducts).values(ids.map((productId, sort) => ({ collectionId: row.id, productId, sort })))
    await tx.update(collections).set({ updatedAt: new Date(), updatedBy: actor.id }).where(eq(collections.id, row.id))
    await recordAction(tx, actor, 'collection.products_changed', 'collection', path(slug), { id: row.id, name: row.name, added: slugs.filter((s) => !now.includes(s)), removed: now.filter((s) => !slugs.includes(s)), products: ids.length })
    return { ok: true, version: row.version, message: `Products of ${row.name} saved.` }
  })
  if (result.ok) expireCollections()
  return result
}

/**
 * Adds products at the end of a hand-picked collection (Catalogue, Products, Add to a collection),
 * each reported by name: added, in it already, or refused once it holds the most it can. The
 * collection's history keeps one line for them all, each product's its own.
 */
export async function addToPickedCollection(actor: Actor, slug: string, chosen: readonly string[]): Promise<AdminFailure | { ok: true; name: string; outcomes: ProductOutcome[] }> {
  const denied = permitted(actor)
  if (denied) return denied
  const slugs = [...new Set(chosen)]
  const result = await db.transaction(async (tx) => {
    const row = await lockCollection(tx, slug)
    if (!row?.picked) return refused(GONE_MESSAGE)
    const now = await pickedSlugs(slug, tx)
    const rows = await tx.select({ id: products.id, slug: products.slug, name: products.name }).from(products).where(inArray(products.slug, slugs))
    const adding: typeof rows = []
    const outcomes = slugs.map((s): ProductOutcome => {
      const product = rows.find((p) => p.slug === s)
      if (!product) return { slug: s, name: s, ok: false, message: 'It could not be found.' }
      const { name } = product
      if (now.includes(s)) return { slug: s, name, ok: true, already: true, message: `${name} is already in ${row.name}.` }
      if (now.length + adding.length >= PICKED_PRODUCTS_MAX) return { slug: s, name, ok: false, message: `${row.name} already has ${PICKED_PRODUCTS_MAX} products, the maximum for a collection. Remove a product first.` }
      adding.push(product)
      return { slug: s, name, ok: true, message: `${name} added to ${row.name}.` }
    })
    if (adding.length) {
      const [held] = await tx.select({ last: max(collectionProducts.sort) }).from(collectionProducts).where(eq(collectionProducts.collectionId, row.id))
      const next = (held?.last ?? -1) + 1
      await tx.insert(collectionProducts).values(adding.map(({ id }, index) => ({ collectionId: row.id, productId: id, sort: next + index })))
      await tx.update(collections).set({ updatedAt: new Date(), updatedBy: actor.id }).where(eq(collections.id, row.id))
      await recordAction(tx, actor, 'collection.products_changed', 'collection', path(slug), { id: row.id, name: row.name, added: adding.map((p) => p.slug), removed: [], products: now.length + adding.length })
      for (const product of adding) await recordAction(tx, actor, 'product.added_to_collection', 'product', product.slug, { productId: product.id, collection: row.name })
    }
    return { ok: true as const, name: row.name, outcomes }
  })
  if (result.ok) expireCollections()
  return result
}

/** Moves a hand-picked collection up or down among the others. */
export async function movePickedCollection(actor: Actor, slug: string, direction: Exclude<Direction, 'first'>): Promise<SiteResult> {
  const denied = permitted(actor)
  if (denied) return denied
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('catalogue.categories'))`)
    const list = await tx.select({ id: collections.id, slug: collections.slug, name: collections.name }).from(collections).where(eq(collections.picked, true)).orderBy(asc(collections.sort), asc(collections.id))
    const at = list.findIndex((c) => c.slug === slug)
    const row = list[at]
    if (!row) return refused(GONE_MESSAGE)
    const to = direction === 'up' ? at - 1 : at + 1
    if (to < 0 || to >= list.length) return { ok: true, version: 1, message: `${row.name} is already ${direction === 'up' ? 'first' : 'last'}.` }
    list.splice(at, 1)
    list.splice(to, 0, row)
    for (const [sort, collection] of list.entries()) await tx.update(collections).set({ sort: sort + 1 }).where(eq(collections.id, collection.id))
    await recordAction(tx, actor, 'collection.moved', 'collection', path(slug), { id: row.id, name: row.name, from: at + 1, to: to + 1 })
    return { ok: true, version: 1, message: `${row.name} moved to position ${to + 1} of ${list.length}.` }
  })
  if (result.ok) expireCollections()
  return result
}

/** Removes a hand-picked collection with its words and menu links; its products stay in the shop. A link from a page, story or home page holds it back, said where, and so does a discount that covers it. */
export async function removePickedCollection(actor: Actor, slug: string, version: number): Promise<SiteResult> {
  const denied = permitted(actor)
  if (denied) return denied
  const links = await collectionLinks(slug)
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockCollection(tx, slug)
    if (!row?.picked) return refused(GONE_MESSAGE)
    const clash = await conflictFor(tx, row, version, actor)
    if (clash) return clash
    if (links.length) {
      return refused(`${row.name} cannot be removed while ${placesSentence(links)} ${links.length === 1 ? 'links' : 'link'} to it. Change ${links.length === 1 ? 'that link' : 'those links'} first, or hide the collection instead.`)
    }
    // A discount for this collection covers its products: its terms are changed first, by whoever sets discounts.
    const [discount, more] = await discountsOfCollection(row.id, tx)
    if (discount) return refused(`${row.name} cannot be removed while the discount ${discount.name}${more ? ' and others apply' : ' applies'} to it. Change the items covered in Discounts first.`)
    await tx.delete(collections).where(eq(collections.id, row.id))
    await recordAction(tx, actor, 'collection.removed', 'collection', path(slug), { id: row.id, name: row.name })
    return { ok: true, version: row.version + 1, message: `${row.name} removed. Its products stay in the shop.` }
  })
  if (!result.ok) return result
  await amendDocument(actor, 'collections', (words) => wordsWithout(words, { side: 'men', slug }))
  const menu = await changeMenus(actor, (menus) => {
    const next = menusWithout(menus, path(slug))
    return JSON.stringify(next) === JSON.stringify(menus) ? null : next
  })
  expireCollections()
  return menu.ok ? result : { ...result, message: `${result.message} Its menu links could not be removed: ${menu.message} Remove them in Site, Menus and footer.` }
}
