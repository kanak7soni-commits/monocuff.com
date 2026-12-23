import 'server-only'

import { and, asc, count, eq, gt, inArray, sql } from 'drizzle-orm'
import { detailsFieldName, newProductSchema, newProductValues } from '@/lib/admin-products'
import { refused } from '@/lib/admin-result'
import {
  categoryAddressProblem,
  categoryDetailsSchema,
  categoryFields,
  categoryPath,
  menusWithout,
  newCategorySchema,
  type CategorySide,
} from '@/lib/site/catalogue'
import { checkCopy } from '@/lib/site/copy-checks'
import type { CollectionsDocument } from '@/lib/site/content'
import { CATEGORIES_TAG } from '@/lib/site/documents'
import { factValues } from '@/lib/site/facts'
import { conflictMessage, GONE_MESSAGE } from '@/lib/site/versions'
import { notifyBackInStock, queuedMessages } from '../../back-in-stock'
import { db, type Tx } from '../../db/client'
import { categories, fabrics, products, variants, type NewProductDefaults } from '../../db/schema'
import { recordOffering } from '../../price-history'
import { settleSales } from '../../sale-dates'
import { wordsOfDatedPages } from '../../site'
import { readStoredSettings } from '../../site/stored'
import { recordAction } from '../audit'
import { discountsOfCategory } from '../discounts'
import { can } from '../permissions'
import { refusalFor } from '../session'
import { expireSiteContent } from '../shop-cache'
import { sizeSystemProblem } from '../size-charts'
import { transact } from '../tx'
import { amendDocument } from './documents'
import { renameLinks } from './renamed-links'
import { staffNames, type Actor, type SiteFailure, type SiteResult } from './engine'
import { addMenuLink, changeMenus, linksFound, type MenuPlace } from './menu-links'
import { dateChangedPages } from './page-dates'
import { takenAddresses } from './paths'
import { linkedPlaces, placesSentence, whereLinked, type Place } from './usage'

/*
 * Catalogue, Categories: the shop's categories (Oxford shirts, T-shirts… under /men/), as the office
 * adds, renames, describes, reorders, shows or hides and removes them (content.edit; everyone on
 * staff reads them). The address is fixed once a category exists: collections, menus, pages and
 * search engines link to it. The shop sells to men only, so the office lists and adds men's
 * categories alone.
 *
 * - **Hidden means hidden** (STITCHFORD.md §4.6). Hiding a category takes the whole section off the
 *   shop at once: its collection answers 404 (the proxy's collections list and getCategory()); it
 *   leaves the menus (getSettings()), Shop by category, search and the sitemap (getCategories());
 *   and its products leave with it, pages and cards, New in, Sale, looks and Notify me (`sellableWhere`
 *   in src/server/catalog.ts, `readProductPaths`), with a fabric nothing else uses. Nothing is
 *   deleted: a bag or a wishlist keeps the items, marked as no longer available, orders already
 *   placed carry on, and showing it again brings everything back, tells the customers waiting
 *   for a size that is in stock, and starts a new period in each product's record of prices
 *   (src/server/price-history.ts), which holds only prices customers could pay.
 * - "Add to the menu" adds a link to the menu through the engine (settings.menus), so the
 *   change is versioned and audited like any menu change.
 * - Removing is refused while any product uses it; its menu links, its collection's introduction and
 *   its Shop the look row go with it; a link in a page,
 *   story or home page holds it back (said where, as for pages).
 *
 * Every change writes an audit entry (entity `category`, id the category's id) in its transaction,
 * then expires the catalogue's tag and CATEGORIES_TAG (the menus, pages and stories) and tells the
 * proxy to reread its lists of addresses.
 */

export interface OfficeCategory {
  id: number
  side: CategorySide
  slug: string
  name: string
  /** Its name as it reads inside a sentence; null works it out from the name. */
  inSentence: string | null
  description: string | null
  /** Other words customers may type for it, read only by the shop's search. */
  searchWords: string | null
  /** What one of its items is called on the product page; null for what its address says. */
  itemName: string | null
  /** What a new product in it starts with (newProductValues); null while the owner has set nothing. */
  newProduct: NewProductDefaults | null
  hidden: boolean
  sort: number
  version: number
  /** "/men/oxford-shirts". */
  path: string | null
  /** Products assigned to it, whatever their status (a product in it holds it back from removal). */
  products: number
  /** Products published in it, by name: on the shop while it is shown, and with it as soon as it is. */
  published: { slug: string; name: string }[]
  updatedAt: Date
  updatedBy: string | null
}

/** Every category of the shop (the men's), in order, with its products. */
export async function listOfficeCategories(): Promise<OfficeCategory[]> {
  const rows = await db
    .select({
      id: categories.id,
      side: categories.side,
      slug: categories.slug,
      name: categories.name,
      inSentence: categories.inSentence,
      description: categories.description,
      searchWords: categories.searchWords,
      itemName: categories.itemName,
      newProduct: categories.newProduct,
      hidden: categories.hidden,
      sort: categories.sort,
      version: categories.version,
      updatedAt: categories.updatedAt,
      updatedBy: categories.updatedBy,
      products: sql<number>`(select count(*)::int from ${products} p where p.category_id = ${categories}.${sql.identifier('id')})`,
      published: sql<{ slug: string; name: string }[]>`(select coalesce(json_agg(json_build_object('slug', p.slug, 'name', p.name) order by p.sort, p.id), '[]'::json) from ${products} p where p.category_id = ${categories}.${sql.identifier('id')} and p.status = 'active')`,
    })
    .from(categories)
    .where(eq(categories.side, 'men'))
    .orderBy(asc(categories.sort), asc(categories.id))
  const names = await staffNames(rows.map((r) => r.updatedBy))
  return rows.map((row) => ({ ...row, path: categoryPath(row.side, row.slug), updatedBy: row.updatedBy ? (names.get(row.updatedBy) ?? null) : null }))
}

/** One category, or null. */
export async function getOfficeCategory(id: number): Promise<OfficeCategory | null> {
  return (await listOfficeCategories()).find((c) => c.id === id) ?? null
}

/** Where a category's collection is linked from in the site's words (pages, stories, the home pages…), its menus apart. */
export async function categoryLinks(category: Pick<OfficeCategory, 'side' | 'slug'>): Promise<Place[]> {
  const path = categoryPath(category.side, category.slug)
  if (!path) return []
  return outsideMenus(await whereLinked(path))
}

const outsideMenus = (places: readonly Place[]) => places.filter((place) => place.officeHref !== '/admin/site/menus')

/** categoryLinks for every category of the list, by address. */
export async function linksOfCategories(categories: readonly Pick<OfficeCategory, 'path'>[]): Promise<Map<string, Place[]>> {
  const linked = await linkedPlaces()
  return new Map(categories.flatMap(({ path }) => (path ? [[path, outsideMenus(linked.get(path) ?? [])] as const] : [])))
}

export function permitted(actor: Actor): SiteFailure | null {
  return can(actor.role, 'content.edit') ? null : refused(refusalFor('content.edit'))
}

/** After any change to a category or a collection: the catalogue's reads, the menus, pages and stories, and the proxy's lists (a hidden category takes its products and its fabric with it). */
export function expireCollections(): void {
  expireSiteContent(['catalog', CATEGORIES_TAG], ['collections', 'products', 'editorial'])
}

/** The words checked before saving: a problem (a stray brace, an unknown fact) refuses; house-style notes come back. */
async function checkWords(value: { name: string; description: string | null }): Promise<SiteFailure | { ok: true; notes: ReturnType<typeof checkCopy>['notes'] }> {
  const fieldErrors: Record<string, string> = {}
  for (const field of ['name', 'description'] as const) {
    if (/[{}]/.test(value[field] ?? '')) fieldErrors[field] = 'Curly brackets cannot be used in this field.'
  }
  const report = checkCopy(categoryFields(value), { facts: factValues(await readStoredSettings()) })
  for (const problem of report.problems) fieldErrors[problem.path] ??= problem.message
  if (Object.keys(fieldErrors).length) return { ok: false, message: 'Please check the highlighted fields. Your changes have not been saved.', fieldErrors, notes: report.notes }
  return { ok: true, notes: report.notes }
}

function problemsOf(issues: readonly { path: PropertyKey[]; message: string }[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const issue of issues) out[issue.path.map(String).join('.') || 'name'] ??= issue.message
  return out
}

async function lockCategory(tx: Tx, id: number) {
  const [row] = await tx.select().from(categories).where(eq(categories.id, id)).for('update')
  return row ?? null
}

export async function conflict(tx: Tx, row: { version: number; updatedAt: Date; updatedBy: string | null }, version: number): Promise<SiteFailure | null> {
  if (row.version === version) return null
  const name = row.updatedBy ? ((await staffNames([row.updatedBy], tx)).get(row.updatedBy) ?? null) : null
  return { ok: false, conflict: true, message: conflictMessage(name, row.updatedAt) }
}

/** Adds a category to the menu or to the footer (its page, Ready for the shop). Hidden, its link waits with it. */
export async function addCategoryLink(actor: Actor, id: number, where: MenuPlace): Promise<SiteResult> {
  const denied = permitted(actor)
  if (denied) return denied
  const category = await getOfficeCategory(id)
  if (!category?.path) return refused(GONE_MESSAGE)
  const added = await addMenuLink(actor, { label: category.name, href: category.path }, where)
  if (!added.ok) return refused(`${category.name} could not be added to the ${where}: ${added.message}`)
  if (!added.changed) return { ok: true, version: category.version, message: `${category.name} is already in the ${where}.` }
  await recordAction(db, actor, where === 'menu' ? 'category.added_to_menu' : 'category.added_to_footer', 'category', id, { slug: category.slug, name: category.name })
  return { ok: true, version: category.version, message: `${category.name} added to the ${where}.${category.hidden ? ' Its link will appear when you show the category.' : ''}` }
}

/** The collection words without anything of one collection's, or null when they hold nothing of it. */
export function wordsWithout(words: CollectionsDocument, { side, slug }: { side: CategorySide; slug: string }): CollectionsDocument | null {
  const key = `${side}/${slug}`
  const lookRows = words.lookRows.filter((row) => row.side !== side || row.slug !== slug)
  const parts = [words.introductions, words.search, words.pictures, words.sorts]
  if (!parts.some((part) => part && key in part) && lookRows.length === words.lookRows.length) return null
  const without = <T,>(part: Record<string, T>) => Object.fromEntries(Object.entries(part).filter(([at]) => at !== key))
  return {
    ...words,
    introductions: without(words.introductions),
    lookRows,
    ...(words.search ? { search: without(words.search) } : {}),
    ...(words.pictures ? { pictures: without(words.pictures) } : {}),
    ...(words.sorts ? { sorts: without(words.sorts) } : {}),
  }
}

/**
 * Adds a category (always for men): its name, address (checked: the form, New in, Sale and All products, an
 * address a category has, hidden ones included) and description; shown on the shop at once or kept
 * hidden; with "Add to the menu", a link in the menu. Its collection answers at once, with these words
 * alone: any starting introduction, picture or Shop the look for the address goes, since the owner did
 * not write it (a shop that began empty still holds those of the starting categories).
 */
export async function addCategory(actor: Actor, input: unknown): Promise<SiteResult<{ id?: number; path?: string }>> {
  const denied = permitted(actor)
  if (denied) return denied
  const parsed = newCategorySchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: 'Please check the highlighted fields. Your changes have not been saved.', fieldErrors: problemsOf(parsed.error.issues) }
  const value = parsed.data
  const words = await checkWords(value)
  if (!words.ok) return words

  const result = await db.transaction(async (tx): Promise<SiteResult<{ id?: number; path?: string }>> => {
    // One addition at a time, so two people cannot take the same address.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('catalogue.categories'))`)
    const taken = await takenAddresses(tx)
    const problem = categoryAddressProblem(value.slug, value.side, taken)
    if (problem) return { ok: false, message: 'Please check the highlighted field. Your changes have not been saved.', fieldErrors: { slug: problem } }
    const [{ last } = { last: 0 }] = await tx.select({ last: sql<number>`coalesce(max(${categories.sort}), 0)::int` }).from(categories)
    const [row] = await tx
      .insert(categories)
      .values({ side: value.side, slug: value.slug, name: value.name, description: value.description, itemName: value.itemName, hidden: value.hidden, sort: last + 1, version: 1, updatedAt: new Date(), updatedBy: actor.id })
      .returning({ id: categories.id })
    await recordAction(tx, actor, 'category.created', 'category', row!.id, { side: value.side, slug: value.slug, name: value.name, hidden: value.hidden, addToMenu: value.addToMenu })
    const path = `/${value.side}/${value.slug}`
    return {
      ok: true,
      version: 1,
      id: row!.id,
      path,
      notes: words.notes,
      message: value.hidden ? `${value.name} added. The category is hidden until you show it.` : `${value.name} added. Its page is now visible at ${path}.`,
    }
  })
  if (!result.ok) return result
  await amendDocument(actor, 'collections', (words) => wordsWithout(words, value))
  expireCollections()

  if (value.addToMenu && result.path) {
    const menu = await addMenuLink(actor, { label: value.name, href: result.path }, 'menu')
    return {
      ...result,
      message: menu.ok
        ? `${result.message} ${value.hidden ? 'Its menu link will appear when you show the category.' : 'It has been added to the menu.'}`
        : `${result.message} It could not be added to the menu: ${menu.message} Add it in Site, Menus and footer.`,
    }
  }
  return result
}

/**
 * Saves a category's words and what it gives new products (`newProduct`, named as in a product's
 * details, or null to leave it; products already added keep their own). A menu link that read the old name follows the new one; links
 * staff worded differently keep their words.
 */
export async function updateCategory(actor: Actor, id: number, input: unknown, newProduct: Record<string, unknown> | null, version: number): Promise<SiteResult> {
  const denied = permitted(actor)
  if (denied) return denied
  const parsed = categoryDetailsSchema.safeParse(input)
  const start = newProduct && newProductSchema.safeParse(newProduct)
  if (!parsed.success || start?.success === false) {
    const fieldErrors = parsed.success ? {} : problemsOf(parsed.error.issues)
    if (start?.success === false) for (const issue of start.error.issues) fieldErrors[detailsFieldName(issue.path, newProduct!)] ??= issue.message
    return { ok: false, message: 'Please check the highlighted fields. Your changes have not been saved.', fieldErrors }
  }
  const value = parsed.data
  const words = await checkWords(value)
  if (!words.ok) return words

  const result = await db.transaction(async (tx): Promise<SiteResult<{ before?: { name: string; side: CategorySide; slug: string } }>> => {
    const row = await lockCategory(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const clash = await conflict(tx, row, version)
    if (clash) return clash
    const changed: Record<string, { from: unknown; to: unknown }> = {}
    if (row.name !== value.name) changed.name = { from: row.name, to: value.name }
    if (row.inSentence !== value.inSentence) changed.inSentence = { from: row.inSentence, to: value.inSentence }
    if ((row.description ?? null) !== value.description) changed.description = { from: row.description, to: value.description }
    if ((row.searchWords ?? null) !== value.searchWords) changed.searchWords = { from: row.searchWords, to: value.searchWords }
    if (row.itemName !== value.itemName) changed.itemName = { from: row.itemName, to: value.itemName }
    // What the form starts with is not a choice until something in it changes.
    const starts = (newProduct: NewProductDefaults | null) => JSON.stringify(newProductValues({ slug: row.slug, newProduct }))
    const newStart = !start || starts(start.data) === starts(row.newProduct) ? row.newProduct : start.data
    if (newStart !== row.newProduct) {
      changed.newProduct = { from: row.newProduct, to: newStart }
      const system = newStart?.sizeSystem === row.newProduct?.sizeSystem ? null : await sizeSystemProblem(newStart?.sizeSystem)
      if (system) return { ok: false, message: 'Please check the highlighted fields. Your changes have not been saved.', fieldErrors: { sizeSystem: system } }
      const fabricId = newStart?.fabricId
      if (fabricId && !(await tx.select({ id: fabrics.id }).from(fabrics).where(eq(fabrics.id, fabricId))).length) {
        return { ok: false, message: 'Please check the highlighted fields. Your changes have not been saved.', fieldErrors: { fabricId: 'Choose a fabric from the list, or None.' } }
      }
    }
    if (!Object.keys(changed).length) return { ok: true, version: row.version, notes: words.notes, message: 'No changes to save.' }
    const next = row.version + 1
    await tx.update(categories).set({ name: value.name, inSentence: value.inSentence, description: value.description, searchWords: value.searchWords, itemName: value.itemName, newProduct: newStart, version: next, updatedAt: new Date(), updatedBy: actor.id }).where(eq(categories.id, id))
    await recordAction(tx, actor, 'category.updated', 'category', id, { side: row.side, slug: row.slug, changed })
    return { ok: true, version: next, notes: words.notes, message: `${value.name} saved.`, before: { name: row.name, side: row.side, slug: row.slug } }
  })
  if (!result.ok || !('before' in result) || !result.before) return result
  expireCollections()

  const { before, ...done } = result
  const path = categoryPath(before.side, before.slug)
  if (path && before.side === 'men' && before.name !== value.name) {
    return { ...done, message: `${done.message}${await renameLinks(actor, path, before.name, value.name)}` }
  }
  return done
}

/** "its 3 products", "its product": what goes with a category. Empty while it has none published. */
function withProducts(n: number): string {
  return n === 0 ? '' : n === 1 ? 'its product' : `its ${n} products`
}

/** "its page, its 3 products and its links" */
const listed = (parts: readonly string[]) => (parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`)

/**
 * Shows a category on the shop or hides it, with everything in it (STITCHFORD.md §4.6; the note at
 * the top of this file). Pressing it twice does no harm, so it carries no version: the version
 * guards the category's words, which someone may be typing meanwhile.
 *
 * In one transaction: its published products are locked (in the order the product screens lock
 * them, product then category), the category changes, each product's record of prices opens or
 * closes, and, when it is shown, the customers waiting for a size that is in stock are written to.
 */
export async function setCategoryHidden(actor: Actor, id: number, hidden: boolean): Promise<SiteResult> {
  const denied = permitted(actor)
  if (denied) return denied
  const [current] = await db.select({ side: categories.side, slug: categories.slug }).from(categories).where(eq(categories.id, id))
  if (!current) return refused(GONE_MESSAGE)
  const path = categoryPath(current.side, current.slug)
  const { links, note } = path ? await linksFound(path) : { links: '', note: '' }
  // A sale that started or ended while its category was shown, or hidden, is recorded as it was then.
  await settleSales()
  const words = await wordsOfDatedPages()
  const result = await transact(async (tx): Promise<SiteResult> => {
    await tx.select({ id: products.id }).from(products).where(eq(products.categoryId, id)).orderBy(asc(products.id)).for('update')
    const row = await lockCategory(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    if (row.hidden === hidden) return { ok: true, version: row.version, message: hidden ? `${row.name} is already hidden.` : `${row.name} is already visible.` }
    await tx.update(categories).set({ hidden, updatedAt: new Date(), updatedBy: actor.id }).where(eq(categories.id, id))

    // Read again under the category's lock: a product may have joined it since the first read.
    const published = await tx.select().from(products).where(and(eq(products.categoryId, id), eq(products.status, 'active'))).orderBy(asc(products.id)).for('update')
    for (const product of published) await recordOffering(tx, product)
    let notified = 0
    if (!hidden && published.length) {
      const inStock = await tx
        .select({ id: variants.id })
        .from(variants)
        .where(and(inArray(variants.productId, published.map((p) => p.id)), gt(variants.stock, 0)))
      notified = await notifyBackInStock(tx, inStock.map((v) => v.id))
    }

    await recordAction(tx, actor, hidden ? 'category.hidden' : 'category.shown', 'category', id, {
      side: row.side,
      slug: row.slug,
      name: row.name,
      products: published.map((p) => p.slug),
      ...(notified ? { notified } : {}),
    })
    const parts = [withProducts(published.length)].filter(Boolean)
    const has = listed([...parts, links].filter(Boolean))
    return {
      ok: true,
      version: row.version,
      message: hidden
        ? `${row.name} hidden from the shop. ${capital(listed(['its page', ...parts, 'its links']))} are no longer visible to customers.`
        : `${row.name} shown in the shop${path ? ` at ${path}` : ''}${has ? `, with ${has}` : ''}.${note}${notified ? ` ${queuedMessages(notified)} to say a size is in stock.` : ''}`,
    }
  })
  if (result.ok) {
    expireCollections()
    await dateChangedPages(words)
  }
  return result
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** Moves a category up or down the list (Shop by category, the menu's category panel and search follow this order). */
export async function moveCategory(actor: Actor, id: number, direction: 'up' | 'down'): Promise<SiteResult> {
  const denied = permitted(actor)
  if (denied) return denied
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('catalogue.categories'))`)
    const row = await lockCategory(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const list = await tx
      .select({ id: categories.id, sort: categories.sort })
      .from(categories)
      .where(eq(categories.side, row.side))
      .orderBy(asc(categories.sort), asc(categories.id))
    const at = list.findIndex((c) => c.id === id)
    const to = direction === 'up' ? at - 1 : at + 1
    if (to < 0 || to >= list.length) return { ok: true, version: row.version, message: `${row.name} is already ${direction === 'up' ? 'first' : 'last'}.` }
    const order = [...list]
    const [moved] = order.splice(at, 1)
    order.splice(to, 0, moved!)
    // The side keeps the places in the shared order it had; only who holds them changes.
    const places = list.map((c) => c.sort)
    const distinct = new Set(places).size === places.length ? places : places.map((_, i) => places[0]! + i)
    for (const [index, category] of order.entries()) {
      if (category.sort === distinct[index]) continue
      await tx.update(categories).set({ sort: distinct[index]! }).where(eq(categories.id, category.id))
    }
    await recordAction(tx, actor, 'category.moved', 'category', id, { side: row.side, slug: row.slug, from: at + 1, to: to + 1 })
    return { ok: true, version: row.version, message: `${row.name} moved to position ${to + 1} of ${list.length}.` }
  })
  if (result.ok) expireCollections()
  return result
}

/** "Oxford shirts cannot be removed: 2 products are in it. Move them to another category first, or hide the category instead." */
function inUse(name: string, used: number): string {
  return `${name} cannot be removed: ${used === 1 ? '1 product is' : `${used} products are`} in it. Move ${used === 1 ? 'it' : 'them'} to another category first, or hide the category instead.`
}

/**
 * Removes a category no product uses (draft and archived products count: each product keeps its
 * category). Its links in the menus go with it; a link from a page, story or home page holds it
 * back, said where. Cannot be undone, so the screen asks first.
 */
export async function removeCategory(actor: Actor, id: number, version: number): Promise<SiteResult> {
  const denied = permitted(actor)
  if (denied) return denied
  const [current] = await db.select().from(categories).where(eq(categories.id, id))
  if (!current) return refused(GONE_MESSAGE)
  // Products first: the rule staff meet most, with the count and where to move them.
  const [{ used } = { used: 0 }] = await db.select({ used: count() }).from(products).where(eq(products.categoryId, id))
  if (used > 0) return refused(inUse(current.name, used))
  const links = await categoryLinks(current)
  if (links.length) {
    return refused(
      `${current.name} cannot be removed while ${placesSentence(links)} ${links.length === 1 ? 'links' : 'link'} to it. Change ${links.length === 1 ? 'that link' : 'those links'} first, or hide the category instead.`,
    )
  }

  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockCategory(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const clash = await conflict(tx, row, version)
    if (clash) return clash
    // Again inside the transaction: a product may have been given this category meanwhile.
    const [{ used: now } = { used: 0 }] = await tx.select({ used: count() }).from(products).where(eq(products.categoryId, id))
    if (now > 0) return refused(inUse(row.name, now))
    // A discount for chosen categories names this one: its terms are changed first, by whoever sets discounts.
    const [discount, more] = await discountsOfCategory(id, tx)
    if (discount) return refused(`${row.name} cannot be removed while the discount ${discount.name}${more ? ' and others apply' : ' applies'} to it. Change the discount’s categories in Discounts first.`)
    await tx.delete(categories).where(eq(categories.id, id))
    await recordAction(tx, actor, 'category.removed', 'category', id, { side: row.side, slug: row.slug, name: row.name })
    return { ok: true, version: row.version + 1, message: `${row.name} removed.` }
  })
  if (!result.ok) return result
  expireCollections()

  const { changed: wordsRemoved } = await amendDocument(actor, 'collections', (words) => wordsWithout(words, current))
  if (wordsRemoved) result.message = `${result.message} Its text in Site, Collections was also removed.`

  const path = categoryPath(current.side, current.slug)
  if (path) {
    const menu = await changeMenus(actor, (menus) => {
      const next = menusWithout(menus, path)
      return JSON.stringify(next) === JSON.stringify(menus) ? null : next
    })
    if (!menu.ok) return { ...result, message: `${result.message} Its menu links could not be removed: ${menu.message} Remove them in Site, Menus and footer.` }
    if (menu.changed) return { ...result, message: `${result.message} Its menu links were also removed.` }
  }
  return result
}
