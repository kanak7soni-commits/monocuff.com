/**
 * Loads the starting content (./starting-content.ts) into the database:
 *
 * - `{ reset: true }` (scripts/seed.ts, `npm run db:seed`): every document, page, story and version
 *   is replaced by the starting content. (The seed empties the photographs library too, with the
 *   staff accounts it refers to; the files stay where they are.)
 * - `{ reset: false }` (scripts/setup-db.ts, every deployment): only what is missing is loaded,
 *   whatever the catalogue holds. A document key with no row gets its starting value (so a document
 *   added to the code later reaches a live site on its next deployment); the written pages and
 *   journal stories are loaded once, when there are no pages at all. Nothing staff have changed is
 *   ever overwritten; what nobody has changed then follows the code (./follow.ts).
 *
 * Each value loaded is recorded as version 1 in content_revisions ("Starting content"), so the
 * history of every editor starts there and can always go back to it.
 *
 * No 'server-only': scripts call it with their own database connection. tokens.css is read from
 * disk for the appearance's starting colours.
 */

import { readFileSync } from 'node:fs'
import { count, inArray, isNull, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type * as schema from '../db/schema'
import { contentPages, contentRevisions, journalStories, orders, siteDocuments } from '../db/schema'
import { sellerSnapshot } from '@/lib/invoice'
import { startingSettings } from '@/lib/site/starting-settings'
import { STARTING_CONTENT_NOTE } from '@/lib/site/versions'
import { appearanceFromTokens, startingDocuments, startingPages, startingStories } from './starting-content'

type Database = PostgresJsDatabase<typeof schema>

export { STARTING_CONTENT_NOTE }

export interface LoadResult {
  documents: number
  pages: number
  stories: number
}

function tokensCss(): string | null {
  try {
    return readFileSync(new URL('../../theme/tokens.css', import.meta.url), 'utf8')
  } catch {
    return null
  }
}

/** The starting documents, the appearance with the colours of tokens.css as it is. */
export function startingDocumentsNow() {
  const css = tokensCss()
  return startingDocuments().map(({ key, value }) => ({ key, value: key === 'settings.appearance' && css ? appearanceFromTokens(css) : value }))
}

export async function loadStartingContent(db: Database, { reset }: { reset: boolean }): Promise<LoadResult> {
  const documents = startingDocumentsNow()

  return db.transaction(async (tx) => {
    // One loader at a time (two deployments building at once).
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('site.starting-content'))`)
    if (reset) {
      await tx.delete(contentRevisions)
      await tx.delete(siteDocuments)
      await tx.delete(contentPages)
      await tx.delete(journalStories)
    }

    const now = new Date()
    const existing = new Set(
      (await tx.select({ key: siteDocuments.key }).from(siteDocuments).where(inArray(siteDocuments.key, documents.map((d) => d.key)))).map((r) => r.key),
    )
    const missing = documents.filter((d) => !existing.has(d.key))
    if (missing.length) {
      await tx.insert(siteDocuments).values(missing.map((d) => ({ key: d.key, published: d.value, draft: null, version: 1, updatedAt: now, publishedAt: now })))
      await tx.insert(contentRevisions).values(missing.map((d) => ({ kind: 'document' as const, ref: d.key, version: 1, snapshot: d.value, state: 'published' as const, note: STARTING_CONTENT_NOTE })))
    }

    const [{ pages } = { pages: 0 }] = await tx.select({ pages: count() }).from(contentPages)
    let pagesLoaded = 0
    let storiesLoaded = 0
    if (pages === 0) {
      const pageRows = await tx
        .insert(contentPages)
        .values(
          startingPages().map((p) => ({
            href: p.href,
            section: p.section,
            slug: p.slug,
            fixed: p.fixed,
            sort: p.sort,
            published: p.document,
            status: 'published' as const,
            version: 1,
            createdAt: now,
            updatedAt: now,
            publishedAt: now,
          })),
        )
        .returning({ id: contentPages.id, published: contentPages.published })
      pagesLoaded = pageRows.length
      // Stories are loaded with the pages, the first time only: a journal emptied by staff stays empty.
      const [{ stories } = { stories: 0 }] = await tx.select({ stories: count() }).from(journalStories)
      const storyRows =
        stories === 0
          ? await tx
              .insert(journalStories)
              .values(startingStories().map((s) => ({ slug: s.slug, published: s.document, status: 'published' as const, version: 1, storyDate: s.date, createdAt: now, updatedAt: now, publishedAt: now })))
              .returning({ id: journalStories.id, published: journalStories.published })
          : []
      storiesLoaded = storyRows.length
      const revisions = [
        ...pageRows.map((r) => ({ kind: 'page' as const, ref: String(r.id), version: 1, snapshot: r.published, state: 'published' as const, note: STARTING_CONTENT_NOTE })),
        ...storyRows.map((r) => ({ kind: 'story' as const, ref: String(r.id), version: 1, snapshot: r.published, state: 'published' as const, note: STARTING_CONTENT_NOTE })),
      ]
      if (revisions.length) await tx.insert(contentRevisions).values(revisions)
    }
    return { documents: missing.length, pages: pagesLoaded, stories: storiesLoaded }
  })
}

/**
 * Stores the seller and the return window with every order that has none (scripts/setup-db.ts, every
 * deployment): orders placed before drizzle/0006_order_seller.sql, or by the previous build while a
 * deployment was under way, were sold under the starting content (src/theme/store.ts as it is), so
 * that is what they keep. Afterwards no change to store.ts or the settings can move their invoice
 * or return window. Fills only empty values, under the starting content's lock; returns how many
 * orders it changed. (`orderSeller` and `orderReturnDays` in src/lib/invoice.ts give the same values
 * for an order not filled in yet.)
 */
export async function backfillOrderSellers(db: Database): Promise<number> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('site.starting-content'))`)
    const sellers = await tx.update(orders).set({ seller: sellerSnapshot(startingSettings.contact) }).where(isNull(orders.seller)).returning({ id: orders.id })
    const windows = await tx.update(orders).set({ returnDays: startingSettings.policies.returnDays }).where(isNull(orders.returnDays)).returning({ id: orders.id })
    return new Set([...sellers, ...windows].map((o) => o.id)).size
  })
}

