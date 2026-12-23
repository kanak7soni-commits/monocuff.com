import 'server-only'

import { asc, eq, gt, inArray, min } from 'drizzle-orm'
import { cacheLife } from 'next/cache'
import { lifeUntil, nextMoment, settled } from '@/lib/site/schedule'
import { db } from '../db/client'
import { contentPages, journalStories, siteDocuments } from '../db/schema'

/*
 * The stored rows of the site's content, as they stand now: a draft whose "Publish on" time has come
 * reads as published (src/lib/site/schedule.ts), with nothing having to run at that moment. Every
 * read of site_documents, content_pages and journal_stories goes through here, on the shop and in
 * the office, so the two never disagree; the office's writes settle the row they lock the same way.
 */

export type DocumentRow = typeof siteDocuments.$inferSelect
export type PageRow = typeof contentPages.$inferSelect
export type StoryRow = typeof journalStories.$inferSelect

/** The documents with these keys, or every one. */
export async function documentRows(keys?: readonly string[]): Promise<DocumentRow[]> {
  const rows = await (keys ? db.select().from(siteDocuments).where(inArray(siteDocuments.key, [...keys])) : db.select().from(siteDocuments))
  return rows.map((row) => settled(row))
}

export async function documentRow(key: string): Promise<DocumentRow | null> {
  return (await documentRows([key]))[0] ?? null
}

/** Every written page, by its part of the site and its order there. */
export async function pageRows(): Promise<PageRow[]> {
  const rows = await db.select().from(contentPages).orderBy(asc(contentPages.section), asc(contentPages.sort), asc(contentPages.id))
  return rows.map((row) => settled(row))
}

export async function pageRow(id: number): Promise<PageRow | null> {
  const [row] = await db.select().from(contentPages).where(eq(contentPages.id, id))
  return row ? settled(row) : null
}

/** Every journal story, newest first. */
export async function storyRows(): Promise<StoryRow[]> {
  const rows = (await db.select().from(journalStories)).map((row) => settled(row))
  // Sorted here: a story takes its date from its words when its time comes.
  return rows.sort((a, b) => b.storyDate.localeCompare(a.storyDate) || b.id - a.id)
}

export async function storyRow(id: number): Promise<StoryRow | null> {
  const [row] = await db.select().from(journalStories).where(eq(journalStories.id, id))
  return row ? settled(row) : null
}

/** The next moment a scheduled draft goes on the shop, or null while none is waiting. */
export async function nextPublication(now: Date = new Date()): Promise<Date | null> {
  const times = await Promise.all([
    db.select({ at: min(siteDocuments.scheduledAt) }).from(siteDocuments).where(gt(siteDocuments.scheduledAt, now)),
    db.select({ at: min(contentPages.scheduledAt) }).from(contentPages).where(gt(contentPages.scheduledAt, now)),
    db.select({ at: min(journalStories.scheduledAt) }).from(journalStories).where(gt(journalStories.scheduledAt, now)),
  ])
  return nextMoment(times.map(([row]) => row?.at), now)
}

/**
 * How long a cached read of the site's content is kept: hours, and no longer than the next scheduled
 * publication. Call it first in every 'use cache' function that reads content, before the content
 * itself, so a time that comes in between is never missed.
 */
export async function contentLife(): Promise<void> {
  const now = new Date()
  const next = await nextPublication(now)
  if (next) cacheLife(lifeUntil(next, now))
  else cacheLife('hours')
}
