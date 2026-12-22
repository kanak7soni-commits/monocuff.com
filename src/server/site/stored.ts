import 'server-only'

import { asc, desc, eq, inArray } from 'drizzle-orm'
import type { z } from 'zod'
import type { ContentSection } from '@/content/types'
import { earlierBandsSchema, pageDocumentSchema, storyDocumentSchema, type HomeDocument, type PageDocument, type StoryDocument } from '@/lib/site/content'
import { documentDefinition, SETTINGS_KEYS, type DocumentKey, type DocumentValue } from '@/lib/site/documents'
import { SETTINGS_GROUPS, settingsKey, type SiteSettings } from '@/lib/site/settings'
import { db } from '../db/client'
import { contentPages, journalStories, siteDocuments } from '../db/schema'
import { startingDocument, startingPages, startingSiteSettings, startingStories } from './starting-content'

/*
 * The site's stored content as the shop reads it, uncached: what is published, each value checked
 * against its schema. A value that fails (bad data written by hand, or a schema that has grown
 * stricter since) is replaced by the starting content for that document and logged, so the shop
 * never breaks on bad data. Before the starting content has been loaded (content_pages empty), the
 * written pages and stories are the starting ones.
 *
 * The cached reads (./index.ts) and the proxy's path lists (src/server/editorial-paths.ts) are
 * built on these.
 */

const warned = new Set<string>()

/** The stored value if it passes its schema, else the fallback (and a line in the server log, once per process). */
export function checked<Schema extends z.ZodType>(schema: Schema, stored: unknown, fallback: () => z.output<Schema>, label: string): z.output<Schema> {
  if (stored == null) return fallback()
  const parsed = schema.safeParse(stored)
  if (parsed.success) return parsed.data
  if (!warned.has(label)) {
    warned.add(label)
    console.error(`[site] The stored ${label} does not pass its checks, so the shop shows the starting content instead: ${parsed.error.issues
      .slice(0, 3)
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ')}`)
  }
  return fallback()
}

/** Every settings group as stored (published), facts not filled in. */
export async function readStoredSettings(): Promise<SiteSettings> {
  const rows = await db.select({ key: siteDocuments.key, published: siteDocuments.published }).from(siteDocuments).where(inArray(siteDocuments.key, [...SETTINGS_KEYS]))
  const stored = new Map(rows.map((r) => [r.key, r.published]))
  const starting = startingSiteSettings()
  return Object.fromEntries(
    SETTINGS_GROUPS.map((group) => {
      const key = settingsKey(group)
      return [group, checked(documentDefinition(key).schema, stored.get(key), () => starting[group], `settings (${group})`)]
    }),
  ) as SiteSettings
}

/** A document as published, facts not filled in. */
export async function readStoredDocument<K extends DocumentKey>(key: K): Promise<DocumentValue<K>> {
  const [row] = await db.select({ published: siteDocuments.published }).from(siteDocuments).where(eq(siteDocuments.key, key))
  const value = checked(documentDefinition(key).schema, row?.published, () => startingDocument(key), key) as DocumentValue<K>
  return withEarlierBands(key, value)
}

/** The row Why choose us and Services had to themselves before the home page held them. */
const EARLIER_BANDS_KEY = 'home.bands'

/**
 * A home page stored before it held Why choose us and Services, with them as they stand in the
 * document of their own they had then (home.bands, kept in the database and no longer edited), so
 * nothing on the page changes until it is next saved. Any other document, as it is.
 */
export async function withEarlierBands<K extends DocumentKey>(key: K, value: DocumentValue<K>): Promise<DocumentValue<K>> {
  if (key !== 'home.men') return value
  const home = value as HomeDocument
  if (home.making && home.services) return value
  const [row] = await db.select({ published: siteDocuments.published }).from(siteDocuments).where(eq(siteDocuments.key, EARLIER_BANDS_KEY))
  if (!row) return value
  const bands = checked(earlierBandsSchema, row.published, () => ({}), EARLIER_BANDS_KEY)
  return { ...home, making: home.making ?? bands.making, services: home.services ?? bands.services } as DocumentValue<K>
}

/** Whether the starting content has been loaded (the fixed pages can never be removed, so there is always a page once it has). */
export async function contentLoaded(): Promise<boolean> {
  const [row] = await db.select({ id: contentPages.id }).from(contentPages).limit(1)
  return Boolean(row)
}

export interface StoredPage {
  href: string
  section: ContentSection
  slug: string
  sort: number
  document: PageDocument
}

/** The written pages on the shop, in each section's order, facts not filled in. */
export async function readPublishedPages(): Promise<StoredPage[]> {
  if (!(await contentLoaded())) return startingPages().map(({ href, section, slug, sort, document }) => ({ href, section, slug, sort, document }))
  const rows = await db
    .select({ href: contentPages.href, section: contentPages.section, slug: contentPages.slug, sort: contentPages.sort, published: contentPages.published })
    .from(contentPages)
    .where(eq(contentPages.status, 'published'))
    .orderBy(asc(contentPages.section), asc(contentPages.sort), asc(contentPages.id))
  const starting = new Map(startingPages().map((p) => [p.href, p.document]))
  return rows.flatMap((row) => {
    const fallback = starting.get(row.href)
    // A page with nothing valid to show and no starting version is left off the shop.
    const document = checked(pageDocumentSchema, row.published, () => fallback ?? (null as unknown as PageDocument), `page ${row.href}`)
    return document ? [{ href: row.href, section: row.section, slug: row.slug, sort: row.sort, document }] : []
  })
}

export interface StoredStory {
  slug: string
  date: string
  document: StoryDocument
}

/** The journal stories on the shop, newest first, facts not filled in. */
export async function readPublishedStories(): Promise<StoredStory[]> {
  if (!(await contentLoaded())) return startingStories()
  const rows = await db
    .select({ slug: journalStories.slug, date: journalStories.storyDate, published: journalStories.published })
    .from(journalStories)
    .where(eq(journalStories.status, 'published'))
    .orderBy(desc(journalStories.storyDate), desc(journalStories.id))
  const starting = new Map(startingStories().map((s) => [s.slug, s.document]))
  return rows.flatMap((row) => {
    const fallback = starting.get(row.slug)
    const document = checked(storyDocumentSchema, row.published, () => fallback ?? (null as unknown as StoryDocument), `story ${row.slug}`)
    return document ? [{ slug: row.slug, date: document.date ?? row.date, document }] : []
  })
}
