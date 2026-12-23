import 'server-only'

import { asc, eq, sql } from 'drizzle-orm'
import { refused } from '@/lib/admin-result'
import { listed } from '@/lib/pay-methods'
import { fabricAddressProblem, fabricFields, fabricSchema, newFabricSchema, swatchAlt, type FabricValue } from '@/lib/site/catalogue'
import { checkCopy } from '@/lib/site/copy-checks'
import { factValues } from '@/lib/site/facts'
import { conflictMessage, GONE_MESSAGE } from '@/lib/site/versions'
import { db, type Tx } from '../../db/client'
import { categories, fabrics, products, type FabricOneSide } from '../../db/schema'
import { fabricsSectionShown } from '../../fabric-places'
import { readStoredSettings } from '../../site/stored'
import { recordAction } from '../audit'
import { can } from '../permissions'
import { refusalFor } from '../session'
import { expireSiteContent } from '../shop-cache'
import { changedPaths, staffNames, type Actor, type SiteFailure, type SiteResult } from './engine'
import { placesSentence, whereLinked } from './usage'

/*
 * Catalogue, Fabrics: the fabrics the shop names on product pages, /fabrics and /fabrics/<address>,
 * the menus' fabric column, search and Shop by fabric (content.edit; everyone on staff reads them).
 * A fabric's swatch is a photograph from the library, with its description; "Used for" and the
 * description may carry "Wording for one side" (spec SIDES.md §9, §12.2).
 *
 * Every change writes an audit entry (entity `fabric`, id the fabric's address) in its transaction,
 * then expires the catalogue's tag and tells the proxy to reread its editorial list (the fabric
 * pages are on it), so a new fabric's page answers 200 and a removed one's 404 at once.
 */

export interface OfficeFabric {
  id: number
  slug: string
  name: string
  inSentence: string | null
  origin: string
  /** Knitted and not woven. */
  knitted: boolean
  weight: string | null
  description: string
  usedFor: string
  searchTitle: string | null
  searchDescription: string | null
  /** Hidden from the shop by the owner. */
  hidden: boolean
  swatch: { src: string; width: number | null; height: number | null; alt: string }
  oneSide: FabricOneSide
  sort: number
  version: number
  /** Products made in it, whatever their status (one holds it back from removal). */
  products: { slug: string; name: string; status: string }[]
  /** Items on sale made in it: published, in categories shown on the shop (the count the shop shows). */
  onSale: number
  /** The hidden categories that hold all its published products, by name: it is hidden from the shop with them (STITCHFORD.md §4.6). Empty while it is on the shop. */
  hiddenWith: string[]
  /** The sides of its active items ('women', 'men', 'unisex'): a fabric only a closed side's pieces use is hidden with it (spec/SIDES.md §9). */
  activeSides: string[]
  updatedAt: Date
  updatedBy: string | null
}

/** Every fabric in its order, with the products made in it. */
export async function listOfficeFabrics(): Promise<OfficeFabric[]> {
  const [rows, made] = await Promise.all([
    db.select().from(fabrics).orderBy(asc(fabrics.sort), asc(fabrics.id)),
    db.select({ fabricId: products.fabricId, slug: products.slug, name: products.name, status: products.status, side: products.side, category: categories.name, categoryHidden: categories.hidden }).from(products).innerJoin(categories, eq(categories.id, products.categoryId)).where(sql`${products.fabricId} is not null`).orderBy(asc(products.name)),
  ])
  const names = await staffNames(rows.map((r) => r.updatedBy))
  return rows.map((row) => {
    const own = made.filter((p) => p.fabricId === row.id)
    const published = own.filter((p) => p.status === 'active')
    const shown = published.filter((p) => !p.categoryHidden)
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      inSentence: row.inSentence,
      origin: row.origin,
      knitted: row.knitted,
      weight: row.weight,
      description: row.description,
      usedFor: row.usedFor,
      searchTitle: row.searchTitle,
      searchDescription: row.searchDescription,
      hidden: row.hidden,
      swatch: { src: row.swatchImage, width: row.swatchWidth, height: row.swatchHeight, alt: swatchAlt(row) },
      oneSide: row.oneSide ?? {},
      sort: row.sort,
      version: row.version,
      products: own.map(({ slug, name, status }) => ({ slug, name, status })),
      onSale: shown.length,
      hiddenWith: shown.length ? [] : [...new Set(published.map((p) => p.category))],
      activeSides: [...new Set(published.map((p) => p.side))],
      updatedAt: row.updatedAt,
      updatedBy: row.updatedBy ? (names.get(row.updatedBy) ?? null) : null,
    }
  })
}

export async function getOfficeFabric(id: number): Promise<OfficeFabric | null> {
  return (await listOfficeFabrics()).find((f) => f.id === id) ?? null
}

/**
 * When customers will see a fabric that is off the shop with the Fabrics section, or with the
 * categories of its products, though it is not hidden itself: "when you show T-shirts, the category of
 * its products". Null when nothing else keeps it off.
 */
export function fabricWaits({ hiddenWith }: Pick<OfficeFabric, 'hiddenWith'>, section: boolean): string | null {
  const first = [
    ...(section ? [] : ['the Fabrics section in Site, Fabrics page']),
    ...(hiddenWith.length ? [`${listed(hiddenWith, 'or')}, the ${hiddenWith.length === 1 ? 'category' : 'categories'} of its products`] : []),
  ]
  return first.length ? `when you show ${first.join(', and ')}` : null
}

/** Where the products of a fabric hidden with their categories are: "T-shirts, which is hidden". */
export function hiddenCategoriesOf({ hiddenWith }: Pick<OfficeFabric, 'hiddenWith'>): string {
  return `${listed(hiddenWith, 'and')}, which ${hiddenWith.length === 1 ? 'is' : 'are'} hidden`
}

/** A fabric as its editor holds it. */
export function fabricFormValue(fabric: OfficeFabric | null): FabricValue {
  if (!fabric) return { name: '', inSentence: null, origin: '', knitted: false, weight: null, description: '', usedFor: '', searchTitle: null, searchDescription: null, swatch: { src: '', width: null, height: null, alt: '' }, oneSide: {} }
  return {
    name: fabric.name,
    inSentence: fabric.inSentence,
    origin: fabric.origin,
    knitted: fabric.knitted,
    weight: fabric.weight,
    description: fabric.description,
    usedFor: fabric.usedFor,
    searchTitle: fabric.searchTitle,
    searchDescription: fabric.searchDescription,
    swatch: fabric.swatch,
    oneSide: fabric.oneSide,
  }
}

function permitted(actor: Actor): SiteFailure | null {
  return can(actor.role, 'content.edit') ? null : refused(refusalFor('content.edit'))
}

/** After any change: the catalogue's reads (fabric pages, the menus' fabric column, search, product pages) and the proxy's editorial list. */
function expire(): void {
  expireSiteContent(['catalog'], ['editorial'])
}

/** The schema, then the words (the swatch's description, a photograph the shop can show), by field. */
async function check<S extends typeof fabricSchema | typeof newFabricSchema>(schema: S, input: unknown): Promise<SiteFailure | { ok: true; value: ReturnType<S['parse']>; notes: ReturnType<typeof checkCopy>['notes'] }> {
  const parsed = schema.safeParse(input)
  const fieldErrors: Record<string, string> = {}
  if (!parsed.success) {
    for (const issue of parsed.error.issues) fieldErrors[issue.path.map(String).join('.') || 'name'] ??= issue.message
    return { ok: false, message: Object.keys(fieldErrors).length === 1 ? 'Please check the highlighted field. Your changes have not been saved.' : `Please check the ${Object.keys(fieldErrors).length} highlighted fields. Your changes have not been saved.`, fieldErrors }
  }
  const value = parsed.data as FabricValue
  for (const field of fabricFields(value)) if (field.kind === 'text' && /[{}]/.test(field.text)) fieldErrors[field.path] = 'Curly brackets cannot be used in this field.'
  const report = checkCopy(fabricFields(value), { facts: factValues(await readStoredSettings()) })
  for (const problem of report.problems) fieldErrors[problem.path] ??= problem.message
  if (Object.keys(fieldErrors).length) {
    return { ok: false, message: Object.keys(fieldErrors).length === 1 ? 'Please check the highlighted field. Your changes have not been saved.' : `Please check the ${Object.keys(fieldErrors).length} highlighted fields. Your changes have not been saved.`, fieldErrors, notes: report.notes }
  }
  return { ok: true, value: parsed.data as ReturnType<S['parse']>, notes: report.notes }
}

/** The columns a fabric's value is stored in. */
function columns(value: FabricValue) {
  return {
    name: value.name,
    inSentence: value.inSentence,
    origin: value.origin,
    knitted: value.knitted,
    weight: value.weight,
    description: value.description,
    usedFor: value.usedFor,
    searchTitle: value.searchTitle,
    searchDescription: value.searchDescription,
    swatchImage: value.swatch.src,
    // A built-in photograph's size comes from src/data/images.json; an uploaded one's is kept here.
    swatchWidth: value.swatch.width ?? null,
    swatchHeight: value.swatch.height ?? null,
    swatchAlt: value.swatch.alt,
    oneSide: value.oneSide,
  }
}

/** Adds a fabric at its address (/fabrics/<address>, checked: the form and an address in use). Its page answers at once. */
export async function addFabric(actor: Actor, input: unknown): Promise<SiteResult<{ id?: number; path?: string }>> {
  const denied = permitted(actor)
  if (denied) return denied
  const verdict = await check(newFabricSchema, input)
  if (!verdict.ok) return verdict
  const { slug, hidden, ...value } = verdict.value
  const waits = fabricWaits({ hiddenWith: [] }, await fabricsSectionShown())
  const seen = waits ? `will appear in the shop ${waits}` : `is now visible at /fabrics/${slug}`
  const result = await db.transaction(async (tx): Promise<SiteResult<{ id?: number; path?: string }>> => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('catalogue.fabrics'))`)
    const taken = (await tx.select({ slug: fabrics.slug }).from(fabrics)).map((r) => r.slug)
    const problem = fabricAddressProblem(slug, taken)
    if (problem) return { ok: false, message: 'Please check the highlighted field. Your changes have not been saved.', fieldErrors: { slug: problem } }
    const [{ last } = { last: 0 }] = await tx.select({ last: sql<number>`coalesce(max(${fabrics.sort}), 0)::int` }).from(fabrics)
    const [row] = await tx
      .insert(fabrics)
      .values({ slug, ...columns(value), hidden, sort: last + 1, version: 1, updatedAt: new Date(), updatedBy: actor.id })
      .returning({ id: fabrics.id })
    await recordAction(tx, actor, 'fabric.created', 'fabric', slug, { name: value.name, hidden })
    return { ok: true, version: 1, id: row!.id, path: `/fabrics/${slug}`, notes: verdict.notes, message: hidden ? `${value.name} added. The fabric is hidden until you show it.` : `${value.name} added. Its page ${seen}.` }
  })
  if (result.ok) expire()
  return result
}

async function lockFabric(tx: Tx, id: number) {
  const [row] = await tx.select().from(fabrics).where(eq(fabrics.id, id)).for('update')
  return row ?? null
}

async function conflict(tx: Tx, row: { version: number; updatedAt: Date; updatedBy: string | null }, version: number): Promise<SiteFailure | null> {
  if (row.version === version) return null
  const name = row.updatedBy ? ((await staffNames([row.updatedBy], tx)).get(row.updatedBy) ?? null) : null
  return { ok: false, conflict: true, message: conflictMessage(name, row.updatedAt) }
}

/** What of a fabric its products state in words of their own (their fabric line and Fabric details). */
const STATED_BY_PRODUCTS = ['name', 'origin', 'weight'] as const

/** After one of those changed: its products keep what they say, so staff are asked to check them. */
function productsToCheck(n: number): string {
  if (!n) return ''
  return n === 1
    ? ' The product in this fabric states its own fabric line and fabric details, so please check it.'
    : ` Each product states its own fabric line and fabric details, so please check the ${n} products in this fabric.`
}

/**
 * Saves a fabric's words and swatch (its address stays). The shop follows at once, except for what its
 * products say of the fabric themselves: `productsToCheck` is how many there are when that may be out of date.
 */
export async function updateFabric(actor: Actor, id: number, input: unknown, version: number): Promise<SiteResult<{ productsToCheck?: number }>> {
  const denied = permitted(actor)
  if (denied) return denied
  const verdict = await check(fabricSchema, input)
  if (!verdict.ok) return verdict
  const value = verdict.value
  const result = await db.transaction(async (tx): Promise<SiteResult<{ productsToCheck?: number }>> => {
    const row = await lockFabric(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const clash = await conflict(tx, row, version)
    if (clash) return clash
    const before = columns({ ...row, swatch: { src: row.swatchImage, width: row.swatchWidth, height: row.swatchHeight, alt: swatchAlt(row) }, oneSide: row.oneSide ?? {} })
    const next = columns(value)
    // What each word read before and reads now, for the History and its Restore (./word-history.ts).
    const changed = Object.fromEntries(
      (Object.keys(next) as (keyof typeof next)[]).flatMap((key) => (changedPaths({ [key]: before[key] }, { [key]: next[key] }).length ? [[key, { from: before[key], to: next[key] }]] : [])),
    )
    if (!Object.keys(changed).length) return { ok: true, version: row.version, notes: verdict.notes, message: 'No changes to save.' }
    await tx.update(fabrics).set({ ...next, version: row.version + 1, updatedAt: new Date(), updatedBy: actor.id }).where(eq(fabrics.id, id))
    await recordAction(tx, actor, 'fabric.updated', 'fabric', row.slug, { name: value.name, changed })
    const toCheck = STATED_BY_PRODUCTS.some((key) => key in changed) ? await tx.$count(products, eq(products.fabricId, id)) : 0
    return { ok: true, version: row.version + 1, notes: verdict.notes, message: `${value.name} saved.${productsToCheck(toCheck)}`, ...(toCheck ? { productsToCheck: toCheck } : {}) }
  })
  if (result.ok) expire()
  return result
}

/** Shows a fabric on the shop, or takes its page, its swatch and every link to it off. Its products stay, and still name it. */
export async function setFabricHidden(actor: Actor, id: number, hidden: boolean): Promise<SiteResult> {
  const denied = permitted(actor)
  if (denied) return denied
  const [fabric, section] = await Promise.all([getOfficeFabric(id), fabricsSectionShown()])
  if (!fabric) return refused(GONE_MESSAGE)
  const waits = fabricWaits(fabric, section)
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockFabric(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    if (row.hidden === hidden) return { ok: true, version: row.version, message: hidden ? `${row.name} is already hidden.` : `${row.name} is already visible.` }
    await tx.update(fabrics).set({ hidden, updatedAt: new Date(), updatedBy: actor.id }).where(eq(fabrics.id, id))
    await recordAction(tx, actor, hidden ? 'fabric.hidden' : 'fabric.shown', 'fabric', row.slug, { name: row.name })
    return {
      ok: true,
      version: row.version,
      message: hidden
        ? `${row.name} hidden from the shop. Its page and its links are no longer visible to customers.`
        : waits
          ? `${row.name} will appear in the shop ${waits}.`
          : `${row.name} shown in the shop at /fabrics/${row.slug}, with its links.`,
    }
  })
  if (result.ok) expire()
  return result
}

/** Moves a fabric one place up or down (the order of /fabrics, Shop by fabric and the menus' fabric column). */
export async function moveFabric(actor: Actor, id: number, direction: 'up' | 'down'): Promise<SiteResult> {
  const denied = permitted(actor)
  if (denied) return denied
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('catalogue.fabrics'))`)
    const list = await tx.select({ id: fabrics.id, sort: fabrics.sort, name: fabrics.name, slug: fabrics.slug, version: fabrics.version }).from(fabrics).orderBy(asc(fabrics.sort), asc(fabrics.id))
    const at = list.findIndex((f) => f.id === id)
    if (at < 0) return refused(GONE_MESSAGE)
    const row = list[at]!
    const to = direction === 'up' ? at - 1 : at + 1
    if (to < 0 || to >= list.length) return { ok: true, version: row.version, message: `${row.name} is already ${direction === 'up' ? 'first' : 'last'}.` }
    const order = [...list]
    order.splice(at, 1)
    order.splice(to, 0, row)
    for (const [index, fabric] of order.entries()) {
      if (fabric.sort !== index) await tx.update(fabrics).set({ sort: index }).where(eq(fabrics.id, fabric.id))
    }
    await recordAction(tx, actor, 'fabric.moved', 'fabric', row.slug, { name: row.name, from: at + 1, to: to + 1 })
    return { ok: true, version: row.version, message: `${row.name} moved to position ${to + 1} of ${list.length}.` }
  })
  if (result.ok) expire()
  return result
}

/**
 * Removes a fabric no product is made in (draft and archived products count: each keeps its
 * fabric), no category gives its new products, and nothing in the site's words links to. Its swatch
 * stays in the library. Asked first.
 */
export async function removeFabric(actor: Actor, id: number, version: number): Promise<SiteResult> {
  const denied = permitted(actor)
  if (denied) return denied
  const [current] = await db.select().from(fabrics).where(eq(fabrics.id, id))
  if (!current) return refused(GONE_MESSAGE)
  const links = await whereLinked(`/fabrics/${current.slug}`)
  if (links.length) return refused(`${current.name} cannot be removed while ${placesSentence(links)} ${links.length === 1 ? 'links' : 'link'} to it. Change ${links.length === 1 ? 'that link' : 'those links'} first.`)

  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lockFabric(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const clash = await conflict(tx, row, version)
    if (clash) return clash
    const made = await tx.select({ name: products.name }).from(products).where(eq(products.fabricId, id)).orderBy(asc(products.name))
    if (made.length) {
      const names = made.slice(0, 3).map((p) => p.name)
      const more = made.length > 3 ? ` and ${made.length - 3} more` : ''
      return refused(`${row.name} cannot be removed while ${made.length === 1 ? '1 product uses' : `${made.length} products use`} it: ${names.join(', ')}${more}. Choose another fabric for ${made.length === 1 ? 'it' : 'them'} in Products first.`)
    }
    const starts = await tx.select({ name: categories.name }).from(categories).where(sql`${categories.newProduct}->>'fabricId' = ${String(id)}`).orderBy(asc(categories.name))
    if (starts.length) {
      return refused(`${row.name} cannot be removed while new products in ${placesSentence(starts.map((c) => ({ label: c.name, officeHref: '/admin/categories' })))} start with it. Choose another fabric under New products in ${starts.length === 1 ? 'that category' : 'those categories'} first.`)
    }
    await tx.delete(fabrics).where(eq(fabrics.id, id))
    await recordAction(tx, actor, 'fabric.removed', 'fabric', row.slug, { name: row.name })
    return { ok: true, version: row.version + 1, message: `${row.name} removed. Its page at /fabrics/${row.slug} is no longer available.` }
  })
  if (result.ok) expire()
  return result
}
