/**
 * What nobody has changed in the office follows the code.
 *
 * Once a shop is live its words belong to the office, and nothing saved there is ever overwritten.
 * A part nobody has saved, though, still says what this repository's starting content said on the
 * day it was loaded. So every deployment (scripts/setup-db.ts, after ./load.ts) brings the untouched
 * parts to the starting content of the version being deployed: a correction made in the code reaches
 * the live shop by itself.
 *
 * Untouched means:
 * - a document, a written page or a journal story: version 1, no editor and no draft (every save in
 *   the office raises the version and names its editor). The first version in its history follows too;
 * - a category or a fabric: version 1 and no editor. Its words only: whether a category is shown, its
 *   place and its address stay as they are;
 * - a product of the starting catalogue: the office's log has no change of its details, of the name
 *   of a size or of its photographs. Its words and those of its photographs only, never its price, sizes or stock.
 *
 * Nothing is added or removed here. Like the rest of a deployment, deploying an older version again
 * brings its words back.
 */

import { isDeepStrictEqual } from 'node:util'
import { and, eq, isNull, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import { CATEGORIES, FABRICS, PRODUCTS } from '../data/catalogue'
import type * as schema from '../db/schema'
import { categories, contentPages, contentRevisions, fabrics, journalStories, productImages, products, siteDocuments, staffActions } from '../db/schema'
import { startingDocumentsNow } from './load'
import { startingPages, startingStories } from './starting-content'

type Database = PostgresJsDatabase<typeof schema>
type Tx = Parameters<Parameters<Database['transaction']>[0]>[0]

export interface Followed {
  /** Settings, the home page and the other documents, written pages and journal stories. */
  content: number
  /** Categories, fabrics and products. */
  catalogue: number
}

/** A value as the database gives it back: nothing undefined, whatever the order of its keys. */
const stored = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
/** Whether `now` says something else than the row does, in the columns `now` names. */
const differs = (row: object, now: object) => Object.entries(stored(now)).some(([column, value]) => !isDeepStrictEqual((row as Record<string, unknown>)[column] ?? null, value ?? null))

export async function followStartingContent(db: Database): Promise<Followed> {
  return db.transaction(async (tx) => {
    // One at a time, and never while the starting content is being loaded (./load.ts).
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('site.starting-content'))`)
    return { content: await followContent(tx), catalogue: await followCatalogue(tx) }
  })
}

async function followContent(tx: Tx): Promise<number> {
  const at = new Date()
  let changed = 0
  /** The history of an untouched part is its first version, which says what is on the shop. */
  const firstVersion = (kind: 'document' | 'page' | 'story', ref: string, snapshot: unknown) =>
    tx
      .update(contentRevisions)
      .set({ snapshot })
      .where(and(eq(contentRevisions.kind, kind), eq(contentRevisions.ref, ref), eq(contentRevisions.version, 1)))

  const documents = new Map(startingDocumentsNow().map((d) => [d.key as string, stored(d.value)]))
  const untouchedDocuments = await tx
    .select({ key: siteDocuments.key, published: siteDocuments.published })
    .from(siteDocuments)
    .where(and(eq(siteDocuments.version, 1), isNull(siteDocuments.updatedBy), isNull(siteDocuments.publishedBy), isNull(siteDocuments.draft)))
  for (const row of untouchedDocuments) {
    const now = documents.get(row.key)
    if (now === undefined || isDeepStrictEqual(row.published, now)) continue
    await tx.update(siteDocuments).set({ published: now, updatedAt: at, publishedAt: at }).where(eq(siteDocuments.key, row.key))
    await firstVersion('document', row.key, now)
    changed += 1
  }

  const pages = new Map(startingPages().map((p) => [p.href, stored(p.document)]))
  const untouchedPages = await tx
    .select({ id: contentPages.id, href: contentPages.href, published: contentPages.published })
    .from(contentPages)
    .where(and(eq(contentPages.version, 1), isNull(contentPages.updatedBy), isNull(contentPages.publishedBy), isNull(contentPages.draft)))
  for (const row of untouchedPages) {
    const now = pages.get(row.href)
    if (!now || isDeepStrictEqual(row.published, now)) continue
    await tx.update(contentPages).set({ published: now, updatedAt: at, publishedAt: at }).where(eq(contentPages.id, row.id))
    await firstVersion('page', String(row.id), now)
    changed += 1
  }

  const stories = new Map(startingStories().map((s) => [s.slug, stored(s.document)]))
  const untouchedStories = await tx
    .select({ id: journalStories.id, slug: journalStories.slug, published: journalStories.published })
    .from(journalStories)
    .where(and(eq(journalStories.version, 1), isNull(journalStories.updatedBy), isNull(journalStories.publishedBy), isNull(journalStories.draft)))
  for (const row of untouchedStories) {
    const now = stories.get(row.slug)
    if (!now || isDeepStrictEqual(row.published, now)) continue
    await tx.update(journalStories).set({ published: now, updatedAt: at, publishedAt: at }).where(eq(journalStories.id, row.id))
    await firstVersion('story', String(row.id), now)
    changed += 1
  }
  return changed
}

async function followCatalogue(tx: Tx): Promise<number> {
  let changed = 0

  for (const row of await tx.select().from(categories).where(and(eq(categories.version, 1), isNull(categories.updatedBy)))) {
    const start = CATEGORIES.find((c) => c.side === row.side && c.slug === row.slug)
    if (!start) continue
    const now = { name: start.name, description: start.description }
    if (!differs(row, now)) continue
    await tx.update(categories).set(now).where(eq(categories.id, row.id))
    changed += 1
  }

  for (const row of await tx.select().from(fabrics).where(and(eq(fabrics.version, 1), isNull(fabrics.updatedBy)))) {
    const start = FABRICS.find((f) => f.slug === row.slug)
    if (!start || !differs(row, start)) continue
    await tx.update(fabrics).set(start).where(eq(fabrics.id, row.id))
    changed += 1
  }

  // Every change to a product is in the office's log with the product's id. A size renamed or deleted
  // is one of its details, which name each size it is measured in; a new price, new stock or a change
  // of what is published leaves its words as they were.
  const edited = await tx
    .selectDistinct({ id: sql<string>`${staffActions.detail}->>'productId'` })
    .from(staffActions)
    .where(
      sql`${staffActions.entity} = 'product' and (${staffActions.action} in ('product.created', 'product.duplicated', 'product.updated', 'product.part_deleted') or ${staffActions.action} like 'product.image%' or (${staffActions.action} = 'variant.updated' and ${staffActions.detail} ? 'size'))`,
    )
  const touched = new Set(edited.map((e) => Number(e.id)))
  for (const row of await tx.select().from(products)) {
    const start = PRODUCTS.find((p) => p.slug === row.slug)
    if (!start || touched.has(row.id)) continue
    const now = { name: start.name, fabricLine: start.fabricLine, summary: start.summary, details: start.details }
    const words = differs(row, now)
    if (words) await tx.update(products).set(now).where(eq(products.id, row.id))
    let pictures = 0
    for (const image of await tx.select({ id: productImages.id, src: productImages.src, alt: productImages.alt, caption: productImages.caption }).from(productImages).where(eq(productImages.productId, row.id))) {
      const picture = start.images.find((i) => i.src === image.src)
      if (!picture) continue
      const said = { alt: picture.alt, caption: picture.caption ?? null }
      if (!differs(image, said)) continue
      await tx.update(productImages).set(said).where(eq(productImages.id, image.id))
      pictures += 1
    }
    if (words || pictures) changed += 1
  }
  return changed
}
