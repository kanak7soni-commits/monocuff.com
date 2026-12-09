import 'server-only'

import { desc } from 'drizzle-orm'
import { cacheLife, cacheTag } from 'next/cache'
import { pageFor, pageWithoutClosedSide, storyFor, storyWithoutClosedSide, type ClosedSide } from '@/content/text'
import type { ContentPage, ContentSection, JournalStory } from '@/content/types'
import { toContentPage, toJournalStory } from '@/lib/site/content'
import { menusWithout } from '@/lib/site/catalogue'
import { CATEGORIES_TAG, documentDefinition, documentTag, MEDIA_TAG, PAGES_TAG, pageTag, SETTINGS_TAG, SIDES_TAG, STORIES_TAG, storyTag, type DocumentKey, type DocumentValue } from '@/lib/site/documents'
import { factValues, resolveFacts, settingsWithFacts, type FactValues } from '@/lib/site/facts'
import type { SiteSettings } from '@/lib/site/settings'
import { isStorySideOpen, linkIsOpen, scopeOf, type ShopScope } from '@/lib/sides'
import { istParts } from '@/lib/dates'
import { shopRules, type ShopRules } from '@/lib/shop-rules'
import type { SizeCharts } from '@/lib/site/size-charts'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { db } from '../db/client'
import { fabrics, media, productImages, products } from '../db/schema'
import { readHiddenCollectionPaths } from '../listing-paths'
import { getSidesChanges } from './sides'
import { readPublishedPages, readPublishedStories, readStoredDocument, readStoredSettings } from './stored'

/*
 * The site's content as the shop reads it (CONTENT.md, Principle 3): cached with 'use cache' and
 * tagged, so pages that use it stay in the static shell, and every change made in the office
 * expires the right tags at once (src/server/admin/site). Values are what is published, checked
 * against their schemas (a bad value falls back to the starting content, ./stored.ts), with their
 * facts ({{returnDays}}) filled in from the live settings.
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
 * appearance, sides), with the facts in the announcement and menus filled in, and the menus without
 * the links to categories hidden in Catalogue, Categories (they come back when it is shown again).
 */
export async function getSettings(): Promise<SiteSettings> {
  'use cache'
  cacheLife(LIFE)
  cacheTag(SETTINGS_TAG, CATEGORIES_TAG)
  const [stored, hidden] = await Promise.all([readStoredSettings(), readHiddenCollectionPaths()])
  const settings = settingsWithFacts(stored)
  return hidden.size ? { ...settings, menus: menusWithout(settings.menus, hidden) } : settings
}

/**
 * The rules the shop's sums and promises follow (delivery, the payment limits, EMI, the seller's GST
 * state), from the live settings: pass them to src/lib/delivery, emi and pricing.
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
  return resolveFacts(value, await getFacts())
}

/** The size charts (Catalogue, Size guide): the size guide page and drawer. */
export async function getSizeCharts(): Promise<SizeCharts> {
  return getDocument('size-charts')
}

/*
 * Pages and stories are shown as the shop sells now (src/lib/sides.ts, spec/SIDES.md §12): parts
 * whose "Show this when the shop sells" leaves out the state are left out and one-side wording
 * replaces the words. With both sides open (the starting content's setting) they read as stored.
 * The state comes from settings.sides, so these reads carry SETTINGS_TAG already.
 */
async function publishedPages(): Promise<ContentPage[]> {
  'use cache'
  cacheLife(LIFE)
  cacheTag(PAGES_TAG, SETTINGS_TAG, SIDES_TAG)
  const [pages, facts, settings, sides] = await Promise.all([readPublishedPages(), getFacts(), getSettings(), getSidesChanges()])
  const scope = scopeOf(settings.sides)
  const closed = await closedSideOf(scope)
  const sidesChanged = sides.changedAt ? isoDayInIndia(sides.changedAt) : null
  return pages.map((row) => {
    const page = pageFor(toContentPage(row, resolveFacts(row.document, facts)), scope.state)
    return withSidesDate(closed ? pageWithoutClosedSide(page, closed) : page, sidesChanged)
  })
}

/**
 * What a side that is off hides from the written pages and stories (SIDES.md §11.2, §12.5): its
 * products' sections and own photographs, and the links to its addresses (the words stay). Null
 * while both sides are open, when nothing is hidden. Read inside the cached reads of the pages and
 * stories, which are tagged with the catalogue and the sides through it.
 */
async function closedSideOf(scope: ShopScope): Promise<ClosedSide | null> {
  if (!scope.closed) return null
  // What it hides follows the catalogue (a product moved to the open side, a photograph added).
  cacheTag('catalog')
  const closedSide = scope.closed
  const [hiddenRows, stories, fabricRows] = await Promise.all([
    db.select({ id: products.id, slug: products.slug }).from(products).where(and(eq(products.status, 'active'), eq(products.side, closedSide))),
    readPublishedStories(),
    db
      .select({ slug: fabrics.slug, sides: sql<string[]>`coalesce((select array_agg(distinct p.side::text) from ${products} p where p.fabric_id = ${fabrics}.${sql.identifier('id')} and p.status = 'active'), '{}')` })
      .from(fabrics),
  ])
  const photos = hiddenRows.length ? await db.select({ src: productImages.src }).from(productImages).where(inArray(productImages.productId, hiddenRows.map((r) => r.id))) : []
  const hidden = {
    products: new Set(hiddenRows.map((r) => r.slug)),
    stories: new Set(stories.filter((story) => story.document.side === closedSide).map((story) => story.slug)),
    fabrics: new Set(fabricRows.filter((row) => row.sides.length === 1 && row.sides[0] === closedSide).map((row) => row.slug)),
  }
  return {
    products: hidden.products,
    photographs: new Set(photos.map((p) => p.src)),
    // Only the closed side's own addresses lose their links: its pages, its products, its stories
    // and its fabrics. A link to an archived product or a story taken off reads as it always did
    // (the office's checks see to those).
    linkIsOpen: (href) => {
      const [first, second] = href.split(/[?#]/)[0]!.split('/').filter(Boolean)
      if (first === 'products' && second) return !hidden.products.has(second)
      if (first === 'journal' && second) return !hidden.stories.has(second)
      if (first === 'fabrics' && second) return !hidden.fabrics.has(second)
      return linkIsOpen(href, scope)
    },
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
  cacheTag(STORIES_TAG, SETTINGS_TAG, SIDES_TAG)
  const [stories, facts, settings] = await Promise.all([readPublishedStories(), getFacts(), getSettings()])
  const scope = scopeOf(settings.sides)
  const closed = await closedSideOf(scope)
  // The reading time is worked out from what shows (storyFor), as the office's editor shows it.
  const all = stories.map((row) => {
    const story = storyFor(toJournalStory(row.slug, resolveFacts(row.document, facts), 0), scope.state)
    return closed ? storyWithoutClosedSide(story, closed) : story
  })
  return everySide ? all : all.filter((story) => isStorySideOpen(story.side, scope))
}

/** A journal story on the shop by its address ("making-the-reading-coat"), or null. */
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
