import 'server-only'

import { db } from './db/client'
import { fabrics } from './db/schema'
import { readPublishedPages, readPublishedStories } from './site/stored'

/**
 * Every address of the journal, the fabrics and the written pages: /journal and each story on the
 * shop, /fabrics and each fabric, and every help, legal and house page on the shop (/help/delivery,
 * /about, /services/fittings, /gift-cards…), from the database (src/server/site/stored.ts; the
 * starting content until it has been loaded). Read without 'use cache', because src/proxy.ts calls
 * it before any page renders, to answer any other address in those sections with a real 404. Those
 * routes are prerendered, so by the time a page could call notFound() its shared shell has already
 * gone out with a 200. The office tells the proxy to read it again after a page, story or fabric is
 * added or removed (`notePathsChanged('editorial')`, src/lib/catalogue-changes.ts).
 */
export async function readEditorialPaths(): Promise<string[]> {
  const [rows, pages, stories] = await Promise.all([db.select({ slug: fabrics.slug }).from(fabrics), readPublishedPages(), readPublishedStories()])
  return [
    '/journal',
    ...stories.map((story) => `/journal/${story.slug}`),
    '/fabrics',
    ...rows.map((row) => `/fabrics/${row.slug}`),
    ...pages.map((page) => page.href),
  ]
}
