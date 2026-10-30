import 'server-only'

import { desc } from 'drizzle-orm'
import { cacheLife, cacheTag } from 'next/cache'
import { readingMinutes } from '@/content/text'
import type { ContentPage, ContentSection, JournalStory } from '@/content/types'
import { toContentPage, toJournalStory } from '@/lib/site/content'
import { documentDefinition, documentTag, MEDIA_TAG, PAGES_TAG, pageTag, SETTINGS_TAG, STORIES_TAG, storyTag, type DocumentKey, type DocumentValue } from '@/lib/site/documents'
import { factValues, resolveFacts, settingsWithFacts, type FactValues } from '@/lib/site/facts'
import type { SiteSettings } from '@/lib/site/settings'
import type { SizeCharts } from '@/lib/site/size-charts'
import { db } from '../db/client'
import { media } from '../db/schema'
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

/** Every setting the shop reads (store details, contact, policies, delivery, announcement, menus, appearance, sides), with the facts in the announcement and menus filled in. */
export async function getSettings(): Promise<SiteSettings> {
  'use cache'
  cacheLife(LIFE)
  cacheTag(SETTINGS_TAG)
  return settingsWithFacts(await readStoredSettings())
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

async function publishedPages(): Promise<ContentPage[]> {
  'use cache'
  cacheLife(LIFE)
  cacheTag(PAGES_TAG, SETTINGS_TAG)
  const [pages, facts] = await Promise.all([readPublishedPages(), getFacts()])
  return pages.map((row) => toContentPage(row, resolveFacts(row.document, facts)))
}

/** A written page on the shop by its address ("/help/returns", "/about"), or null. */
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

/** The journal's stories on the shop, newest first, with their reading times. */
export async function listStories(): Promise<JournalStory[]> {
  'use cache'
  cacheLife(LIFE)
  cacheTag(STORIES_TAG, SETTINGS_TAG)
  const [stories, facts] = await Promise.all([readPublishedStories(), getFacts()])
  return stories.map((row) => {
    const document = resolveFacts(row.document, facts)
    return toJournalStory(row.slug, document, readingMinutes(document.blocks))
  })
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
