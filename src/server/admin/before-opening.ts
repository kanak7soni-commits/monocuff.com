import 'server-only'

import { isDeepStrictEqual } from 'node:util'
import { and, count, eq, gt, inArray, isNull, or } from 'drizzle-orm'
import { STARTING_AUTHOR } from '@/content/journal'
import { refused, type AdminFailure, type AdminResult } from '@/lib/admin-result'
import { isOpeningKey, leftToDo, openingItem, openingLines, sampleValues, type Confirmation, type Confirmations, type OpeningFacts, type OpeningKey, type OpeningLine } from '@/lib/before-opening'
import { discountLabel } from '@/lib/discounts'
import { photographStorage } from '@/lib/hosting'
import { isIllustration } from '@/lib/images'
import { siteUrl } from '@/lib/metadata'
import { contactToForm } from '@/lib/site/settings-forms'
import { startingSettings } from '@/lib/site/starting-settings'
import { sellableWhere } from '../catalog'
import { PRODUCTS } from '../data/catalogue'
import { SAMPLE_STAFF, STARTING_CODE, STARTING_OFFER } from '../data/samples'
import { db } from '../db/client'
import { discounts, openingChecks, productImages, products, staff, staffRecoveryCodes } from '../db/schema'
import { env, isTestMessages, isTestPayments } from '../env'
import { getSettings } from '../site'
import { editedProducts } from '../site/edited-products'
import { getShopScope } from '../site/sides'
import { readPublishedStories } from '../site/stored'
import { recordAction } from './audit'
import { can } from './permissions'
import type { Actor } from './refunds'
import { sampleData } from './sample-data'
import { refusalFor } from './session'
import { builtInPicturesInUse } from './site/media'
import { transact } from './tx'

/*
 * Before you open: the list at the top of Overview of what to do before the first order
 * (src/lib/before-opening.ts has its lines and their words). Here is what the shop knows of each, what
 * people have confirmed by hand, and hiding the list. Managers and owners see it; whoever can do a
 * line's work can confirm it; owners hide the list, and show it again from Settings.
 */

/** Its row in `opening_checks` is there while the list is hidden from Overview. */
const LIST = 'list'
/** What the office's log says an entry is about (./audit-subjects.ts). */
const ENTITY_ID = 'opening'

async function kept(): Promise<{ confirmed: Confirmations; hidden: Confirmation | null }> {
  const rows = await db.select({ key: openingChecks.key, by: staff.name, at: openingChecks.createdAt }).from(openingChecks).innerJoin(staff, eq(staff.id, openingChecks.staffId))
  const byKey = new Map(rows.map(({ key, by, at }) => [key, { by, at }]))
  return { confirmed: Object.fromEntries([...byKey].filter(([key]) => isOpeningKey(key))), hidden: byKey.get(LIST) ?? null }
}

/** The list for Overview; null once nothing is left to do, and while an owner has hidden it. */
export async function openingList(): Promise<OpeningLine[] | null> {
  const { confirmed, hidden } = await kept()
  if (hidden) return null
  const lines = openingLines(await openingFacts(confirmed))
  return leftToDo(lines) ? lines : null
}

/** For Settings: how much is left to do, and who hid the list from Overview. */
export async function openingStatus(): Promise<{ left: number; hidden: Confirmation | null }> {
  const { confirmed, hidden } = await kept()
  return { left: leftToDo(openingLines(await openingFacts(confirmed))), hidden }
}

/** For Settings, Contact and legal: the values its fields started with, by field, that nobody has confirmed as their own. */
export async function sampleContactValues(): Promise<Record<string, string>> {
  return sampleValues(contactToForm(startingSettings.contact), (await kept()).confirmed)
}

/* ───────────────────────── What the shop knows ───────────────────────── */

async function openingFacts(confirmed: Confirmations): Promise<OpeningFacts> {
  const [settings, starting, samples, sampleStaff, inShop, sitePictures, stories, secondWayIn] = await Promise.all([
    getSettings(),
    startingDiscounts(new Date()),
    sampleData(),
    db.select({ email: staff.email }).from(staff).where(and(staff.active, inArray(staff.email, SAMPLE_STAFF.map((member) => member.email)))).orderBy(staff.createdAt, staff.email),
    catalogueFacts(),
    builtInPicturesInUse(),
    readPublishedStories(),
    canRecover(),
  ])
  const address = new URL(siteUrl())
  return {
    contact: contactToForm(settings.contact),
    starting: contactToForm(startingSettings.contact),
    ...starting,
    samples,
    sampleStaff: sampleStaff.map((member) => member.email),
    ...inShop,
    sitePictures,
    nameOnSharePicture: settings.store.name === startingSettings.store.name ? null : startingSettings.store.name,
    ownSharePicture: Boolean(settings.store.sharePicture),
    signedStories: stories.filter((story) => story.document.author === STARTING_AUTHOR).length,
    startingAuthor: STARTING_AUTHOR,
    photographStorage: photographStorage(),
    emailsConnected: !isTestMessages,
    paymentsLive: !isTestPayments,
    address: address.host,
    ownDomain: address.protocol === 'https:' && address.hostname !== 'localhost' && !address.hostname.endsWith('.vercel.app'),
    taskScheduled: Boolean(env.CRON_SECRET),
    secondWayIn,
    confirmed,
  }
}

/** The offer and the code the shop started with, while they are switched on as they came. */
async function startingDiscounts(now: Date): Promise<Pick<OpeningFacts, 'offer' | 'code'>> {
  const inUse = await db
    .select()
    .from(discounts)
    .where(and(discounts.active, or(isNull(discounts.endsAt), gt(discounts.endsAt, now))))
  const offer = inUse.find((row) => row.kind === 'offer' && isDeepStrictEqual(row.rule, STARTING_OFFER.rule))
  const code = inUse.find((row) => row.code === STARTING_CODE.code && isDeepStrictEqual(row.rule, STARTING_CODE.rule))
  return { offer: offer ? discountLabel(offer) : null, code: code?.code ?? null }
}

/** What customers see of the catalogue, and how much of it is the starting one. */
async function catalogueFacts(): Promise<Pick<OpeningFacts, 'productsInShop' | 'productsPublished' | 'productDrafts' | 'startingProducts' | 'illustrated' | 'startingSales'>> {
  const scope = await getShopScope()
  const [inShop, all, pictures, edited] = await Promise.all([
    db.select({ id: products.id, name: products.name, slug: products.slug, reducedSince: products.reducedSince, createdAt: products.createdAt }).from(products).where(sellableWhere(scope)).orderBy(products.sort, products.id),
    db.select({ status: products.status, n: count() }).from(products).groupBy(products.status),
    db.selectDistinct({ productId: productImages.productId, src: productImages.src }).from(productImages),
    editedProducts(db),
  ])
  const starting = new Set(PRODUCTS.map((product) => product.slug))
  const illustrated = new Set(pictures.filter((picture) => isIllustration(picture.src)).map((picture) => picture.productId))
  const countOf = (status: (typeof all)[number]['status']) => all.find((row) => row.status === status)?.n ?? 0
  return {
    productsInShop: inShop.length,
    productsPublished: countOf('active'),
    productDrafts: countOf('draft'),
    startingProducts: inShop.filter((product) => starting.has(product.slug) && !edited.has(product.id)).length,
    illustrated: inShop.filter((product) => illustrated.has(product.id)).length,
    // A reduction that began before the product was in this shop is the one it was loaded with (scripts/seed.ts).
    startingSales: inShop.filter((product) => product.reducedSince && product.reducedSince < product.createdAt).map(({ name, slug }) => ({ name, slug })),
  }
}

/** Whether an owner who forgets their password can still get in: another owner resets it, or a recovery code does. */
export async function canRecover(): Promise<boolean> {
  const activeOwner = and(staff.active, eq(staff.role, 'owner'))
  const [owners, codes] = await Promise.all([
    db.select({ id: staff.id }).from(staff).where(activeOwner).limit(2),
    db.select({ staffId: staffRecoveryCodes.staffId }).from(staffRecoveryCodes).innerJoin(staff, eq(staff.id, staffRecoveryCodes.staffId)).where(and(activeOwner, isNull(staffRecoveryCodes.usedAt))).limit(1),
  ])
  return owners.length > 1 || codes.length > 0
}

/* ───────────────────────── Confirming by hand, and hiding ───────────────────────── */

/** The line somebody confirms or takes back, or why they cannot. */
function lineFor(actor: Actor, raw: unknown): { ok: true; key: OpeningKey } | AdminFailure {
  if (!isOpeningKey(raw) || !openingItem(raw).confirm) return refused('This is no longer on the list. Please reload the page.')
  const { permission } = openingItem(raw)
  return can(actor.role, permission) ? { ok: true, key: raw } : refused(refusalFor(permission))
}

/** Somebody has checked a line, or says that the starting value is the right one: kept with their name and the time. */
export async function confirmOpening(actor: Actor, rawKey: unknown): Promise<AdminResult> {
  const line = lineFor(actor, rawKey)
  if (!line.ok) return line
  return transact(async (tx): Promise<AdminResult> => {
    const added = await tx.insert(openingChecks).values({ key: line.key, staffId: actor.id }).onConflictDoNothing().returning({ key: openingChecks.key })
    if (added.length) await recordAction(tx, actor, 'site.opening_confirmed', 'site', ENTITY_ID, { line: line.key })
    return { ok: true, message: `${openingItem(line.key).title} confirmed.` }
  })
}

export async function reopenOpening(actor: Actor, rawKey: unknown): Promise<AdminResult> {
  const line = lineFor(actor, rawKey)
  if (!line.ok) return line
  return transact(async (tx): Promise<AdminResult> => {
    const gone = await tx.delete(openingChecks).where(eq(openingChecks.key, line.key)).returning({ key: openingChecks.key })
    if (gone.length) await recordAction(tx, actor, 'site.opening_reopened', 'site', ENTITY_ID, { line: line.key })
    return { ok: true, message: `${openingItem(line.key).title} is on the list again.` }
  })
}

/** Takes the list off Overview for everyone, whatever is left on it. */
export async function hideOpening(actor: Actor): Promise<AdminResult> {
  if (!can(actor.role, 'settings.edit')) return refused(refusalFor('settings.edit'))
  return transact(async (tx): Promise<AdminResult> => {
    const added = await tx.insert(openingChecks).values({ key: LIST, staffId: actor.id }).onConflictDoNothing().returning({ key: openingChecks.key })
    if (added.length) await recordAction(tx, actor, 'site.opening_hidden', 'site', ENTITY_ID)
    return { ok: true, message: 'The list is hidden. You can show it again in Settings.' }
  })
}

export async function showOpening(actor: Actor): Promise<AdminResult> {
  if (!can(actor.role, 'settings.edit')) return refused(refusalFor('settings.edit'))
  return transact(async (tx): Promise<AdminResult> => {
    const gone = await tx.delete(openingChecks).where(eq(openingChecks.key, LIST)).returning({ key: openingChecks.key })
    if (gone.length) await recordAction(tx, actor, 'site.opening_shown', 'site', ENTITY_ID)
    return { ok: true, message: 'The list is on Overview again.' }
  })
}
