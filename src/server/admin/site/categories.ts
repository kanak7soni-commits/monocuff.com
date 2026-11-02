import 'server-only'

import { asc, count, eq, sql } from 'drizzle-orm'
import { refused } from '@/lib/admin-result'
import {
  CATEGORY_SIDE_NAMES,
  categoryAddressProblem,
  categoryDetailsSchema,
  categoryFields,
  categoryPath,
  menuWithCategory,
  newCategorySchema,
  type CategorySide,
} from '@/lib/site/catalogue'
import { checkCopy } from '@/lib/site/copy-checks'
import { CATEGORIES_TAG } from '@/lib/site/documents'
import { factValues } from '@/lib/site/facts'
import { conflictMessage, GONE_MESSAGE } from '@/lib/site/versions'
import type { MenusSettings } from '@/lib/site/settings'
import { db, type Tx } from '../../db/client'
import { categories, products } from '../../db/schema'
import { readStoredSettings } from '../../site/stored'
import { recordAction } from '../audit'
import { can } from '../permissions'
import { refusalFor } from '../session'
import { expireSiteContent } from '../shop-cache'
import { readDocument, saveDocument } from './documents'
import { staffNames, type Actor, type SiteFailure, type SiteResult } from './engine'
import { placesSentence, whereLinked, type Place } from './usage'

/*
 * Catalogue, Categories: each side's categories, as the office adds, renames, describes, reorders,
 * shows or hides and removes them (content.edit; everyone on staff reads them). The address is
 * fixed once a category exists: collections, menus, pages and search engines link to it.
 *
 * - A hidden category leaves the shop at once: its collection answers 404 (the proxy's collections
 *   list and getCategory()), and it leaves the menus (getSettings()), Shop by category, search's
 *   category columns and the sitemap (getCategories()). Its products stay on sale through their
 *   own pages, New in, Sale and search.
 * - "Add to the menu" adds a link to the side's menu through the engine (settings.menus), so the
 *   change is versioned and audited like any menu change.
 * - Removing is refused while any product uses it; its menu links go with it; a link in a page,
 *   story or home page holds it back (said where, as for pages).
 *
 * Every change writes an audit entry (entity `category`, id the category's id) in its transaction,
 * then expires the catalogue's tag and CATEGORIES_TAG (the menus) and tells the proxy to reread its
 * collections list.
 */

export interface OfficeCategory {
  id: number
  side: CategorySide
  slug: string
  name: string
  description: string | null
  hidden: boolean
  sort: number
  version: number
  /** "/women/knitwear"; null for the categories for women and men, which have no page. */
  path: string | null
  /** Products assigned to it, whatever their status (a product in it holds it back from removal). */
  products: number
  /** Items its collection shows on the shop now (active, unisex pieces included). */
  onSale: number
  updatedAt: Date
  updatedBy: string | null
}

const SIDE_ORDER: Record<CategorySide, number> = { women: 0, men: 1, unisex: 2 }

/** Every category, by side and in each side's order, with its products. */
export async function listOfficeCategories(): Promise<OfficeCategory[]> {
  const rows = await db
    .select({
      id: categories.id,
      side: categories.side,
      slug: categories.slug,
      name: categories.name,
      description: categories.description,
      hidden: categories.hidden,
      sort: categories.sort,
      version: categories.version,
      updatedAt: categories.updatedAt,
      updatedBy: categories.updatedBy,
      products: sql<number>`(select count(*)::int from ${products} p where p.category_id = ${categories}.${sql.identifier('id')})`,
      onSale: sql<number>`(select count(*)::int from ${products} p join ${categories} c2 on c2.id = p.category_id where c2.slug = ${categories}.${sql.identifier('slug')} and p.status = 'active' and (${categories}.${sql.identifier('side')} = 'unisex' or p.side = ${categories}.${sql.identifier('side')} or p.side = 'unisex'))`,
    })
    .from(categories)
    .orderBy(asc(categories.sort), asc(categories.id))
  const names = await staffNames(rows.map((r) => r.updatedBy))
  return rows
    .map((row) => ({ ...row, path: categoryPath(row.side, row.slug), updatedBy: row.updatedBy ? (names.get(row.updatedBy) ?? null) : null }))
    .sort((a, b) => SIDE_ORDER[a.side] - SIDE_ORDER[b.side] || a.sort - b.sort || a.id - b.id)
}

/** One category, or null. */
export async function getOfficeCategory(id: number): Promise<OfficeCategory | null> {
  return (await listOfficeCategories()).find((c) => c.id === id) ?? null
}

/** Where a category's collection is linked from in the site's words (pages, stories, the home pages…), its menus apart. */
export async function categoryLinks(category: Pick<OfficeCategory, 'side' | 'slug'>): Promise<Place[]> {
  const path = categoryPath(category.side, category.slug)
  if (!path) return []
  return (await whereLinked(path)).filter((place) => place.officeHref !== '/admin/site/menus')
}

/** Whether the stored menus link to a category's collection, and from which of its lists. */
export async function menuLinksTo(path: string): Promise<string[]> {
  const { value } = await readDocument('settings.menus')
  const where: string[] = []
  if (value.nav.women.some((l) => l.href === path)) where.push('the Women menu')
  if (value.nav.men.some((l) => l.href === path)) where.push('the Men menu')
  if (value.services.some((l) => l.href === path)) where.push('the services column')
  if (value.menuLinks.some((l) => l.href === path)) where.push('the phone menu')
  if (value.footer.columns.some((c) => c.links.some((l) => l.href === path))) where.push('the footer')
  return where
}

function permitted(actor: Actor): SiteFailure | null {
  return can(actor.role, 'content.edit') ? null : refused(refusalFor('content.edit'))
}

/** After any change: the catalogue's reads, the menus' hidden links, and the proxy's collections list. */
function expire(): void {
  expireSiteContent(['catalog', CATEGORIES_TAG], ['collections'])
}

/** The words checked before saving: a problem (an amount in the house serif, a stray brace) refuses; house-style notes come back. */
async function checkWords(value: { name: string; description: string | null }): Promise<SiteFailure | { ok: true; notes: ReturnType<typeof checkCopy>['notes'] }> {
  const fieldErrors: Record<string, string> = {}
  for (const field of ['name', 'description'] as const) {
    if (/[{}]/.test(value[field] ?? '')) fieldErrors[field] = 'Leave out the curly brackets: a category’s words are shown as written.'
  }
  const report = checkCopy(categoryFields(value), { facts: factValues(await readStoredSettings()) })
  for (const problem of report.problems) fieldErrors[problem.path] ??= problem.message
  if (Object.keys(fieldErrors).length) return { ok: false, message: 'Please check the highlighted entries. Nothing has been saved yet.', fieldErrors, notes: report.notes }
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

async function conflict(tx: Tx, row: { version: number; updatedAt: Date; updatedBy: string | null }, version: number): Promise<SiteFailure | null> {
  if (row.version === version) return null
  const name = row.updatedBy ? ((await staffNames([row.updatedBy], tx)).get(row.updatedBy) ?? null) : null
  return { ok: false, conflict: true, message: conflictMessage(name, row.updatedAt) }
}

/**
 * Changes the stored menus through the engine (versioned, audited, the shop's header follows).
 * `change` returns null when there is nothing to change.
 */
async function changeMenus(actor: Actor, change: (menus: MenusSettings) => MenusSettings | null): Promise<{ ok: true; changed: boolean } | { ok: false; message: string }> {
  const document = await readDocument('settings.menus')
  const next = change(document.value)
  if (!next) return { ok: true, changed: false }
  const result = await saveDocument(actor, 'settings.menus', next, document.info.version, { publish: true })
  if (result.ok) return { ok: true, changed: true }
  return { ok: false, message: (result.fieldErrors ? Object.values(result.fieldErrors)[0] : undefined) ?? result.message }
}

/** The menus without any link to an address; a footer column left empty goes too. */
function menusWithoutLink(menus: MenusSettings, path: string): MenusSettings {
  const open = <T extends { href: string }>(links: readonly T[]) => links.filter((l) => l.href !== path)
  return {
    ...menus,
    nav: { women: open(menus.nav.women), men: open(menus.nav.men) },
    services: open(menus.services),
    menuLinks: open(menus.menuLinks),
    footer: { ...menus.footer, columns: menus.footer.columns.map((c) => ({ ...c, links: open(c.links) })).filter((c) => c.links.length > 0) },
  }
}

/**
 * Adds a category to a side: its name, address (checked: the form, New in and Sale, an address the
 * side has, hidden ones included) and description; shown on the shop at once or kept hidden; with
 * "Add to the menu", a link in the side's menu. Its collection answers at once.
 */
export async function addCategory(actor: Actor, input: unknown): Promise<SiteResult<{ id?: number; path?: string }>> {
  const denied = permitted(actor)
  if (denied) return denied
  const parsed = newCategorySchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: 'Please check the highlighted entries. Nothing has been saved yet.', fieldErrors: problemsOf(parsed.error.issues) }
  const value = parsed.data
  const words = await checkWords(value)
  if (!words.ok) return words

  const result = await db.transaction(async (tx): Promise<SiteResult<{ id?: number; path?: string }>> => {
    // One addition at a time, so two people cannot take the same address.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('catalogue.categories'))`)
    const taken = (await tx.select({ slug: categories.slug }).from(categories).where(eq(categories.side, value.side))).map((r) => r.slug)
    const problem = categoryAddressProblem(value.slug, value.side, taken)
    if (problem) return { ok: false, message: 'Please check the highlighted entry. Nothing has been saved yet.', fieldErrors: { slug: problem } }
    const [{ last } = { last: 0 }] = await tx.select({ last: sql<number>`coalesce(max(${categories.sort}), 0)::int` }).from(categories)
    const [row] = await tx
      .insert(categories)
      .values({ side: value.side, slug: value.slug, name: value.name, description: value.description, hidden: value.hidden, sort: last + 1, version: 1, updatedAt: new Date(), updatedBy: actor.id })
      .returning({ id: categories.id })
    await recordAction(tx, actor, 'category.created', 'category', row!.id, { side: value.side, slug: value.slug, name: value.name, hidden: value.hidden, addToMenu: value.addToMenu })
    const path = `/${value.side}/${value.slug}`
    return {
      ok: true,
      version: 1,
      id: row!.id,
      path,
      notes: words.notes,
      message: value.hidden ? `${value.name} added, hidden from the shop until you show it.` : `${value.name} added. Its page is on the shop at ${path}.`,
    }
  })
  if (!result.ok) return result
  expire()

  if (value.addToMenu && result.path) {
    const path = result.path
    const shown = (await db.select({ side: categories.side, slug: categories.slug }).from(categories).where(eq(categories.side, value.side))).map((c) => `/${c.side}/${c.slug}`)
    const menu = await changeMenus(actor, (menus) => {
      const items = menuWithCategory(menus.nav[value.side], { label: value.name, href: path }, shown)
      return items === menus.nav[value.side] ? null : { ...menus, nav: { ...menus.nav, [value.side]: items } }
    })
    const side = CATEGORY_SIDE_NAMES[value.side]
    return {
      ...result,
      message: menu.ok
        ? `${result.message} It is in the ${side} menu${value.hidden ? ', where it shows once the category is shown' : ''}.`
        : `${result.message} It could not be added to the ${side} menu: ${menu.message} Add it in Site, Menus and footer.`,
    }
  }
  return result
}

/**
 * Renames or describes a category. A menu link that read the old name follows the new one (the
 * Women and Men menus); links staff worded differently keep their words.
 */
export async function updateCategory(actor: Actor, id: number, input: unknown, version: number): Promise<SiteResult> {
  const denied = permitted(actor)
  if (denied) return denied
  const parsed = categoryDetailsSchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: 'Please check the highlighted entries. Nothing has been saved yet.', fieldErrors: problemsOf(parsed.error.issues) }
  const value = parsed.data
  const words = await checkWords(value)
  if (!words.ok) return words

  const result = await db.transaction(async (tx): Promise<SiteResult<{ before?: { name: string; side: CategorySide; slug: string } }>> => {
    const row = await lockCategory(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const clash = await conflict(tx, row, version)
    if (clash) return clash
    const changed: Record<string, { from: string | null; to: string | null }> = {}
    if (row.name !== value.name) changed.name = { from: row.name, to: value.name }
    if ((row.description ?? null) !== value.description) changed.description = { from: row.description, to: value.description }
    if (!Object.keys(changed).length) return { ok: true, version: row.version, notes: words.notes, message: 'Nothing has changed.' }
    const next = row.version + 1
    await tx.update(categories).set({ name: value.name, description: value.description, version: next, updatedAt: new Date(), updatedBy: actor.id }).where(eq(categories.id, id))
    await recordAction(tx, actor, 'category.updated', 'category', id, { side: row.side, slug: row.slug, changed })
    return { ok: true, version: next, notes: words.notes, message: `${value.name} saved. The shop shows it now.`, before: { name: row.name, side: row.side, slug: row.slug } }
  })
  if (!result.ok || !('before' in result) || !result.before) return result
  expire()

  const { before, ...done } = result
  const path = categoryPath(before.side, before.slug)
  if (path && before.side !== 'unisex' && before.name !== value.name) {
    const side = before.side
    const follows = (l: { href: string; label: string }) => l.href === path && l.label === before.name
    const menu = await changeMenus(actor, (menus) =>
      menus.nav[side].some(follows) ? { ...menus, nav: { ...menus.nav, [side]: menus.nav[side].map((l) => (follows(l) ? { ...l, label: value.name } : l)) } } : null,
    )
    if (menu.ok && menu.changed) return { ...done, message: `${done.message} The ${CATEGORY_SIDE_NAMES[side]} menu’s link reads “${value.name}” too.` }
    if (!menu.ok) return { ...done, message: `${done.message} The ${CATEGORY_SIDE_NAMES[side]} menu still reads “${before.name}”: ${menu.message}` }
  }
  return done
}

/**
 * Shows a category on the shop or hides it (its collection answers 404 and it leaves the menus and
 * lists at once; its products stay on sale). Pressing it twice does no harm, so it carries no
 * version: the version guards the category's words, which someone may be typing meanwhile.
 */
export async function setCategoryHidden(actor: Actor, id: number, hidden: boolean): Promise<SiteResult> {
  const denied = permitted(actor)
  if (denied) return denied
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockCategory(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    if (row.hidden === hidden) return { ok: true, version: row.version, message: hidden ? `${row.name} is already hidden.` : `${row.name} is already on the shop.` }
    const next = row.version
    await tx.update(categories).set({ hidden, updatedAt: new Date(), updatedBy: actor.id }).where(eq(categories.id, id))
    await recordAction(tx, actor, hidden ? 'category.hidden' : 'category.shown', 'category', id, { side: row.side, slug: row.slug, name: row.name })
    const path = categoryPath(row.side, row.slug)
    return {
      ok: true,
      version: next,
      message: hidden
        ? `${row.name} is hidden. Its page and menu links are off the shop; its products are still on sale.`
        : `${row.name} is on the shop again${path ? ` at ${path}` : ''}, with its menu links.`,
    }
  })
  if (result.ok) expire()
  return result
}

/** Moves a category up or down its side's list (Shop by category, the menus' category panels and search follow this order). */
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
  if (result.ok) expire()
  return result
}

/** "Coats & jackets cannot be removed: 5 products are in it. Move them to another category first, or hide the category instead." */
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
    await tx.delete(categories).where(eq(categories.id, id))
    await recordAction(tx, actor, 'category.removed', 'category', id, { side: row.side, slug: row.slug, name: row.name })
    return { ok: true, version: row.version + 1, message: `${row.name} removed.` }
  })
  if (!result.ok) return result
  expire()

  const path = categoryPath(current.side, current.slug)
  if (path) {
    const menu = await changeMenus(actor, (menus) => {
      const next = menusWithoutLink(menus, path)
      return JSON.stringify(next) === JSON.stringify(menus) ? null : next
    })
    if (!menu.ok) return { ...result, message: `${result.message} Its menu links could not be taken out: ${menu.message} Change them in Site, Menus and footer.` }
    if (menu.changed) return { ...result, message: `${result.message} Its menu links have gone with it.` }
  }
  return result
}
