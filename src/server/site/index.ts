import 'server-only'

import { and, desc, eq, inArray, ne, or, sql } from 'drizzle-orm'
import { cacheLife, cacheTag } from 'next/cache'
import { pageFor, pageOnShop, pageStrings, plainText, storyFor, storyOnShop, type OffShop } from '@/content/text'
import type { ContentPage, ContentSection, JournalStory, OfferedKey } from '@/content/types'
import { toContentPage, toJournalStory, type PageDocument } from '@/lib/site/content'
import { announcementLeading, menusLeading, wordingLeading } from '@/lib/site/catalogue'
import { CATEGORIES_TAG, documentDefinition, documentTag, MEDIA_TAG, PAGES_TAG, pageTag, SETTINGS_TAG, SIDES_TAG, STORIES_TAG, storyTag, type DocumentKey, type DocumentValue } from '@/lib/site/documents'
import { marksOffered, offeredMethods } from '@/lib/pay-methods'
import { factValues, homeStateBeside, settingsWithFacts, wordsOnShop, type FactValues } from '@/lib/site/facts'
import { announcementChangesAt, announcementDue } from '@/lib/site/announcement'
import { lifeUntil } from '@/lib/site/schedule'
import { packingFor } from '@/lib/return-terms'
import type { AnnouncementWords, MenusSettings, SiteSettings } from '@/lib/site/settings'
import { leadsSomewhere } from '@/lib/site/links'
import { isStorySideOpen, linkIsOpen, scopeOf, type ShopScope } from '@/lib/sides'
import { istDay } from '@/lib/dates'
import { shopRules, type ShopRules } from '@/lib/shop-rules'
import type { MessageSettings } from '@/lib/site/messages'
import { SIZE_GUIDE_PAGE, withChartsInUse, type SizeCharts } from '@/lib/site/size-charts'
import type { SizeSystem } from '@/lib/sizes'
import { db } from '../db/client'
import { categories, media, productImages, products } from '../db/schema'
import { readCollectionSlugs } from '../listing-paths'
import { categoryShown } from '../off-shop'
import { readOpenAddresses } from '../open-addresses'
import { contentLife } from './rows'
import { getSidesChanges } from './sides'
import { readPageDates, readPublishedPages, readPublishedStories, readStoredDocument, readStoredSettings } from './stored'

/*
 * The site's content as the shop reads it (CONTENT.md, Principle 3): cached with 'use cache' and
 * tagged, so pages that use it stay in the static shell, and every change made in the office
 * expires the right tags at once (src/server/admin/site). Values are what is published, checked
 * against their schemas (what fails in one falls back to the starting content, ./stored.ts), with their
 * facts ({{returnDays}}) filled in from the live settings, and WhatsApp and doorstep pickup left out
 * while they are not offered (src/lib/site/facts.ts wordsOnShop).
 *
 * Tags (src/lib/site/documents.ts):
 *   SETTINGS_TAG 'site:settings'      every settings group, and so every fact; also on every read that fills in facts
 *   documentTag(key) 'site:doc:<key>' one document ('site:doc:settings.announcement', 'site:doc:home.women'…)
 *   PAGES_TAG 'site:pages', pageTag(href) 'site:page:/help/returns'
 *   STORIES_TAG 'site:stories', storyTag(slug) 'site:story:<slug>'
 *   MEDIA_TAG 'site:media'            the photographs library
 *
 * Each is kept for hours, and no longer than the next draft with a "Publish on" time (contentLife in
 * ./rows.ts), so scheduled changes appear by themselves.
 */

/**
 * Every setting the shop reads (store details, contact, policies, delivery, announcement, menus,
 * standard wording, appearance, sides), with the facts in the announcement, menus and wording filled in, and without the links
 * to what is not on the shop now (a hidden collection, a product, page or story not published, a
 * fabric taken off): they come back with it. The footer's payment marks are those
 * of the ways to pay that are on.
 */
export async function getSettings(): Promise<SiteSettings> {
  'use cache'
  await contentLife()
  cacheTag(SETTINGS_TAG, CATEGORIES_TAG, PAGES_TAG, STORIES_TAG, 'catalog')
  return settingsOnShop(await readStoredSettings())
}

/** Menus that are not on the shop (a draft, an earlier version) as the shop would show them now: for the office's preview. */
export async function menusOnShop(menus: MenusSettings): Promise<MenusSettings> {
  return (await settingsOnShop({ ...(await readStoredSettings()), menus })).menus
}

async function settingsOnShop(stored: SiteSettings): Promise<SiteSettings> {
  const open = await readOpenAddresses(scopeOf(stored.sides).closed)
  const resolved = settingsWithFacts(stored)
  // The footer's payment marks follow the ways to pay that are on (Settings, Policies).
  const { footer } = resolved.menus
  const menus = { ...resolved.menus, footer: { ...footer, ...marksOffered(footer, offeredMethods(stored.policies)) } }
  return { ...resolved, menus: menusLeading(menus, open), announcement: announcementLeading(resolved.announcement, open), words: wordingLeading(resolved.words, open) }
}

/** The announcement the shop shows now: its words, and whether checkout shows them too. */
export interface AnnouncementShown extends AnnouncementWords {
  checkout: boolean
}

/**
 * The announcement to show now: the one for certain days on its days, else the usual one, or null
 * when neither is due (one that is about WhatsApp alone has no words while the shop does not offer
 * it, and is passed over). Kept no longer than those days allow, so the header of every page changes
 * by itself when the first day begins and the last one ends.
 */
export async function getAnnouncement(): Promise<AnnouncementShown | null> {
  'use cache'
  cacheTag(SETTINGS_TAG, CATEGORIES_TAG, PAGES_TAG, STORIES_TAG, 'catalog')
  await contentLife()
  const { announcement } = await getSettings()
  const now = new Date()
  const changesAt = announcementChangesAt(announcement, now)
  // The shorter of the two: its own days, or a menu or page waiting for its time.
  if (changesAt) cacheLife(lifeUntil(changesAt, now))
  const due = announcementDue(announcement, now)
  if (!due) return null
  const { text, shortText, link } = due === 'days' ? announcement.days : announcement
  return { text, shortText, link, checkout: announcement.checkout }
}

/**
 * The rules the shop's sums and promises follow (delivery, the payment limits, the seller's GST
 * state), from the live settings: pass them to src/lib/delivery and pricing.
 */
export async function getShopRules(): Promise<ShopRules> {
  return shopRules(await getSettings())
}

/** Every fact's value (src/lib/site/facts.ts), from the live settings. */
export async function getFacts(): Promise<FactValues> {
  'use cache'
  await contentLife()
  cacheTag(SETTINGS_TAG)
  return factValues(await readStoredSettings())
}

/** A document as published, with its facts filled in: `getDocument('home.women')`, `getDocument('collections')`. */
export async function getDocument<K extends DocumentKey>(key: K): Promise<DocumentValue<K>> {
  'use cache'
  await contentLife()
  cacheTag(documentTag(key), SETTINGS_TAG)
  const value = await readStoredDocument(key)
  const { facts } = documentDefinition(key)
  if (!facts || typeof facts === 'function') return value
  return wordsOnShop(value, await readStoredSettings())
}

/** What the owner has changed of the shop's messages (Messages, Wording; src/lib/site/messages.ts). */
export async function getMessageSettings(): Promise<MessageSettings> {
  return getDocument('messages')
}

/** The size charts (Catalogue, Size guide): the size guide page and drawer. */
export async function getSizeCharts(): Promise<SizeCharts> {
  return getDocument('size-charts')
}

/*
 * Pages and stories are shown as the shop sells now (src/lib/sides.ts, spec/SIDES.md §12): parts
 * whose "Show this when the shop sells" leaves out the state are left out and one-side wording
 * replaces the words; what is off the shop with a side or a hidden category (STITCHFORD.md §4.6)
 * is left out of both. The state comes from settings.sides, so these reads carry SETTINGS_TAG
 * already; the categories shown come with CATEGORIES_TAG.
 */
async function publishedPages(): Promise<ContentPage[]> {
  'use cache'
  await contentLife()
  cacheTag(PAGES_TAG, STORIES_TAG, SETTINGS_TAG, SIDES_TAG, CATEGORIES_TAG, documentTag('size-charts'), 'catalog')
  const [rows, shown] = await Promise.all([readPublishedPages(), readShownPage()])
  // A page about WhatsApp has no title while the shop does not offer it: it is off the shop until it does.
  return rows.map((row) => shown(row, row.document)).filter((page) => page.title)
}

/** A written page's words that are not on the shop (a draft, an earlier version) as the shop would show them now: for the office's preview. */
export async function pageAsShown(row: PageAddress, document: PageDocument): Promise<ContentPage> {
  return (await readShownPage())(row, document)
}

/**
 * What each page with a "Last updated" date says now, as the shop shows it, by the page's id: read
 * before and after a change in the office (src/server/admin/site/page-dates.ts), without 'use cache'.
 */
export async function wordsOfDatedPages(): Promise<Map<number, string>> {
  const [rows, shown] = await Promise.all([readPublishedPages(), readShownPage()])
  const words = new Map<number, string>()
  for (const row of rows) {
    if (!row.id || !row.document.updated) continue
    // Without the marks of links: one that comes or goes with the page it opens leaves the words as they were.
    words.set(row.id, pageStrings(shown(row, row.document)).map(plainText).join('\n'))
  }
  return words
}

type PageAddress = Parameters<typeof toContentPage>[0] & { id?: number }

/** Reads what the pages follow (the settings, what is off the shop, the size charts, the days kept for them), and answers how the shop shows a page's stored words. */
async function readShownPage(): Promise<(row: PageAddress, document: PageDocument) => ContentPage> {
  const [settings, sides, dates, charts, systems] = await Promise.all([readStoredSettings(), getSidesChanges(), readPageDates(), readStoredDocument('size-charts'), systemsOnShop()])
  const facts = factValues(settings)
  const scope = scopeOf(settings.sides)
  const off = await offShop(scope, settings)
  const sidesChanged = sides.changedAt ? istDay(sides.changedAt) : undefined
  return (row, document) => {
    const written = toContentPage(row, wordsOnShop(document, settings, facts))
    const page = withLatestDate(pageOnShop(pageFor(written, scope.state), off), [row.id ? dates[row.id] : undefined, SIDE_DATED_PAGES.has(row.href) ? sidesChanged : undefined])
    return page.href === SIZE_GUIDE_PAGE ? { ...page, blocks: withChartsInUse(page.blocks, written.blocks, charts, systems) } : page
  }
}

/** The size systems of the products on the shop, whose charts the size guide page shows. */
async function systemsOnShop(): Promise<SizeSystem[]> {
  const rows = await db.selectDistinct({ system: products.sizeSystem }).from(products).where(and(eq(products.status, 'active'), categoryShown))
  return rows.map((row) => row.system)
}

/**
 * What is off the shop, for the written pages and stories (SIDES.md §11.2, §12.5; STITCHFORD.md
 * §4.6): the products of a side that is off and of the categories hidden in Catalogue, Categories,
 * with their own photographs; the links and buttons to addresses that do not answer now (a link's
 * words stay); and the parts that show only with a hidden category, with something Settings has turned
 * off (a way to pay, the delivery code, Notify me, exchanges, doorstep pickup), with items sold on
 * other return terms when there are none, or with a home state that lies wholly in the express cities.
 * Read inside the cached reads of the pages and stories, which carry every tag it
 * follows, and by the office's previews, so a draft reads as the shop would show it.
 */
export async function offShop(scope: ShopScope, { policies, delivery, contact }: Pick<SiteSettings, 'policies' | 'delivery' | 'contact'>): Promise<OffShop> {
  const closedSide = scope.closed
  const [openPaths, shownCategories, hiddenRows, limited] = await Promise.all([
    readOpenAddresses(closedSide),
    readCollectionSlugs(),
    db
      .select({ id: products.id, slug: products.slug })
      .from(products)
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(and(eq(products.status, 'active'), closedSide ? or(eq(products.side, closedSide), eq(categories.hidden, true)) : eq(categories.hidden, true))),
    // Items that are not returned like the others (src/lib/return-terms.ts): the rule for all Sale items, said whether or not a sale is on, or an item's own.
    policies.saleReturns !== 'policy'
      ? [true]
      : db
          .select({ id: products.id })
          .from(products)
          .innerJoin(categories, eq(categories.id, products.categoryId))
          .where(
            and(
              eq(products.status, 'active'),
              eq(categories.hidden, false),
              closedSide ? ne(products.side, closedSide) : undefined,
              or(sql`${products.details} @> '{"noReturns":true}'`, sql`${products.details} @> '{"exchangeOnly":true}'`),
            ),
          )
          .limit(1),
  ])
  const photos = hiddenRows.length ? await db.select({ src: productImages.src }).from(productImages).where(inArray(productImages.productId, hiddenRows.map((r) => r.id))) : []
  const offProducts = new Set(hiddenRows.map((r) => r.slug))
  const open = new Set(scope.open.flatMap((side) => shownCategories[side]))
  const offered: OfferedKey[] = [
    ...offeredMethods(policies),
    ...(delivery.deliveryCode === 'none' ? [] : (['deliveryCode'] as const)),
    ...(policies.notifyOn ? (['notify'] as const) : []),
    ...(policies.reviewsOn ? (['reviews'] as const) : []),
    ...(delivery.notServed.length ? (['limitedArea'] as const) : []),
    ...(homeStateBeside({ contact, delivery }) ? (['homeState'] as const) : []),
    ...(policies.exchangesOn ? (['exchanges'] as const) : []),
    ...(policies.returnFee > 0 ? (['returnFee'] as const) : []),
    ...(limited.length ? (['returnLimits'] as const) : []),
    policies.returnsBy === 'pickup' ? 'pickup' : 'customerSends',
    ...(packingFor(policies, policies.returnsBy) ? (['packing'] as const) : []),
  ]
  return {
    categoryShown: (slug) => open.has(slug),
    isOffered: (key) => offered.includes(key),
    products: offProducts,
    photographs: new Set(photos.map((p) => p.src)),
    linkIsOpen: (href) => leadsSomewhere(href, openPaths) && linkIsOpen(href, scope),
  }
}

/** The pages that say what the shop keeps about a visitor, whose words follow the sides open (SIDES.md §12.4). */
const SIDE_DATED_PAGES = new Set(['/legal/privacy', '/legal/cookies'])

/** "Last updated" on a page that has a date: the latest of its own and of the days its words changed without its being edited. */
function withLatestDate(page: ContentPage, changed: readonly (string | undefined)[]): ContentPage {
  if (!page.updated) return page
  const updated = changed.reduce<string>((latest, day) => (day && day > latest ? day : latest), page.updated)
  return { ...page, updated: updated as ContentPage['updated'] }
}

/** A written page on the shop by its address ("/help/returns", "/about"), facts filled in and shown as the shop sells now; or null. */
export async function getPage(href: string): Promise<ContentPage | null> {
  'use cache'
  await contentLife()
  cacheTag(PAGES_TAG, pageTag(href), SETTINGS_TAG)
  return (await publishedPages()).find((page) => page.href === href) ?? null
}

/** The written pages on the shop, in each section's order; one section's when given. */
export async function listPages(section?: ContentSection): Promise<ContentPage[]> {
  const pages = await publishedPages()
  return section ? pages.filter((page) => page.section === section) : pages
}

/**
 * The journal's stories on the shop, newest first, with their reading times: the stories for both
 * sides and for the sides open (a story written for a side that is off is hidden with it, its
 * address answering the closed-side page, SIDES.md §11). `everySide` lists every published story
 * whatever the sides open: the static params' read, so a shell exists for every story's address.
 * None while the journal is off (Site, Journal, Journal page), except with `whileOff`: the previews.
 */
export async function listStories({ everySide = false, whileOff = false }: { everySide?: boolean; whileOff?: boolean } = {}): Promise<JournalStory[]> {
  'use cache'
  await contentLife()
  cacheTag(STORIES_TAG, PAGES_TAG, SETTINGS_TAG, SIDES_TAG, CATEGORIES_TAG, 'catalog')
  const [stories, settings] = await Promise.all([readPublishedStories({ whileOff }), readStoredSettings()])
  const facts = factValues(settings)
  const scope = scopeOf(settings.sides)
  const off = await offShop(scope, settings)
  // The reading time is worked out from what shows (storyFor), as the office's editor shows it.
  const all = stories.flatMap((row) => {
    const document = wordsOnShop(row.document, settings, facts)
    // As for the pages above: a story about WhatsApp waits until the shop offers it.
    return document.title ? [storyOnShop(storyFor(toJournalStory(row.slug, document, 0), scope.state), off)] : []
  })
  return everySide ? all : all.filter((story) => isStorySideOpen(story.side, scope))
}

/** A journal story on the shop by its address ("how-a-shirt-should-fit"), or null. */
export async function getStory(slug: string): Promise<JournalStory | null> {
  'use cache'
  await contentLife()
  cacheTag(STORIES_TAG, storyTag(slug), SETTINGS_TAG)
  return (await listStories()).find((story) => story.slug === slug) ?? null
}

export interface MediaItem {
  id: number
  src: string
  width: number
  height: number
  name: string
  /** The description offered when the photograph is chosen. */
  alt: string
  credit: string | null
  createdAt: Date
}

/** The photographs uploaded to the library, newest first (the built-in ones are src/data/images.json). */
export async function getMedia(): Promise<MediaItem[]> {
  'use cache'
  cacheLife('hours')
  cacheTag(MEDIA_TAG)
  const rows = await db
    .select({ id: media.id, src: media.url, width: media.width, height: media.height, name: media.name, alt: media.alt, credit: media.credit, createdAt: media.createdAt })
    .from(media)
    .orderBy(desc(media.createdAt), desc(media.id))
  return rows
}
