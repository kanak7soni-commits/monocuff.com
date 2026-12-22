import 'server-only'

import { and, desc, eq, inArray, or } from 'drizzle-orm'
import { cacheLife, cacheTag } from 'next/cache'
import { pageFor, pageOnShop, storyFor, storyOnShop, type OffShop } from '@/content/text'
import type { ContentPage, ContentSection, JournalStory, OfferedKey } from '@/content/types'
import { toContentPage, toJournalStory } from '@/lib/site/content'
import { announcementWithout, menusWithout } from '@/lib/site/catalogue'
import { CATEGORIES_TAG, documentDefinition, documentTag, MEDIA_TAG, PAGES_TAG, pageTag, SETTINGS_TAG, SIDES_TAG, STORIES_TAG, storyTag, type DocumentKey, type DocumentValue } from '@/lib/site/documents'
import { marksOffered, offeredMethods } from '@/lib/pay-methods'
import { factValues, settingsWithFacts, wordsOnShop, type FactValues } from '@/lib/site/facts'
import { announcementChangesAt, announcementLife, announcementStage } from '@/lib/site/announcement'
import type { AnnouncementSettings, SiteSettings } from '@/lib/site/settings'
import { isStorySideOpen, linkIsOpen, scopeOf, type ShopScope } from '@/lib/sides'
import { istParts } from '@/lib/dates'
import { shopRules, type ShopRules } from '@/lib/shop-rules'
import type { SizeCharts } from '@/lib/site/size-charts'
import { db } from '../db/client'
import { categories, media, productImages, products } from '../db/schema'
import { readFabricPlaces } from '../fabric-places'
import { readCollectionSlugs } from '../listing-paths'
import { readOffShopPaths } from '../off-shop'
import { getSidesChanges } from './sides'
import { readPublishedPages, readPublishedStories, readStoredDocument, readStoredSettings } from './stored'

/*
 * The site's content as the shop reads it (CONTENT.md, Principle 3): cached with 'use cache' and
 * tagged, so pages that use it stay in the static shell, and every change made in the office
 * expires the right tags at once (src/server/admin/site). Values are what is published, checked
 * against their schemas (a bad value falls back to the starting content, ./stored.ts), with their
 * facts ({{returnDays}}) filled in from the live settings, and WhatsApp left out while it is not
 * offered (src/lib/site/facts.ts wordsOnShop).
 *
 * Tags (src/lib/site/documents.ts):
 *   SETTINGS_TAG 'site:settings'      every settings group, and so every fact; also on every read that fills in facts
 *   documentTag(key) 'site:doc:<key>' one document ('site:doc:settings.announcement', 'site:doc:home.women'…)
 *   PAGES_TAG 'site:pages', pageTag(href) 'site:page:/help/returns'
 *   STORIES_TAG 'site:stories', storyTag(slug) 'site:story:<slug>'
 *   MEDIA_TAG 'site:media'            the photographs library
 */

const LIFE = 'hours'

/**
 * Every setting the shop reads (store details, contact, policies, delivery, announcement, menus,
 * appearance, sides), with the facts in the announcement and menus filled in, and without the links
 * to what is off the shop with a category hidden in Catalogue, Categories (its collection, its
 * products, its fabric): they come back when it is shown again. The footer's payment marks are those
 * of the ways to pay that are on.
 */
export async function getSettings(): Promise<SiteSettings> {
  'use cache'
  cacheLife(LIFE)
  // The catalogue too: a product published in a hidden category is off the shop with it.
  cacheTag(SETTINGS_TAG, CATEGORIES_TAG, 'catalog')
  const [stored, hidden] = await Promise.all([readStoredSettings(), readOffShopPaths()])
  const resolved = settingsWithFacts(stored)
  // The footer's payment marks follow the ways to pay that are on (Settings, Policies).
  const { footer } = resolved.menus
  const settings = { ...resolved, menus: { ...resolved.menus, footer: { ...footer, ...marksOffered(footer, offeredMethods(stored.policies)) } } }
  return hidden.size ? { ...settings, menus: menusWithout(settings.menus, hidden), announcement: announcementWithout(settings.announcement, hidden) } : settings
}

/**
 * The announcement to show now, or null: it is off, today is outside its days, or it was about
 * WhatsApp alone and the shop does not offer it (its words are then left out). Kept no longer
 * than its days allow, so the header of every page changes by itself when its first day begins and
 * its last one ends.
 */
export async function getAnnouncement(): Promise<AnnouncementSettings | null> {
  'use cache'
  cacheTag(SETTINGS_TAG, CATEGORIES_TAG, 'catalog')
  const { announcement } = await getSettings()
  const now = new Date()
  const changesAt = announcement.on ? announcementChangesAt(announcement, now) : null
  if (changesAt) cacheLife(announcementLife(changesAt, now))
  else cacheLife(LIFE)
  return announcement.on && announcement.text && announcementStage(announcement, now) === 'now' ? announcement : null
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
  cacheLife(LIFE)
  cacheTag(SETTINGS_TAG)
  return factValues(await readStoredSettings())
}

/** A document as published, with its facts filled in: `getDocument('home.women')`, `getDocument('collections')`. */
export async function getDocument<K extends DocumentKey>(key: K): Promise<DocumentValue<K>> {
  'use cache'
  cacheLife(LIFE)
  cacheTag(documentTag(key), SETTINGS_TAG)
  const value = await readStoredDocument(key)
  if (!documentDefinition(key).facts) return value
  return wordsOnShop(value, await readStoredSettings())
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
  cacheLife(LIFE)
  cacheTag(PAGES_TAG, SETTINGS_TAG, SIDES_TAG, CATEGORIES_TAG)
  const [pages, settings, sides] = await Promise.all([readPublishedPages(), readStoredSettings(), getSidesChanges()])
  const facts = factValues(settings)
  const scope = scopeOf(settings.sides)
  const off = await offShop(scope, settings)
  const sidesChanged = sides.changedAt ? isoDayInIndia(sides.changedAt) : null
  return pages.flatMap((row) => {
    const document = wordsOnShop(row.document, settings, facts)
    // A page about WhatsApp has no title while the shop does not offer it: it is off the shop until it does.
    if (!document.title) return []
    return [withSidesDate(pageOnShop(pageFor(toContentPage(row, document), scope.state), off), sidesChanged)]
  })
}

/**
 * What is off the shop, for the written pages and stories (SIDES.md §11.2, §12.5; STITCHFORD.md
 * §4.6): the products of a side that is off and of the categories hidden in Catalogue, Categories,
 * with their own photographs; the links to addresses that no longer answer (the words stay); and
 * the parts that show only with a hidden category, or with something Settings has turned off (a way
 * to pay, the delivery code, Notify me). Read inside the cached reads of the pages and stories, which
 * are tagged with the catalogue through it.
 */
async function offShop(scope: ShopScope, { policies, delivery }: Pick<SiteSettings, 'policies' | 'delivery'>): Promise<OffShop> {
  // What it hides follows the catalogue (a product moved to a category shown, a photograph added).
  cacheTag('catalog')
  const closedSide = scope.closed
  const [hiddenPaths, shownCategories, hiddenRows, stories, fabricRows] = await Promise.all([
    readOffShopPaths(),
    readCollectionSlugs(),
    db
      .select({ id: products.id, slug: products.slug })
      .from(products)
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(and(eq(products.status, 'active'), closedSide ? or(eq(products.side, closedSide), eq(categories.hidden, true)) : eq(categories.hidden, true))),
    closedSide ? readPublishedStories() : [],
    closedSide ? readFabricPlaces() : [],
  ])
  const photos = hiddenRows.length ? await db.select({ src: productImages.src }).from(productImages).where(inArray(productImages.productId, hiddenRows.map((r) => r.id))) : []
  const offProducts = new Set(hiddenRows.map((r) => r.slug))
  // Only the addresses hidden with the side or the category lose their links: its pages, its
  // products, its stories and its fabrics. A link to an archived product or a story taken off
  // reads as it always did (the office's checks see to those).
  const closedPaths = new Set([
    ...hiddenPaths,
    ...hiddenRows.map((r) => `/products/${r.slug}`),
    ...stories.filter((story) => story.document.side === closedSide).map((story) => `/journal/${story.slug}`),
    ...fabricRows.filter((fabric) => fabric.side === closedSide).map((fabric) => `/fabrics/${fabric.slug}`),
  ])
  const open = new Set(scope.open.flatMap((side) => shownCategories[side]))
  const offered: OfferedKey[] = [
    ...offeredMethods(policies),
    ...(delivery.deliveryCode === 'none' ? [] : (['deliveryCode'] as const)),
    ...(policies.notifyOn ? (['notify'] as const) : []),
    ...(delivery.notServed.length ? (['limitedArea'] as const) : []),
  ]
  return {
    categoryShown: (slug) => open.has(slug),
    isOffered: (key) => offered.includes(key),
    products: offProducts,
    photographs: new Set(photos.map((p) => p.src)),
    linkIsOpen: (href) => !closedPaths.has(href.split(/[?#]/)[0]!.replace(/\/+$/, '')) && linkIsOpen(href, scope),
  }
}

/** "2026-10-31": the calendar day in India of a moment. */
function isoDayInIndia(at: Date): string {
  const { year, month, day } = istParts(at)
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** The pages that say what the shop keeps about a visitor, whose words follow the sides open (SIDES.md §12.4). */
const SIDE_DATED_PAGES = new Set(['/legal/privacy', '/legal/cookies'])

/** "Last updated" on the privacy and cookie pages: the later of the page's own date and the day the sides last changed. */
function withSidesDate(page: ContentPage, sidesChanged: string | null): ContentPage {
  if (!sidesChanged || !SIDE_DATED_PAGES.has(page.href) || !page.updated || page.updated >= sidesChanged) return page
  return { ...page, updated: sidesChanged as ContentPage['updated'] }
}

/** A written page on the shop by its address ("/help/returns", "/about"), facts filled in and shown as the shop sells now; or null. */
export async function getPage(href: string): Promise<ContentPage | null> {
  'use cache'
  cacheLife(LIFE)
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
 */
export async function listStories({ everySide = false }: { everySide?: boolean } = {}): Promise<JournalStory[]> {
  'use cache'
  cacheLife(LIFE)
  cacheTag(STORIES_TAG, SETTINGS_TAG, SIDES_TAG, CATEGORIES_TAG)
  const [stories, settings] = await Promise.all([readPublishedStories(), readStoredSettings()])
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
  cacheLife(LIFE)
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
  cacheLife(LIFE)
  cacheTag(MEDIA_TAG)
  const rows = await db
    .select({ id: media.id, src: media.url, width: media.width, height: media.height, name: media.name, alt: media.alt, credit: media.credit, createdAt: media.createdAt })
    .from(media)
    .orderBy(desc(media.createdAt), desc(media.id))
  return rows
}
