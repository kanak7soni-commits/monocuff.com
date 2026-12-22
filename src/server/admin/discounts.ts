import 'server-only'

import { and, asc, count, desc, eq, ne, sql } from 'drizzle-orm'
import { discountState, readDiscount, type DiscountProduct, type DiscountState, type DiscountTerms } from '@/lib/admin-discounts'
import { refused, type AdminFailure } from '@/lib/admin-result'
import { discountLabel } from '@/lib/discounts'
import type { Paise } from '@/lib/money'
import { conflictMessage, GONE_MESSAGE } from '@/lib/site/versions'
import { db, type Tx } from '../db/client'
import { categories, discounts, orders, products, staff, staffActions } from '../db/schema'
import { discountOf, DISCOUNTS_TAG } from '../discounts'
import { settleSales } from '../sale-dates'
import { listActions, recordAction, type AuditEntry } from './audit'
import { can } from './permissions'
import { refusalFor } from './session'
import { expireSiteContent } from './shop-cache'
import { changedPaths, type Actor, type SiteFailure, type SiteResult } from './site/engine'

/*
 * Shop, Discounts (STITCHFORD.md §6): the codes customers enter and the offers that apply by
 * themselves. Managers and owners add, change, pause and remove them (discounts.edit); everyone in
 * the office reads them, with how often each was used and what it took off.
 *
 * Every change writes an audit entry (entity `discount`, its number) in its transaction and expires
 * DISCOUNTS_TAG, so the bag, checkout and product pages follow at once. Orders keep the discount
 * they were placed with, in words and in paise, whatever happens to it here. One that an order used
 * cannot be removed (its uses are counted from orders); it is paused instead.
 */

export interface OfficeDiscount extends DiscountTerms {
  id: number
  active: boolean
  version: number
  createdAt: Date
  updatedAt: Date
  /** What customers read: "Any 2 shirts for ₹1,799". */
  label: string
  state: DiscountState
  /** Orders that used it, not counting cancelled ones. */
  uses: number
  /** What it took off those orders. */
  given: Paise
}

const usesOf = db
  .select({ discountId: orders.discountId, uses: count().as('uses'), given: sql<number>`coalesce(sum(${orders.discount}), 0)::int`.as('given') })
  .from(orders)
  .where(and(ne(orders.status, 'cancelled'), sql`${orders.discountId} is not null`))
  .groupBy(orders.discountId)
  .as('discount_uses')

type Row = typeof discounts.$inferSelect

function office(row: Row, uses: number, given: number, now: Date): OfficeDiscount {
  const terms = termsOf(row)
  return {
    ...terms,
    id: row.id,
    active: row.active,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    label: discountLabel(terms),
    state: discountState({ ...row, uses }, now),
    uses,
    given,
  }
}

async function read(id: number | null, now: Date): Promise<OfficeDiscount[]> {
  const rows = await db
    .select({ row: discounts, uses: usesOf.uses, given: usesOf.given })
    .from(discounts)
    .leftJoin(usesOf, eq(usesOf.discountId, discounts.id))
    .where(id === null ? undefined : eq(discounts.id, id))
    .orderBy(desc(discounts.id))
  return rows.map(({ row, uses, given }) => office(row, Number(uses ?? 0), Number(given ?? 0), now))
}

/** Every code and offer, the newest first, each with its state now, its uses and what it took off. */
export function listDiscounts(now = new Date()): Promise<OfficeDiscount[]> {
  return read(null, now)
}

export interface DiscountDetail {
  discount: OfficeDiscount
  /** The latest orders that used it. */
  orders: { number: string; placedAt: Date; customer: string; discount: Paise; total: Paise; status: (typeof orders.$inferSelect)['status'] }[]
  history: AuditEntry[]
}

export async function getDiscountDetail(id: number, now = new Date()): Promise<DiscountDetail | null> {
  const [[discount], recent, history] = await Promise.all([
    read(id, now),
    db
      .select({ number: orders.number, placedAt: orders.placedAt, createdAt: orders.createdAt, address: orders.shippingAddress, discount: orders.discount, total: orders.total, status: orders.status })
      .from(orders)
      .where(eq(orders.discountId, id))
      .orderBy(desc(orders.createdAt))
      .limit(10),
    listActions({ entity: 'discount', entityId: String(id) }, { limit: 30 }),
  ])
  if (!discount) return null
  return { discount, orders: recent.map((o) => ({ number: o.number, placedAt: o.placedAt ?? o.createdAt, customer: o.address.fullName, discount: o.discount, total: o.total, status: o.status })), history }
}

export interface DiscountOptions {
  /** The categories in the shop's order, hidden ones marked. */
  categories: { id: number; name: string; hidden: boolean }[]
  /** Every product on sale now, for the example beside the form. */
  products: DiscountProduct[]
}

export async function discountOptions(): Promise<DiscountOptions> {
  await settleSales()
  const [named, sold] = await Promise.all([
    db.select({ id: categories.id, name: categories.name, hidden: categories.hidden }).from(categories).orderBy(asc(categories.sort), asc(categories.id)),
    db
      .select({ name: products.name, price: products.price, categoryId: products.categoryId, priorPrice: products.priorPrice })
      .from(products)
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(and(eq(products.status, 'active'), eq(categories.hidden, false)))
      .orderBy(asc(products.name)),
  ])
  return { categories: named, products: sold.map(({ priorPrice, ...product }) => ({ ...product, onSale: priorPrice !== null })) }
}

/* ───────────────────────── Changes ───────────────────────── */

function permitted(actor: Actor): AdminFailure | null {
  return can(actor.role, 'discounts.edit') ? null : refused(refusalFor('discounts.edit'))
}

/** The shop's cached offers: the bag, checkout and product pages read them again at once. */
function expire(): void {
  expireSiteContent([DISCOUNTS_TAG])
}

const CHECK = 'Please check the highlighted fields. The discount has not been saved.'

/** What was typed, checked: the terms, then the categories against the shop's. */
async function check(tx: Tx, input: unknown): Promise<AdminFailure | { ok: true; terms: DiscountTerms }> {
  const typed = readDiscount(input)
  if (!typed.ok) return { ok: false, message: CHECK, fieldErrors: typed.errors as Record<string, string> }
  if (typed.terms.categoryIds.length) {
    const known = new Set((await tx.select({ id: categories.id }).from(categories)).map((c) => c.id))
    if (typed.terms.categoryIds.some((id) => !known.has(id))) return { ok: false, message: CHECK, fieldErrors: { categoryIds: 'A category you chose has been removed. Please reload the page and choose again.' } }
  }
  return typed
}

/** Another discount already has the code. */
async function codeTaken(tx: Tx, code: string | null, except: number | null): Promise<AdminFailure | null> {
  if (!code) return null
  const [other] = await tx.select({ id: discounts.id }).from(discounts).where(eq(discounts.code, code))
  return other && other.id !== except ? { ok: false, message: CHECK, fieldErrors: { code: `${code} is already in use. Enter another code, or edit the existing one.` } } : null
}

const nameOf = (terms: Pick<DiscountTerms, 'code'> & { label: string }) => terms.code ?? terms.label

/** Adds a code or an offer. It applies from its start, or at once. */
export async function addDiscount(actor: Actor, input: unknown, now = new Date()): Promise<SiteResult<{ id?: number }>> {
  const denied = permitted(actor)
  if (denied) return denied
  const result = await db.transaction(async (tx): Promise<SiteResult<{ id?: number }>> => {
    // Codes are unique: two people adding the same one queue here, and the second is told.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('shop.discounts'))`)
    const checked = await check(tx, input)
    if (!checked.ok) return checked
    const { terms } = checked
    if (terms.endsAt && terms.endsAt <= now) return { ok: false, message: CHECK, fieldErrors: { endDate: 'Enter an end date in the future.' } }
    const taken = await codeTaken(tx, terms.code, null)
    if (taken) return taken
    const [row] = await tx.insert(discounts).values(terms).returning({ id: discounts.id })
    const label = discountLabel(terms)
    await recordAction(tx, actor, 'discount.created', 'discount', row!.id, { name: nameOf({ code: terms.code, label }), label })
    const when = terms.startsAt && terms.startsAt > now ? 'It applies from its start date.' : terms.kind === 'code' ? 'Customers can use it now.' : 'It now applies automatically to eligible orders.'
    return { ok: true, id: row!.id, version: 1, message: `${nameOf({ code: terms.code, label })} added. ${when}` }
  })
  if (result.ok) expire()
  return result
}

async function lock(tx: Tx, id: number): Promise<Row | null> {
  const [row] = await tx.select().from(discounts).where(eq(discounts.id, id)).for('update')
  return row ?? null
}

/** Someone saved a newer version than the form holds: who and when. */
async function conflict(tx: Tx, row: Row, version: number): Promise<SiteFailure | null> {
  if (row.version === version) return null
  const [last] = await tx
    .select({ name: staff.name })
    .from(staffActions)
    .innerJoin(staff, eq(staff.id, staffActions.staffId))
    .where(and(eq(staffActions.entity, 'discount'), eq(staffActions.entityId, String(row.id))))
    .orderBy(desc(staffActions.id))
    .limit(1)
  return { ok: false, conflict: true, message: conflictMessage(last?.name ?? null, row.updatedAt) }
}

/** What is stored, as the form's terms. */
function termsOf(row: Row): DiscountTerms {
  const { kind, code, rule, goods, minimumGoods, firstOrderOnly, includesSale, startsAt, endsAt, totalLimit, customerLimit } = row
  return { kind, code, rule, goods, minimumGoods, firstOrderOnly, totalLimit, customerLimit, categoryIds: [...row.categoryIds], includesSale, startsAt, endsAt }
}

/** Dates as text, so two sets of terms compare field by field. */
const plain = (terms: DiscountTerms): unknown => JSON.parse(JSON.stringify(terms))

/**
 * Changes a discount's terms. A code stays a code and an offer an offer. Orders already placed keep
 * what they were given; bags open now are judged again by the new terms.
 */
export async function updateDiscount(actor: Actor, id: number, input: unknown, version: number): Promise<SiteResult> {
  const denied = permitted(actor)
  if (denied) return denied
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('shop.discounts'))`)
    const row = await lock(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const clash = await conflict(tx, row, version)
    if (clash) return clash
    const checked = await check(tx, { ...(input as object), kind: row.kind })
    if (!checked.ok) return checked
    const { terms } = checked
    const taken = await codeTaken(tx, terms.code, id)
    if (taken) return taken
    const before = termsOf(row)
    const changed = changedPaths(plain(before), plain(terms))
    const label = discountLabel(terms)
    const name = nameOf({ code: terms.code, label })
    if (!changed.length) return { ok: true, version: row.version, message: 'No changes to save.' }
    await tx
      .update(discounts)
      .set({ ...terms, version: row.version + 1, updatedAt: new Date() })
      .where(eq(discounts.id, id))
    await recordAction(tx, actor, 'discount.updated', 'discount', id, { name, changed, from: discountLabel(before), to: label })
    return { ok: true, version: row.version + 1, message: `${name} saved.` }
  })
  if (result.ok) expire()
  return result
}

/** Pauses a discount, or resumes it. A paused code explains itself at checkout; a paused offer is no longer shown. */
export async function setDiscountActive(actor: Actor, id: number, active: boolean): Promise<SiteResult> {
  const denied = permitted(actor)
  if (denied) return denied
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lock(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const name = nameOf({ code: row.code, label: discountLabel(discountOf(row)) })
    if (row.active === active) return { ok: true, version: row.version, message: `${name} is already ${active ? 'active' : 'paused'}.` }
    await tx
      .update(discounts)
      .set({ active, version: row.version + 1, updatedAt: new Date() })
      .where(eq(discounts.id, id))
    await recordAction(tx, actor, active ? 'discount.resumed' : 'discount.paused', 'discount', id, { name })
    return { ok: true, version: row.version + 1, message: active ? `${name} resumed.` : `${name} paused. Orders already placed keep their discount.` }
  })
  if (result.ok) expire()
  return result
}

/** Removes a discount no order used. One that was used is paused instead, so its orders and its count stay true. */
export async function removeDiscount(actor: Actor, id: number, version: number): Promise<SiteResult> {
  const denied = permitted(actor)
  if (denied) return denied
  const result = await db.transaction(async (tx): Promise<SiteResult> => {
    const row = await lock(tx, id)
    if (!row) return refused(GONE_MESSAGE)
    const clash = await conflict(tx, row, version)
    if (clash) return clash
    const name = nameOf({ code: row.code, label: discountLabel(discountOf(row)) })
    const [used] = await tx.select({ number: orders.number }).from(orders).where(eq(orders.discountId, id)).limit(1)
    if (used) return refused(`${name} was used in order ${used.number}, so it cannot be removed. Pause it instead.`)
    await tx.delete(discounts).where(eq(discounts.id, id))
    await recordAction(tx, actor, 'discount.removed', 'discount', id, { name })
    return { ok: true, version: row.version + 1, message: `${name} removed.` }
  })
  if (result.ok) expire()
  return result
}

/** The discounts that name a category, for the category's own page and its removal. */
export async function discountsOfCategory(categoryId: number, tx: Tx | typeof db = db): Promise<{ id: number; name: string }[]> {
  const rows = await tx
    .select()
    .from(discounts)
    .where(sql`${categoryId} = any(${discounts.categoryIds})`)
    .orderBy(asc(discounts.id))
  return rows.map((row) => ({ id: row.id, name: nameOf({ code: row.code, label: discountLabel(discountOf(row)) }) }))
}
