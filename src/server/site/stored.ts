import 'server-only'

import { z } from 'zod'
import type { ContentSection } from '@/content/types'
import { earlierBandsSchema, pageDatesSchema, pageDocumentSchema, storyDocumentSchema, type HomeDocument, type PageDocument, type StoryDocument } from '@/lib/site/content'
import { documentDefinition, isDocumentKey, SETTINGS_KEYS, type DocumentKey, type DocumentValue } from '@/lib/site/documents'
import { readByPart } from '@/lib/site/read-by-part'
import { SETTINGS_GROUPS, settingsKey, type SiteSettings } from '@/lib/site/settings'
import { db } from '../db/client'
import { contentPages } from '../db/schema'
import { documentRow, documentRows, pageRows, storyRows } from './rows'
import { startingDocument, startingPages, startingSiteSettings, startingStories } from './starting-content'

/*
 * The site's stored content as the shop reads it, uncached: what is published (a draft whose time has
 * come included, ./rows.ts), each value checked
 * against its schema. In a value that fails (bad data written by hand, or a schema that has grown
 * stricter since) only the part that fails gives way, to the starting content or to nothing
 * (src/lib/site/read-by-part.ts), and it is logged, so the shop never breaks on bad data. Before the
 * starting content has been loaded (content_pages empty), the written pages and stories are the
 * starting ones.
 *
 * The cached reads (./index.ts) and the proxy's path lists (src/server/editorial-paths.ts) are
 * built on these.
 */

const warned = new Set<string>()

/** The stored value if it passes its schema; else what passes of it, each part that fails as in the fallback or left out (and a line in the server log, once per process). */
export function checked<Schema extends z.ZodType>(schema: Schema, stored: unknown, fallback: () => z.output<Schema>, label: string): z.output<Schema> {
  if (stored == null) return fallback()
  const parsed = schema.safeParse(stored)
  if (parsed.success) return parsed.data
  if (!warned.has(label)) {
    warned.add(label)
    console.error(`[site] The stored ${label} does not pass its checks. The shop shows the rest of it, with the starting content or nothing where a part cannot be shown: ${parsed.error.issues
      .slice(0, 3)
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ')}`)
  }
  return readByPart(schema, stored, fallback()) ?? fallback()
}

/** Every settings group as stored (published), facts not filled in. */
export async function readStoredSettings(): Promise<SiteSettings> {
  const rows = await documentRows([...SETTINGS_KEYS])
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
  const row = await documentRow(key)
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
  const row = await documentRow(EARLIER_BANDS_KEY)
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
  /** Its row's id; none for a starting page before the content is loaded. */
  id?: number
  href: string
  section: ContentSection
  slug: string
  sort: number
  document: PageDocument
}

/** The written pages on the shop, in each section's order, facts not filled in. */
export async function readPublishedPages(): Promise<StoredPage[]> {
  if (!(await contentLoaded())) return startingPages().map(({ href, section, slug, sort, document }) => ({ href, section, slug, sort, document }))
  const rows = (await pageRows()).filter((row) => row.status === 'published')
  const starting = new Map(startingPages().map((p) => [p.href, p.document]))
  return rows.flatMap((row) => {
    const fallback = starting.get(row.href)
    // A page with nothing valid to show and no starting version is left off the shop.
    const document = checked(pageDocumentSchema, row.published, () => fallback ?? (null as unknown as PageDocument), `page ${row.href}`)
    return document ? [{ id: row.id, href: row.href, section: row.section, slug: row.slug, sort: row.sort, document }] : []
  })
}

/** The row of site_documents that src/server/admin/site/page-dates.ts keeps. The office has no screen for it, so it is not among DOCUMENTS. */
export const PAGE_DATES_KEY = 'page-dates'

/** The checks of any row of site_documents, by its key. One the code has no use for has none. */
export function rowSchema(key: string): z.ZodType {
  if (isDocumentKey(key)) return documentDefinition(key).schema
  return key === EARLIER_BANDS_KEY ? earlierBandsSchema : key === PAGE_DATES_KEY ? pageDatesSchema : z.unknown()
}

/** The day each page's words last changed without the page being edited, by the page's id. */
export async function readPageDates(): Promise<Record<string, string>> {
  const row = await documentRow(PAGE_DATES_KEY)
  return checked(pageDatesSchema, row?.published, () => ({}), PAGE_DATES_KEY)
}

/** Whether the journal is on the shop (Site, Journal, Journal page): off, nothing under /journal answers. */
export async function journalShown(): Promise<boolean> {
  return (await readStoredDocument('journal.index')).shown
}

export interface StoredStory {
  slug: string
  date: string
  document: StoryDocument
}

/** The journal stories on the shop, newest first, facts not filled in. */
export async function readPublishedStories({ whileOff = false }: { whileOff?: boolean } = {}): Promise<StoredStory[]> {
  if (!whileOff && !(await journalShown())) return []
  if (!(await contentLoaded())) return startingStories()
  const rows = (await storyRows()).filter((row) => row.status === 'published')
  const starting = new Map(startingStories().map((s) => [s.slug, s.document]))
  return rows.flatMap((row) => {
    const fallback = starting.get(row.slug)
    const document = checked(storyDocumentSchema, row.published, () => fallback ?? (null as unknown as StoryDocument), `story ${row.slug}`)
    return document ? [{ slug: row.slug, date: document.date ?? row.storyDate, document }] : []
  })
}
