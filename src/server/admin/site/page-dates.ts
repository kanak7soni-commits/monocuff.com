import 'server-only'

import { sql } from 'drizzle-orm'
import { istDay } from '@/lib/dates'
import { PAGES_TAG } from '@/lib/site/documents'
import { db } from '../../db/client'
import { siteDocuments } from '../../db/schema'
import { wordsOfDatedPages } from '../../site'
import { PAGE_DATES_KEY } from '../../site/stored'
import { expireSiteContent } from '../shop-cache'

/**
 * After a change in the office that can alter what a written page says without the page being edited:
 * a return window saved in Settings, an item sold on other return terms, a category hidden. The Terms
 * promise that the date on their page shows when they were last updated, so today is kept for every
 * page with a date that no longer reads as it did `before` the change (`wordsOfDatedPages`), and the
 * shop shows it as "Last updated" while the page's own date is earlier (src/server/site/index.ts).
 */
export async function dateChangedPages(before: ReadonlyMap<number, string>): Promise<void> {
  const changed = [...(await wordsOfDatedPages())].filter(([id, words]) => before.has(id) && before.get(id) !== words)
  if (!changed.length) return
  const today = istDay()
  await db
    .insert(siteDocuments)
    .values({ key: PAGE_DATES_KEY, published: Object.fromEntries(changed.map(([id]) => [id, today])) })
    .onConflictDoUpdate({ target: siteDocuments.key, set: { published: sql`${siteDocuments.published} || excluded.published`, updatedAt: new Date() } })
  expireSiteContent([PAGES_TAG])
}
