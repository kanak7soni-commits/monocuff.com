import 'server-only'

import { and, eq, ne, sql } from 'drizzle-orm'
import { refused } from '@/lib/admin-result'
import { siteUrl } from '@/lib/metadata'
import { garmentWord } from '@/lib/product-page'
import { newProductValues } from '@/lib/admin-products'
import { CONTENT_SECTIONS, isFixedPage, SECTION_PATHS, type CollectionsDocument } from '@/lib/site/content'
import { oldAddressFrom, withAddressesMoved, type AddressMove } from '@/lib/site/addresses'
import { categoryAddressProblem, categoryPath, fabricAddressProblem } from '@/lib/site/catalogue'
import { CATEGORIES_TAG, DOCUMENT_KEYS, documentDefinition, documentTag, isDocumentKey, PAGES_TAG, SETTINGS_TAG, STORIES_TAG } from '@/lib/site/documents'
import { addressPart } from '@/lib/site/fields'
import { isKnownSitePath, pagePath, PAGES_ONLY, siteIndexOf, waitingAt, type LinkChoice } from '@/lib/site/links'
import { GONE_MESSAGE } from '@/lib/site/versions'
import { changedWithinChecks } from '@/lib/site/within-checks'
import type { ContentSection } from '@/content/types'
import type { z } from 'zod'
import { db, type Tx } from '../../db/client'
import { categories, collections, contentPages, contentRevisions, fabrics, journalStories, oldAddresses } from '../../db/schema'
import { oldAddressRows } from '../../old-addresses'
import { readOldAddresses, readOpenAddresses } from '../../open-addresses'
import { recordAction } from '../audit'
import { can } from '../permissions'
import { refusalFor } from '../session'
import { expireSiteContent } from '../shop-cache'
import { wordsWithout } from './categories'
import { lockCollection } from './collections'
import { conflictFor, settleLocked, staffNames, type Actor, type SiteFailure, type SiteResult } from './engine'
import { linkChoices, takenAddresses } from './paths'
import { lockContent, rewriteContent } from './rewrite'
import { linksTo, placesOf, placesSentence } from './usage'

/*
 * Changing an address (Site, Pages and Journal; Site, Collections; Catalogue, Categories, Fabrics and
 * Products), and the
 * list of old ones (Site, Old addresses).
 *
 * In one transaction with the change itself, `moveAddress` rewrites every link and choice of the
 * address held in the documents, pages and stories, published and in drafts (each kept as a version
 * and audited), and sends the old addresses that led there straight to the new one, whether or not it
 * is published yet. It records the address itself, when customers could have had it or a text has no
 * room for the new one and keeps it, so that src/proxy.ts sends its visitors on; the new address stops
 * being an old one, so nothing goes round in a circle.
 *
 * An address that a page, story, product, category or fabric has now can never be sent elsewhere
 * while it is in the shop; the proxy looks here only when nothing answers.
 */

const PAGE_GONE = 'This page could not be found. It may have been removed. Please go back to Pages.'

/** After an address changes: everything that links, lists or answers. */
export function expireAddresses(): void {
  expireSiteContent([SETTINGS_TAG, PAGES_TAG, STORIES_TAG, CATEGORIES_TAG, 'catalog', ...DOCUMENT_KEYS.map(documentTag)], ['collections', 'products', 'editorial', 'redirects'])
}

/** An address that moved, with what followed it. */
interface Moved extends AddressMove {
  /** How many documents, pages and stories that linked to it were changed with it, of those a screen shows. */
  links: number
  /** Whether the old address sends its visitors to the new one. */
  redirected: boolean
  /** Where a text without room for the new address keeps the old one ("Office wear (page)"), or "". */
  stayedIn: string
}

/**
 * Every stored document, page and story with its links and choices of a moved address following it,
 * each kept as a version, and the old addresses that led to it leading to where it is now. `out` keeps
 * the address itself as an old one: customers could have had it. So does a link that keeps it, in a
 * text without room for the new address, so that every link leads on.
 */
export async function moveAddress(tx: Tx, actor: Actor, move: AddressMove, out: boolean): Promise<Moved> {
  const { from, to } = move
  // The words left at the new address by a collection the shop no longer has are not this one's.
  const collection = /^\/men\/(.+)$/.exec(to)?.[1]
  const cleared = (value: unknown) => (value && collection ? wordsWithout(value as CollectionsDocument, { side: 'men', slug: collection }) : null) ?? value
  // A collection's own words, kept by its address, follow it too; they link to it only where a text of theirs does.
  let wordsLink = !collection
  const { changed, stayed } = await rewriteContent(
    tx,
    actor,
    (value, stays, { ref }) => {
      if (ref !== 'collections') return withAddressesMoved(value, [move], stays)
      wordsLink ||= linksTo(value, from)
      return withAddressesMoved(cleared(value), [move], stays)
    },
    { action: 'links_followed', note: `Links to ${from} now open ${to}`, detail: { from, to } },
  )
  await tx
    .update(oldAddresses)
    .set({ target: sql`${to} || substr(${oldAddresses.target}, ${from.length + 1})` })
    .where(leadsTo(from))
  // The new address is an old one no longer. One that nobody could open yet leads on as it did until it is in the shop, though never to itself.
  await tx.delete(oldAddresses).where(and(eq(oldAddresses.path, to), out ? undefined : leadsTo(to)))
  const redirected = out || stayed.length > 0
  if (redirected) {
    await tx
      .insert(oldAddresses)
      .values({ path: from, target: to, reason: 'moved', createdBy: actor.id })
      .onConflictDoUpdate({ target: oldAddresses.path, set: { target: to, reason: 'moved', createdAt: new Date(), createdBy: actor.id } })
  }
  // The second home page, which no screen shows, follows too and is not counted.
  const seen = changed.filter(({ kind, ref }) => !(kind === 'document' && isDocumentKey(ref) && (documentDefinition(ref).dormant || (ref === 'collections' && !wordsLink))))
  return { ...move, links: seen.length, redirected, stayedIn: placesSentence(await placesOf(stayed)) }
}

/** Old addresses sent to a path, to a heading of its page or with a search. */
const leadsTo = (path: string) => sql`(${oldAddresses.target} = ${path} or ${oldAddresses.target} like ${`${path}#%`} or ${oldAddresses.target} like ${`${path}?%`})`

/** What the message adds about the links and the old address. */
export function movedLine({ from, links, redirected, stayedIn }: Moved): string {
  const followed = links === 0 ? '' : links === 1 ? ' One page or menu that linked to it was updated.' : ` ${links} pages and menus that linked to it were updated.`
  return `${followed}${redirected ? ` Visitors who open ${from} are sent to the new address.` : ''}${stayedIn ? ` In ${stayedIn}, the old address remains where the new one would make a text too long.` : ''}`
}

const slugProblem = (message: string): SiteFailure => ({ ok: false, message: 'Please check the highlighted field. The web address has not been changed.', fieldErrors: { slug: message } })
const SAME = 'This is the address it has now. Enter another.'

function denied(actor: Actor): SiteFailure | null {
  return can(actor.role, 'content.edit') ? null : refused(refusalFor('content.edit'))
}

/** Whether customers could have had a page's or story's address: it has been in the shop, if only before it was removed and brought back. */
async function wasOut(tx: Tx, kind: 'page' | 'story', row: { id: number; published: unknown; publishedAt: Date | null }): Promise<boolean> {
  if (row.publishedAt !== null || row.published !== null) return true
  const [version] = await tx
    .select({ id: contentRevisions.id })
    .from(contentRevisions)
    .where(and(eq(contentRevisions.kind, kind), eq(contentRevisions.ref, String(row.id)), eq(contentRevisions.state, 'published')))
    .limit(1)
  return Boolean(version)
}

const movedMessage = (moved: Moved) => `The web address is now ${moved.to}.${movedLine(moved)}`

/** Gives a page another address: another name, or another part of the site (Help, Legal and About; a campaign page stays one). Needs content.edit. */
export async function changePageAddress(actor: Actor, id: number, input: { section: string; slug: string }, version: number): Promise<SiteResult<{ href?: string }>> {
  const no = denied(actor)
  if (no) return no
  const slug = addressPart('the web address').safeParse(input.slug)
  if (!slug.success) return slugProblem(slug.error.issues[0]!.message)
  const result = await db.transaction(async (tx): Promise<SiteResult<{ href?: string }>> => {
    await lockContent(tx)
    const [stored] = await tx.select().from(contentPages).where(eq(contentPages.id, id)).for('update')
    // As it stands now: a page whose time has come was out, though no save has written that down yet.
    const row = await settleLocked(tx, stored, 'page', String(id), (now) => tx.update(contentPages).set(now).where(eq(contentPages.id, id)))
    if (!row) return refused(PAGE_GONE)
    const conflict = await conflictFor(tx, row, version, actor)
    if (conflict) return conflict
    if (row.fixed || isFixedPage(row.href)) return refused('This is a fixed page, so its web address cannot be changed.')
    const section = CONTENT_SECTIONS.find((s) => s === input.section) ?? row.section
    if ((section === 'offers') !== (row.section === 'offers')) return { ok: false, message: 'Please check the highlighted field.', fieldErrors: { section: 'A campaign page cannot become another type of page. Add a new page instead.' } }
    const href = `${SECTION_PATHS[section].prefix}${slug.data}`
    if (href === row.href) return slugProblem(SAME)
    const [taken] = await tx.select({ id: contentPages.id }).from(contentPages).where(eq(contentPages.href, href))
    if (taken) return slugProblem(`The web address ${href} is already in use. Please choose another.`)
    const moved = await moveAddress(tx, actor, { from: row.href, to: href }, await wasOut(tx, 'page', row))
    const sort = section === row.section ? {} : { sort: await lastPlace(tx, section) }
    const [after] = await tx
      .update(contentPages)
      .set({ href, section, slug: slug.data, ...sort, version: sql`${contentPages.version} + 1`, updatedAt: new Date(), updatedBy: actor.id })
      .where(eq(contentPages.id, id))
      .returning({ version: contentPages.version })
    await recordAction(tx, actor, 'page.address_changed', 'page', href, { id, from: row.href, to: href })
    return { ok: true, version: after!.version, href, message: movedMessage(moved) }
  })
  if (result.ok) expireAddresses()
  return result
}

async function lastPlace(tx: Tx, section: ContentSection): Promise<number> {
  const [{ next } = { next: 0 }] = await tx.select({ next: sql<number>`coalesce(max(${contentPages.sort}), -1)::int + 1` }).from(contentPages).where(eq(contentPages.section, section))
  return next
}

/** Gives a journal story another address. Needs content.edit. */
export async function changeStoryAddress(actor: Actor, id: number, typed: string, version: number): Promise<SiteResult<{ slug?: string }>> {
  const no = denied(actor)
  if (no) return no
  const slug = addressPart('the web address').safeParse(typed)
  if (!slug.success) return slugProblem(slug.error.issues[0]!.message)
  const result = await db.transaction(async (tx): Promise<SiteResult<{ slug?: string }>> => {
    await lockContent(tx)
    const [stored] = await tx.select().from(journalStories).where(eq(journalStories.id, id)).for('update')
    const row = await settleLocked(tx, stored, 'story', String(id), (now) => tx.update(journalStories).set(now).where(eq(journalStories.id, id)))
    if (!row) return refused(GONE_MESSAGE)
    const conflict = await conflictFor(tx, row, version, actor)
    if (conflict) return conflict
    if (slug.data === row.slug) return slugProblem(SAME)
    const [taken] = await tx.select({ id: journalStories.id }).from(journalStories).where(eq(journalStories.slug, slug.data))
    if (taken) return slugProblem(`The web address /journal/${slug.data} is already in use. Please choose another.`)
    const moved = await moveAddress(tx, actor, { from: `/journal/${row.slug}`, to: `/journal/${slug.data}` }, await wasOut(tx, 'story', row))
    const [after] = await tx
      .update(journalStories)
      .set({ slug: slug.data, version: sql`${journalStories.version} + 1`, updatedAt: new Date(), updatedBy: actor.id })
      .where(eq(journalStories.id, id))
      .returning({ version: journalStories.version })
    await recordAction(tx, actor, 'story.address_changed', 'story', slug.data, { id, from: moved.from, to: moved.to })
    return { ok: true, version: after!.version, slug: slug.data, message: movedMessage(moved) }
  })
  if (result.ok) expireAddresses()
  return result
}

/** Gives a category's collection another address. What its items are called, and what a new product in it starts with, stay as they were. Needs content.edit. */
export async function changeCategoryAddress(actor: Actor, id: number, typed: string, version: number): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return no
  const slug = typed.trim()
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('catalogue.categories'))`)
    const [row] = await tx.select().from(categories).where(eq(categories.id, id)).for('update')
    if (!row) return refused(GONE_MESSAGE)
    const conflict = await conflictFor(tx, row, version, actor)
    if (conflict) return conflict
    if (slug === row.slug) return slugProblem(SAME)
    const problem = categoryAddressProblem(slug, row.side, (await takenAddresses(tx)).filter((taken) => taken !== row.slug))
    if (problem) return slugProblem(problem)
    const from = categoryPath(row.side, row.slug)
    const to = categoryPath(row.side, slug)
    if (!from || !to) return refused('This category has no page of its own, so its web address cannot be changed.')
    const moved = await moveAddress(tx, actor, { from, to }, true)
    // What its items are called, and a T-shirt's sizes and HSN code, may have come from the address: they stay.
    const word = garmentWord(row.slug, 'one-size')
    const said = word !== 'Garment' && word !== garmentWord(slug, 'one-size')
    const starts = newProductValues(row)
    const [after] = await tx
      .update(categories)
      .set({ slug, ...(said ? { itemName: row.itemName ?? word, newProduct: { ...row.newProduct, hsn: starts.hsn, sizeSystem: starts.sizeSystem } } : {}), version: row.version + 1, updatedAt: new Date(), updatedBy: actor.id })
      .where(eq(categories.id, id))
      .returning({ version: categories.version })
    await recordAction(tx, actor, 'category.address_changed', 'category', id, { side: row.side, slug, name: row.name, from, to })
    return { ok: true, version: after!.version, message: movedMessage(moved) }
  })
  if (result.ok) expireAddresses()
  return result
}

/** Gives a hand-picked collection another address; New in, Sale and All products keep theirs. Needs content.edit. */
export async function changeCollectionAddress(actor: Actor, slug: string, typed: string, version: number): Promise<SiteResult<{ slug?: string }>> {
  const no = denied(actor)
  if (no) return no
  const next = typed.trim()
  const result = await db.transaction(async (tx): Promise<SiteResult<{ slug?: string }>> => {
    // Shared with the categories: two people cannot take the same address.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('catalogue.categories'))`)
    const row = await lockCollection(tx, slug)
    if (!row?.picked) return refused(GONE_MESSAGE)
    const conflict = await conflictFor(tx, row, version, actor)
    if (conflict) return conflict
    if (next === row.slug) return slugProblem(SAME)
    const problem = categoryAddressProblem(next, 'men', (await takenAddresses(tx)).filter((taken) => taken !== row.slug))
    if (problem) return slugProblem(problem)
    const moved = await moveAddress(tx, actor, { from: `/men/${row.slug}`, to: `/men/${next}` }, true)
    await tx.update(collections).set({ slug: next, version: row.version + 1, updatedAt: new Date(), updatedBy: actor.id }).where(eq(collections.id, row.id))
    await recordAction(tx, actor, 'collection.address_changed', 'collection', moved.to, { id: row.id, name: row.name, from: moved.from, to: moved.to })
    return { ok: true, version: row.version + 1, slug: next, message: movedMessage(moved) }
  })
  if (result.ok) expireAddresses()
  return result
}

/** Gives a fabric's page another address. Needs content.edit. */
export async function changeFabricAddress(actor: Actor, id: number, typed: string, version: number): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return no
  const slug = typed.trim()
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('catalogue.fabrics'))`)
    const [row] = await tx.select().from(fabrics).where(eq(fabrics.id, id)).for('update')
    if (!row) return refused(GONE_MESSAGE)
    const conflict = await conflictFor(tx, row, version, actor)
    if (conflict) return conflict
    if (slug === row.slug) return slugProblem(SAME)
    const others = await tx.select({ slug: fabrics.slug }).from(fabrics).where(ne(fabrics.id, id))
    const problem = fabricAddressProblem(slug, others.map((other) => other.slug))
    if (problem) return slugProblem(problem)
    const moved = await moveAddress(tx, actor, { from: `/fabrics/${row.slug}`, to: `/fabrics/${slug}` }, true)
    await tx.update(fabrics).set({ slug, version: row.version + 1, updatedAt: new Date(), updatedBy: actor.id }).where(eq(fabrics.id, id))
    await recordAction(tx, actor, 'fabric.address_changed', 'fabric', slug, { id, name: row.name, from: moved.from, to: moved.to })
    return { ok: true, version: row.version + 1, message: movedMessage(moved) }
  })
  if (result.ok) expireAddresses()
  return result
}

/** The addresses one had before that send visitors to it, for a history kept by address (a fabric's, a collection's). */
export async function previousAddresses(path: string): Promise<string[]> {
  const rows = await db.select({ path: oldAddresses.path }).from(oldAddresses).where(and(eq(oldAddresses.target, path), eq(oldAddresses.reason, 'moved')))
  return rows.map((row) => row.path)
}

/* ───────────────────────── Old addresses ───────────────────────── */

export interface OldAddress {
  path: string
  target: string
  /** What the target is called ("Delivery"), when it is something of the shop's. */
  name: string | null
  reason: 'moved' | 'added'
  at: Date
  by: string | null
  /** Whether it sends visitors on now; `paged`: the address has a page of its own in the shop, which is shown instead; `closed`: where it leads is not in the shop. */
  state: 'open' | 'paged' | 'closed'
}

/** The addresses that send visitors to another page, newest first. */
export async function listOldAddresses(choices: readonly LinkChoice[]): Promise<OldAddress[]> {
  const rows = (await oldAddressRows()).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || a.path.localeCompare(b.path))
  const [names, leading, open] = await Promise.all([staffNames(rows.map((row) => row.createdBy)), readOldAddresses(null), readOpenAddresses(null)])
  return rows.map((row) => ({
    path: row.path,
    target: row.target,
    name: choices.find((choice) => choice.href === pagePath(row.target))?.name ?? null,
    reason: row.reason,
    at: row.createdAt,
    by: row.createdBy ? (names.get(row.createdBy) ?? null) : null,
    state: leading.has(row.path) ? 'open' : open.has(row.path) ? 'paged' : 'closed',
  }))
}

/** Sends an address with no page to a page of the shop (a short address for a poster, an archived product's). Needs content.edit. */
export async function addOldAddress(actor: Actor, input: { from: string; to: string }): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return no
  const fieldErrors: Record<string, string> = {}
  const from = oldAddressFrom(input.from, siteUrl())
  const [open, choices] = await Promise.all([readOpenAddresses(null), linkChoices()])
  if (!from.ok) fieldErrors.from = from.message
  else if (['/men', '/women', '/products'].includes(from.path)) fieldErrors.from = 'The shop uses this address itself. Please choose another.'
  else if (open.has(from.path) && !(await oldAddressRows()).some((row) => row.path === from.path)) fieldErrors.from = `${from.path} is a page in the shop. Unpublish or archive it first, or choose another address.`
  const to = input.to.trim()
  const index = siteIndexOf(choices)
  if (!to) fieldErrors['to.href'] = 'Choose the page that visitors are sent to.'
  else if (!to.startsWith('/') || (!isKnownSitePath(to, index) && !waitingAt(to, index))) fieldErrors['to.href'] = PAGES_ONLY
  else if (from.ok && pagePath(to) === from.path) fieldErrors['to.href'] = 'Choose a different page from the old address.'
  if (Object.keys(fieldErrors).length || !from.ok) return { ok: false, message: 'Please check the highlighted fields.', fieldErrors }
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const added = await tx.insert(oldAddresses).values({ path: from.path, target: to, reason: 'added', createdBy: actor.id }).onConflictDoNothing().returning({ path: oldAddresses.path })
    if (!added.length) return { ok: false, message: 'Please check the highlighted field.', fieldErrors: { from: `${from.path} is already in the list. Remove it first to send it to another page.` } }
    await recordAction(tx, actor, 'address.added', 'address', from.path, { to })
    return { ok: true, version: 1, message: `Visitors who open ${from.path} are now sent to ${to}.` }
  })
  if (result.ok) expireAddresses()
  return result
}

/** Takes an old address off the list: it shows Page not found again. Needs content.edit. */
export async function removeOldAddress(actor: Actor, path: string): Promise<SiteResult> {
  const no = denied(actor)
  if (no) return no
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const [row] = await tx.delete(oldAddresses).where(eq(oldAddresses.path, path)).returning()
    if (!row) return refused('This address is no longer in the list. Please reload the page.')
    await recordAction(tx, actor, 'address.removed', 'address', path, { to: row.target })
    return { ok: true, version: 1, message: `${path} no longer sends visitors to another page.` }
  })
  if (result.ok) expireAddresses()
  return result
}

/** An earlier version's words with the addresses that have changed since, so that restoring it brings back no link to an old one but in a text without room for the new address. */
export async function withAddressesNow(schema: z.ZodType, snapshot: unknown): Promise<unknown> {
  const moved = await db.select({ from: oldAddresses.path, to: oldAddresses.target }).from(oldAddresses).where(eq(oldAddresses.reason, 'moved'))
  if (!moved.length) return snapshot
  const choices = await linkChoices()
  // An address another page has taken since is that page's.
  const moves = moved.filter((move) => !choices.some((choice) => choice.href === move.from))
  return changedWithinChecks(schema, snapshot, (value, stays) => withAddressesMoved(value, moves, stays)).value
}
