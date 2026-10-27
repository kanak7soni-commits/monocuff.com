import 'server-only'

import { contentPages, journalStories } from '@/content'
import { db } from './db/client'
import { fabrics } from './db/schema'

/**
 * Every address of the journal, the fabrics and the written pages: /journal and each story,
 * /fabrics and each fabric, and every help, legal and house page (/help/delivery, /about,
 * /services/fittings, /gift-cards…). Read straight from src/content and the database, without
 * 'use cache', because src/proxy.ts calls it before any page renders, to answer any other address
 * in those sections with a real 404. Those routes are prerendered, so by the time a page could
 * call notFound() its shared shell has already gone out with a 200.
 */
export async function readEditorialPaths(): Promise<string[]> {
  const rows = await db.select({ slug: fabrics.slug }).from(fabrics)
  return [
    '/journal',
    ...journalStories.map((story) => story.href),
    '/fabrics',
    ...rows.map((row) => `/fabrics/${row.slug}`),
    ...contentPages.map((page) => page.href),
  ]
}
