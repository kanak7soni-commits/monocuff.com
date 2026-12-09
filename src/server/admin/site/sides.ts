import 'server-only'

import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { storyFor, pageFor, storyWithoutClosedSide, pageWithoutClosedSide, pageStrings, storyStrings, plainText, linksIn, type ClosedSide } from '@/content/text'
import type { ContentPage, JournalStory } from '@/content/types'
import { refused } from '@/lib/admin-result'
import { KEEP_ONE_SIDE, sidesConflictMessage, type SideFacts, type SideImpact, type SidesChange, type Unisex, type WorthReading } from '@/lib/admin-sides'
import { toContentPage, toJournalStory, type HomeDocument } from '@/lib/site/content'
import { factValues, resolveFacts } from '@/lib/site/facts'
import { fabricWording } from '@/lib/site/catalogue'
import { homeKey, primaryLink, secondaryLink, shownPicks, GIFTS_SHOWN, type ShownAddresses } from '@/lib/site/home'
import { sidesSettingsSchema, storeWording, type SidesSettings, type SiteSettings } from '@/lib/site/settings'
import { isSideOpen, linkIsOpen, otherSide, scopeOf, sideName, sidesWith, type ShopScope, type Side } from '@/lib/sides'
import { worthReadingAgain, type ScanItem } from '@/lib/sides-scan'
import { SPECIAL_COLLECTIONS } from '@/lib/listing'
import { notifyBackInStock } from '../../back-in-stock'
import { db, type Tx } from '../../db/client'
import {
  cartLines,
  categories,
  contentPages,
  fabrics,
  journalStories,
  notifyRequests,
  orderLines,
  orders,
  productColours,
  productImages,
  products,
  returns,
  siteDocuments,
  staff as staffTable,
  staffActions,
  variants,
  wishlistItems,
} from '../../db/schema'
import { SIDE_ACTIONS } from '../../site/sides'
import { checked, readPublishedPages, readPublishedStories, readStoredDocument, readStoredSettings } from '../../site/stored'
import { startingDocument } from '../../site/starting-content'
import { recordAction } from '../audit'
import { can } from '../permissions'
import { refusalFor } from '../session'
import { expireForSides } from '../shop-cache'
import { addRevision, staffNames, type Actor } from './engine'

/*
 * Catalogue, Women and Men (/admin/sides; spec/SIDES.md §18.1, §20): the screen's facts, the
 * numbers each dialog reads when it opens (`sideImpact`), "Worth reading again"
 * (`worthReadingFor`), and the change itself (`setSideOpen`): owners only, one transaction (the
 * setting and its version, the audit entry with the numbers agreed to, and on turning on the
 * waiting Notify me requests answered), then every cache tag and path list the sides touch expired
 * at once. Everything here reads the database at request time (the office is never cached).
 */

/** The audit entity and id of the setting (§20.6). */
const ENTITY = 'site' as const
const ENTITY_ID = 'settings.sides'

/** Order statuses that are on their way to the customer (placed, not delivered or cancelled). */
const OPEN_ORDER = ['confirmed', 'packed', 'shipped', 'out_for_delivery'] as const
/** Return statuses still being handled. */
const OPEN_RETURN = ['requested', 'pickup_scheduled', 'picked_up', 'received'] as const

/* ───────────────────────── Reading the setting ───────────────────────── */

/** The setting as stored now, with its version (1 when never saved). */
export async function readSides(): Promise<{ sides: SidesSettings; scope: ShopScope; version: number }> {
  const [row] = await db.select({ published: siteDocuments.published, version: siteDocuments.version }).from(siteDocuments).where(eq(siteDocuments.key, ENTITY_ID))
  const sides = checked(sidesSettingsSchema, row?.published, () => ({ women: true, men: true }), ENTITY_ID)
  return { sides, scope: scopeOf(sides), version: row?.version ?? 1 }
}

/** Every change of the sides, newest first, with who made it and the note they left. */
export async function sidesHistory(limit = 50): Promise<SidesChange[]> {
  const rows = await db
    .select({ action: staffActions.action, detail: staffActions.detail, at: staffActions.createdAt, by: staffTable.name })
    .from(staffActions)
    .innerJoin(staffTable, eq(staffTable.id, staffActions.staffId))
    .where(and(eq(staffActions.entity, ENTITY), eq(staffActions.entityId, ENTITY_ID), inArray(staffActions.action, [...SIDE_ACTIONS])))
    .orderBy(desc(staffActions.createdAt), desc(staffActions.id))
    .limit(Math.min(Math.max(limit, 1), 200))
  return rows.flatMap((row): SidesChange[] => {
    const side = row.detail.side
    if (side !== 'women' && side !== 'men') return []
    const note = typeof row.detail.note === 'string' && row.detail.note.trim() ? row.detail.note.trim() : null
    return [{ side, open: row.action === 'sides.turned_on', at: row.at, by: row.by, note }]
  })
}

/* ───────────────────────── Counting ───────────────────────── */

const num = (value: unknown) => Number(value ?? 0)

async function productNames(side: Side | 'unisex'): Promise<string[]> {
  const rows = await db.select({ name: products.name }).from(products).where(and(eq(products.side, side), eq(products.status, 'active'))).orderBy(asc(products.sort), asc(products.id))
  return rows.map((r) => r.name)
}

/** Orders placed (paid or cash on delivery) holding a side's pieces, and how many are on their way. */
async function orderCounts(side: Side): Promise<{ placed: number; open: number }> {
  const [row] = (await db.execute(sql`
    select count(distinct o.id)::int as placed,
           count(distinct o.id) filter (where o.status in (${sql.join(OPEN_ORDER.map((s) => sql`${s}`), sql`, `)}))::int as open
    from ${orders} o join ${orderLines} l on l.order_id = o.id join ${products} p on p.id = l.product_id
    where p.side = ${side} and o.status <> 'pending_payment'
  `)) as unknown as [{ placed: number; open: number }]
  return { placed: num(row?.placed), open: num(row?.open) }
}

/** The bags, wishlists and Notify me requests holding a side's pieces on sale (active), whatever the sides open. */
async function waitingFor(side: Side): Promise<{ bags: number; wishlists: number; notify: number }> {
  const [bags, wishlists, notify] = await Promise.all([
    db
      .select({ n: sql<number>`count(distinct ${cartLines.cartId})::int` })
      .from(cartLines)
      .innerJoin(variants, eq(variants.id, cartLines.variantId))
      .innerJoin(products, eq(products.id, variants.productId))
      .where(and(eq(products.side, side), eq(products.status, 'active'))),
    db
      .select({ n: sql<number>`count(distinct coalesce(${wishlistItems.userId}::text, ${wishlistItems.sessionId}))::int` })
      .from(wishlistItems)
      .innerJoin(products, eq(products.id, wishlistItems.productId))
      .where(and(eq(products.side, side), eq(products.status, 'active'))),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(notifyRequests)
      .innerJoin(variants, eq(variants.id, notifyRequests.variantId))
      .innerJoin(products, eq(products.id, variants.productId))
      .where(and(eq(products.side, side), eq(products.status, 'active'), sql`${notifyRequests.notifiedAt} is null`)),
  ])
  return { bags: num(bags[0]?.n), wishlists: num(wishlists[0]?.n), notify: num(notify[0]?.n) }
}

async function storyCount(side: Side): Promise<number> {
  const stories = await readPublishedStories()
  return stories.filter((story) => story.document.side === side).length
}

/** What each side's row says (§20.2). */
export async function sideFacts(side: Side, scope: ShopScope, offSince: Date | null): Promise<SideFacts> {
  const [own, cats, stories, orderNumbers, waiting] = await Promise.all([
    productNames(side),
    db.select({ n: sql<number>`count(*)::int` }).from(categories).where(eq(categories.side, side)),
    storyCount(side),
    orderCounts(side),
    waitingFor(side),
  ])
  return {
    side,
    open: scope.open.includes(side),
    products: own.length,
    categories: num(cats[0]?.n),
    stories,
    ordersPlaced: orderNumbers.placed,
    ordersOpen: orderNumbers.open,
    waiting,
    offSince: scope.open.includes(side) ? null : offSince,
  }
}

/** The screen: the setting, both rows, the unisex pieces, the history. */
export async function loadSidesScreen(): Promise<{ scope: ShopScope; version: number; rows: SideFacts[]; unisex: Unisex; history: SidesChange[] }> {
  const [{ scope, version }, history, unisex] = await Promise.all([readSides(), sidesHistory(), productNames('unisex')])
  const offSince = (side: Side) => history.find((h) => h.side === side && !h.open)?.at ?? null
  const rows = await Promise.all((['women', 'men'] as const).map((side) => sideFacts(side, scope, offSince(side))))
  return { scope, version, rows, unisex: { names: unisex }, history }
}

/**
 * The numbers the dialog for turning `side` off or on reads when it opens (§20.3, §20.4), as the
 * database holds them now. Every count is of what is kept: nothing is deleted either way.
 */
export async function sideImpact(side: Side, now = new Date()): Promise<SideImpact> {
  const open = otherSide(side)
  const [own, unisex, shownCategories, stories, fabricRows, thenSells, openCategories, waiting, unpaidRow, openOrders, openReturns, toSend, history] = await Promise.all([
    productNames(side),
    productNames('unisex'),
    db.select({ n: sql<number>`count(*)::int` }).from(categories).where(and(eq(categories.side, side), eq(categories.hidden, false))),
    storyCount(side),
    db
      .select({ name: fabrics.name, sides: sql<string[]>`coalesce((select array_agg(distinct p.side::text) from ${products} p where p.fabric_id = ${fabrics}.${sql.identifier('id')} and p.status = 'active'), '{}')` })
      .from(fabrics)
      .orderBy(asc(fabrics.sort), asc(fabrics.id)),
    db.select({ n: sql<number>`count(*)::int` }).from(products).where(and(eq(products.side, open), eq(products.status, 'active'))),
    db
      .select({
        n: sql<number>`count(*) filter (where (select count(*) from ${products} p join ${categories} c2 on c2.id = p.category_id where c2.slug = ${categories}.${sql.identifier('slug')} and p.status = 'active' and (p.side = ${open} or p.side = 'unisex')) > 0)::int`,
      })
      .from(categories)
      .where(and(eq(categories.side, open), eq(categories.hidden, false))),
    waitingFor(side),
    db.execute(sql`
      select count(distinct o.id)::int as n, max(o.payment_due_by) as until
      from ${orders} o join ${orderLines} l on l.order_id = o.id join ${products} p on p.id = l.product_id
      where p.side = ${side} and o.status = 'pending_payment' and o.payment_due_by > ${now.toISOString()}::timestamptz
    `) as unknown as Promise<[{ n: number; until: Date | string | null }]>,
    orderCounts(side),
    db.execute(sql`
      select count(distinct r.id)::int as n
      from ${returns} r join ${orderLines} l on l.order_id = r.order_id join ${products} p on p.id = l.product_id
      where p.side = ${side} and r.status in (${sql.join(OPEN_RETURN.map((s) => sql`${s}`), sql`, `)})
    `) as unknown as Promise<[{ n: number }]>,
    db.execute(sql`
      select count(*)::int as n from (
        select distinct r.variant_id, lower(r.contact)
        from ${notifyRequests} r join ${variants} v on v.id = r.variant_id join ${products} p on p.id = v.product_id
        where p.side = ${side} and p.status = 'active' and v.stock > 0 and r.notified_at is null
      ) waiting
    `) as unknown as Promise<[{ n: number }]>,
    sidesHistory(10),
  ])
  const unpaid = unpaidRow[0]
  return {
    side,
    collections: num(shownCategories[0]?.n) + SPECIAL_COLLECTIONS.length,
    stories,
    products: own,
    unisex,
    fabrics: fabricRows.filter((row) => row.sides.length === 1 && row.sides[0] === side).map((row) => row.name),
    thenSells: { own: num(thenSells[0]?.n), unisex: unisex.length, categoriesWithItems: num(openCategories[0]?.n) },
    bags: waiting.bags,
    wishlists: waiting.wishlists,
    unpaid: { count: num(unpaid?.n), until: unpaid?.until ? new Date(unpaid.until) : null },
    openOrders: openOrders.open,
    returns: num(openReturns[0]?.n),
    notifyWaiting: waiting.notify,
    notifyToSend: num(toSend[0]?.n),
    offSince: history.find((h) => h.side === side && !h.open)?.at ?? null,
  }
}

/* ───────────────────────── Worth reading again (§20.3) ───────────────────────── */

/** A copy of a page or story without its one-side versions (they are resolved already), so the scan reads only what shows. */
function withoutVersions<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (key, v) => (/OneSide$|^oneSide$/.test(key) ? undefined : v))) as T
}

/** The links of running text in a page or story (inline `[words](address)` and buttons). */
function textLinks(strings: readonly string[]): { label: string; href: string }[] {
  return strings.flatMap((s) => linksIn(s).map((l) => ({ label: l.text, href: l.href })))
}

/**
 * What the owner may want to read again before turning `side` off: everything that still shows
 * once it is off, resolved in that state (facts with the new sides, conditions and one-side wording
 * applied), scanned by src/lib/sides-scan.ts.
 */
export async function worthReadingFor(side: Side): Promise<WorthReading[]> {
  const openSide = otherSide(side)
  const settings = await readStoredSettings()
  const newSides = sidesWith(scopeOf(settings.sides), side, false)
  const scope = scopeOf(newSides)
  const newSettings: SiteSettings = { ...settings, sides: newSides }
  const facts = factValues(newSettings)

  const [hiddenRows, openRows, pageRows, storyRows, pageIds, storyIds, fabricRows, catRows, home, bands, collections] = await Promise.all([
    db.select({ id: products.id, slug: products.slug, name: products.name }).from(products).where(and(eq(products.side, side), eq(products.status, 'active'))),
    db.select({ slug: products.slug, side: products.side, status: products.status }).from(products),
    readPublishedPages(),
    readPublishedStories(),
    db.select({ id: contentPages.id, href: contentPages.href }).from(contentPages),
    db.select({ id: journalStories.id, slug: journalStories.slug }).from(journalStories),
    db
      .select({
        id: fabrics.id,
        slug: fabrics.slug,
        name: fabrics.name,
        origin: fabrics.origin,
        weight: fabrics.weight,
        description: fabrics.description,
        swatchImage: fabrics.swatchImage,
        usedFor: fabrics.usedFor,
        oneSide: fabrics.oneSide,
        sides: sql<string[]>`coalesce((select array_agg(distinct p.side::text) from ${products} p where p.fabric_id = ${fabrics}.${sql.identifier('id')} and p.status = 'active'), '{}')`,
      })
      .from(fabrics),
    db.select({ side: categories.side, slug: categories.slug, name: categories.name, hidden: categories.hidden }).from(categories).orderBy(asc(categories.sort), asc(categories.id)),
    readStoredDocument(homeKey(openSide)),
    readStoredDocument('home.bands'),
    readStoredDocument('collections'),
  ])
  const photos = hiddenRows.length ? await db.select({ src: productImages.src, productId: productImages.productId }).from(productImages).where(inArray(productImages.productId, hiddenRows.map((r) => r.id))) : []
  const nameOfPhoto = new Map(photos.map((p) => [p.src, hiddenRows.find((r) => r.id === p.productId)!.name]))
  const hiddenSlugs = new Set(hiddenRows.map((r) => r.slug))
  const hiddenStories = new Set(storyRows.filter((s) => s.document.side === side).map((s) => s.slug))
  const hiddenFabrics = fabricRows.filter((f) => f.sides.length === 1 && f.sides[0] === side)
  const sellable = new Set(openRows.filter((r) => r.status === 'active' && isSideOpen(r.side, scope)).map((r) => r.slug))
  const shownStorySlugs = new Set(storyRows.filter((s) => !hiddenStories.has(s.slug)).map((s) => s.slug))
  const open = (href: string) => linkIsOpen(href, scope, { products: sellable, stories: shownStorySlugs, hiddenFabrics: new Set(hiddenFabrics.map((f) => f.slug)) })
  const closed: ClosedSide = { products: hiddenSlugs, photographs: new Set(photos.map((p) => p.src)), linkIsOpen: open }
  const pageId = new Map(pageIds.map((p) => [p.href, p.id]))
  const storyId = new Map(storyIds.map((s) => [s.slug, s.id]))

  const items: ScanItem[] = []

  // Written pages, resolved as the shop will show them.
  for (const row of pageRows) {
    const page: ContentPage = pageFor(toContentPage(row, resolveFacts(row.document, facts)), scope.state)
    const hiddenPhotos = page.blocks.flatMap((b) => (b.type === 'image' ? [b.src] : b.type === 'gallery' ? b.images.map((i) => i.src) : [])).filter((src) => nameOfPhoto.has(src))
    const hiddenProducts = page.blocks.flatMap((b) => (b.type === 'product' && hiddenSlugs.has(b.slug) ? [hiddenRows.find((r) => r.slug === b.slug)!.name] : []))
    const shown = withoutVersions(pageWithoutClosedSide(page, closed))
    const strings = pageStrings(withoutVersions(page))
    items.push({
      where: page.title,
      href: pageId.has(page.href) ? `/admin/site/pages/${pageId.get(page.href)}` : '/admin/site/pages',
      texts: pageStrings(shown).map(plainText),
      labels: [],
      links: [...textLinks(strings), ...(page.actions ?? []).map((a) => ({ label: a.label, href: a.href }))],
      page: { hiddenPhotos: hiddenPhotos.map((src) => nameOfPhoto.get(src)!), hiddenProducts },
    })
  }

  // Stories still shown: for both sides, or for the side that stays open.
  for (const row of storyRows) {
    if (hiddenStories.has(row.slug)) continue
    const story: JournalStory = storyFor(toJournalStory(row.slug, resolveFacts(row.document, facts), 0), scope.state)
    const figures = [...story.blocks.flatMap((b) => (b.type === 'image' ? [b.src] : b.type === 'gallery' ? b.images.map((i) => i.src) : []))]
    const hiddenPhotos = figures.filter((src) => nameOfPhoto.has(src)).map((src) => nameOfPhoto.get(src)!)
    const hiddenProducts = story.blocks.flatMap((b) => (b.type === 'product' && hiddenSlugs.has(b.slug) ? [hiddenRows.find((r) => r.slug === b.slug)!.name] : []))
    const shopTheStory = story.productSlugs.filter((slug) => sellable.has(slug))
    const shown = withoutVersions(storyWithoutClosedSide(story, closed))
    items.push({
      // "Wool that lasts", not its whole title with the line after the colon.
      where: story.title.split(':')[0]!.trim(),
      href: storyId.has(story.slug) ? `/admin/site/journal/${storyId.get(story.slug)}` : '/admin/site/journal',
      texts: storyStrings(shown).map(plainText),
      labels: [],
      links: textLinks(storyStrings(withoutVersions(story))),
      story: {
        hiddenPhotos,
        hiddenProducts,
        readNextHidden: hiddenStories.has(story.readNext),
        shopTheStoryEmpty: story.productSlugs.length > 0 && shopTheStory.length === 0,
      },
    })
  }

  // The open side's home page and the bands it shares.
  const homeDoc = resolveFacts(home, facts) as HomeDocument
  const bandsDoc = resolveFacts(bands, facts)
  const addresses: ShownAddresses = {
    products: sellable,
    stories: shownStorySlugs,
    collections: new Set(catRows.filter((c) => c.side === openSide && !c.hidden).map((c) => `/${openSide}/${c.slug}`).concat(SPECIAL_COLLECTIONS.map((s) => `/${openSide}/${s}`))),
    sides: scope.open,
  }
  const standIns: string[] = []
  const primary = primaryLink(homeDoc.primary, openSide, addresses)
  if (primary.standIn) standIns.push(`its button “${homeDoc.primary.label}” leads to a page that will be hidden, so “Shop new in” shows instead.`)
  const secondaryShown = secondaryLink(homeDoc.secondary, homeDoc.secondaryOneSide, scope, addresses)
  if (!secondaryShown) standIns.push(`its second link “${homeDoc.secondary.label}” leads to a page that will be hidden, so the button stands alone.`)
  if (!sellable.has(homeDoc.categoryFeature.slug) && hiddenSlugs.has(homeDoc.categoryFeature.slug)) {
    standIns.push(`the photograph beside Shop by category shows ${hiddenRows.find((r) => r.slug === homeDoc.categoryFeature.slug)!.name.replace(/^The /, 'the ')}; the newest piece of the first category will show instead.`)
  }
  if (homeDoc.look.length && shownPicks(homeDoc.look, sellable).length === 0 && homeDoc.look.some((s) => hiddenSlugs.has(s))) standIns.push('no piece of the look stays on sale, so the caption stands alone.')
  if (homeDoc.gifts.length && shownPicks(homeDoc.gifts, sellable, GIFTS_SHOWN).length === 0 && homeDoc.gifts.some((s) => hiddenSlugs.has(s))) standIns.push('no gift stays on sale, so the gifts band shows the gift card beside its heading.')
  const heroWords = [homeDoc.hero.alt, homeDoc.heroTitle ?? '']
  items.push({
    where: `The ${sideName(openSide).toLowerCase()}’s home page`.replace('women’s', 'women’s').replace(/^The women’s/, 'The women’s'),
    href: `/admin/site/home/${openSide}`,
    texts: [...heroWords, oneSideIntro(homeDoc, scope)],
    labels: [],
    links: [...(secondaryShown ? [secondaryShown] : []), ...textLinks([oneSideIntro(homeDoc, scope)])],
    standIns,
  })
  void bandsDoc

  // Menus, footer and announcement (links and labels).
  const menus = resolveFacts(settings.menus, facts)
  items.push({
    where: 'Menus and footer',
    href: '/admin/site/menus',
    texts: [],
    labels: [...menus.nav[openSide].map((i) => i.label), ...menus.services.map((i) => i.label), ...menus.menuLinks.map((i) => i.label), ...menus.footer.columns.flatMap((c) => c.links.map((l) => l.label))],
    links: [...menus.nav[openSide], ...menus.services, ...menus.menuLinks, ...menus.footer.columns.flatMap((c) => c.links)].map((l) => ({ label: l.label, href: l.href })),
  })
  const announcement = resolveFacts(settings.announcement, facts)
  if (announcement.on) {
    items.push({
      where: 'Announcement',
      href: '/admin/site/announcement',
      texts: [announcement.text, announcement.shortText],
      labels: announcement.link ? [announcement.link.label] : [],
      links: announcement.link ? [{ label: announcement.link.label, href: announcement.link.href }] : [],
    })
  }

  // The open side's collection introductions.
  const words = resolveFacts(collections, facts)
  for (const [key, text] of Object.entries(words.introductions)) {
    if (!key.startsWith(`${openSide}/`)) continue
    const slug = key.split('/')[1]!
    items.push({ where: `The introduction of ${openSide}/${slug}`, href: `/admin/site/collections/${openSide}/${slug}`, texts: [plainText(text)], labels: [], links: textLinks([text]) })
  }

  // The store's description, as search engines and link previews will show it.
  items.push({ where: 'Store details', href: '/admin/settings/store', texts: [storeWording(newSettings).description, storeWording(newSettings).title], labels: [], links: [] })

  // The fabrics that stay, in the wording for the new state.
  for (const fabric of fabricRows) {
    if (hiddenFabrics.includes(fabric)) continue
    const worded = fabricWording({ ...fabric, count: 0 }, scope.state)
    items.push({ where: `The fabric ${fabric.name}`, href: `/admin/fabrics/${fabric.id}`, texts: [worded.usedFor ?? '', worded.description], labels: [], links: textLinks([worded.description]) })
  }

  // The open side's categories with nothing on sale once the side is off.
  const openCategories = catRows.filter((c) => c.side === openSide && !c.hidden)
  const counts = await db
    .select({ slug: categories.slug, n: sql<number>`count(${products.id})::int` })
    .from(categories)
    .leftJoin(products, and(eq(products.categoryId, categories.id), eq(products.status, 'active')))
    .groupBy(categories.slug)
  const itemsIn = new Map<string, number>()
  for (const row of counts) itemsIn.set(row.slug, (itemsIn.get(row.slug) ?? 0) + num(row.n))
  // A category's collection holds the open side's pieces and the unisex ones of the same address.
  const onSaleIn = new Map<string, number>()
  const rowsBySlug = await db
    .select({ slug: categories.slug, side: products.side })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(eq(products.status, 'active'))
  for (const row of rowsBySlug) if (row.side === openSide || row.side === 'unisex') onSaleIn.set(row.slug, (onSaleIn.get(row.slug) ?? 0) + 1)
  const emptyCategories = openCategories.filter((c) => !onSaleIn.get(c.slug)).map((c) => c.name)

  // A hidden fabric's name that is also a colour still on sale (loden) is not odd in running text.
  const colourRows = await db
    .select({ name: productColours.name, side: products.side, status: products.status })
    .from(productColours)
    .innerJoin(products, eq(products.id, productColours.productId))
  const coloursOnSale = new Set(colourRows.filter((c) => c.status === 'active' && isSideOpen(c.side, scope)).map((c) => c.name.toLowerCase()))

  return worthReadingAgain(items, {
    closed: side,
    productNames: hiddenRows.map((r) => r.name),
    fabricNames: hiddenFabrics.map((f) => f.name).filter((name) => !coloursOnSale.has(name.toLowerCase())),
    closedCategoryNames: catRows.filter((c) => c.side === side).map((c) => c.name),
    openCategoryNames: openCategories.map((c) => c.name),
    linkIsOpen: open,
    emptyCategories,
    shownCategories: openCategories.length,
  })
}

function oneSideIntro(home: HomeDocument, scope: ShopScope): string {
  const versions = home.introOneSide as { women?: string; men?: string } | undefined
  const version = scope.only ? versions?.[scope.only] : undefined
  return version || home.intro
}

/* ───────────────────────── The change (§18.1) ───────────────────────── */

export interface SidesChangeInput {
  side: Side
  open: boolean
  /** The version the form was opened at. */
  version: number
  note?: string | null
}

export type SidesResult =
  | { ok: true; message: string; state: ShopScope['state']; counts: Record<string, number> }
  | { ok: false; message: string; conflict?: true; fieldErrors?: Record<string, string> }

/** The longest note kept with a change. */
export const NOTE_MAX = 280

/**
 * Turns a side on or off (owners only): refused when it would leave no side open, when the form
 * is older than the setting, or when it changes nothing. In one transaction: the setting and its
 * version, the revision, the audit entry with the numbers at commit time; on turning on, the
 * waiting Notify me requests for that side's sizes in stock are answered (one message per customer
 * and size). Then every tag and path list the sides touch is expired at once.
 */
export async function setSideOpen(actor: Actor, input: SidesChangeInput): Promise<SidesResult> {
  if (!can(actor.role, 'settings.edit')) return refused(refusalFor('settings.edit'))
  const note = input.note?.trim() ? input.note.trim().slice(0, NOTE_MAX) : null
  // The numbers the owner agreed to, read before the change (the dialog read the same).
  const impact = await sideImpact(input.side)

  const result = await db.transaction(async (tx): Promise<SidesResult> => {
    const row = await lockSides(tx)
    if (row.version !== input.version) {
      const names = row.updatedBy ? await staffNames([row.updatedBy], tx) : new Map<string, string>()
      return { ok: false, conflict: true, message: sidesConflictMessage(row.updatedBy ? (names.get(row.updatedBy) ?? null) : null, row.updatedAt) }
    }
    const current = checked(sidesSettingsSchema, row.published, () => ({ women: true, men: true }), ENTITY_ID)
    if (current[input.side] === input.open) {
      return refused(input.open ? `${sideName(input.side)} is already on.` : `${sideName(input.side)} is already off.`)
    }
    const next: SidesSettings = { ...current, [input.side]: input.open }
    const parsed = sidesSettingsSchema.safeParse(next)
    if (!parsed.success) return refused(KEEP_ONE_SIDE)
    const scope = scopeOf(parsed.data)
    const version = row.version + 1
    const now = new Date()
    await tx
      .update(siteDocuments)
      .set({ published: parsed.data, draft: null, version, updatedAt: now, updatedBy: actor.id, publishedAt: now, publishedBy: actor.id })
      .where(eq(siteDocuments.key, ENTITY_ID))
    await addRevision(tx, { kind: 'document', ref: ENTITY_ID, version, snapshot: parsed.data, state: 'published', staffId: actor.id, note })
    // Turning on answers the waiting requests of that side's sizes in stock, with the change (§16).
    let notifySent = 0
    if (input.open) {
      const sizes = await tx
        .select({ id: variants.id })
        .from(variants)
        .innerJoin(products, eq(products.id, variants.productId))
        .where(and(eq(products.side, input.side), eq(products.status, 'active')))
      notifySent = await notifyBackInStock(tx, sizes.map((s) => s.id), scope)
    }
    const counts = {
      products: impact.products.length,
      collections: impact.collections,
      stories: impact.stories,
      fabrics: impact.fabrics.length,
      bags: impact.bags,
      wishlists: impact.wishlists,
      unpaidOrders: impact.unpaid.count,
      openOrders: impact.openOrders,
      returns: impact.returns,
      notifyWaiting: impact.notifyWaiting,
      notifySent,
    }
    await recordAction(tx, actor, input.open ? 'sides.turned_on' : 'sides.turned_off', ENTITY, ENTITY_ID, { side: input.side, state: scope.state, note, version, counts })
    return { ok: true, state: scope.state, counts, message: input.open ? `${sideName(input.side)} is on again.` : `${sideName(input.side)} is off.` }
  })
  if (result.ok) expireForSides()
  return result
}

/** The setting's row, created with the starting value the first time, locked for the change. */
async function lockSides(tx: Tx) {
  await tx.insert(siteDocuments).values({ key: ENTITY_ID, published: startingDocument(ENTITY_ID), version: 1 }).onConflictDoNothing()
  const [row] = await tx.select().from(siteDocuments).where(eq(siteDocuments.key, ENTITY_ID)).for('update')
  return row!
}
