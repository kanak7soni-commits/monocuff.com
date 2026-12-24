import 'server-only'

import { gt, sql } from 'drizzle-orm'
import { tagsManifest } from 'next/dist/server/lib/incremental-cache/tags-manifest.external'
import { notePathsChanged, PATH_LISTS } from '@/lib/catalogue-changes'
import { db } from './db/client'
import { expiredTags } from './db/schema'

/*
 * What has been published, for every running copy of the shop on a server of one's own.
 *
 * Such a server keeps the shop's pages itself, on its disk and in memory, and Next.js remembers only in memory which of
 * them a change has put out of date. A copy that is started again, or that runs beside another, would go on for up to a day
 * with the names and prices of before a change it has not heard of. So each change is written down here (`noteExpired`, from
 * src/server/admin/shop-cache.ts), and each copy hears of what is new before it answers (`hearExpired`, from src/proxy.ts,
 * at most every two seconds, and before its first page).
 *
 * Not where the host keeps the pages (`hostKeepsPages()`, src/lib/hosting.ts): Vercel tells every copy itself.
 */

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Writes down that these tags have expired now. Tried three times: another copy that never hears of it shows the shop as it was. */
export async function noteExpired(tags: readonly string[]): Promise<void> {
  // One order for all, so that two changes at once never wait for each other.
  const rows = [...tags].sort().map((tag) => ({ tag, at: sql`clock_timestamp()` }))
  for (let tries = 1; ; tries++) {
    try {
      await db.insert(expiredTags).values(rows).onConflictDoUpdate({ target: expiredTags.tag, set: { at: sql`excluded.at` } })
      return
    } catch (error) {
      if (tries === 3) return console.error('[publishing] what has changed could not be written down for other copies of the shop', error)
      await pause(tries * 1000)
    }
  }
}

/** When each tag expired, by the database's clock, as far as this copy has heard. Null before its first look. */
let heard: Map<string, number> | null = null
/** Two changes can be written down in another order than they were made in, so a look goes back a little. */
const OVERLAP_MS = 60_000

/** Expires the tags that others have expired since the last look, or that expired before this copy was started. */
export async function hearExpired(): Promise<void> {
  const age = sql<number>`extract(epoch from clock_timestamp() - ${expiredTags.at}) * 1000`.mapWith(Number)
  const rows = await db
    .select({ tag: expiredTags.tag, at: expiredTags.at, age })
    .from(expiredTags)
    .where(heard ? gt(expiredTags.at, new Date(Math.max(0, ...heard.values()) - OVERLAP_MS)) : undefined)
  // The clock Next.js dates its pages by.
  const now = performance.timeOrigin + performance.now()
  const known = heard
  heard = new Map(known)
  let news = false
  for (const row of rows) {
    if (known?.get(row.tag) === row.at.getTime()) continue
    heard.set(row.tag, row.at.getTime())
    news = true
    // At the start, a page kept on the disk is as old as its date says. Later, all that this copy has may be of before the change.
    tagsManifest.set(row.tag, { ...tagsManifest.get(row.tag), expired: known ? now : Math.min(now, now - row.age) })
  }
  if (news) PATH_LISTS.forEach((list) => notePathsChanged(list))
}
