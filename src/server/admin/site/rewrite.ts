import 'server-only'

import { eq } from 'drizzle-orm'
import type { z } from 'zod'
import { pageDocumentSchema, storyDocumentSchema } from '@/lib/site/content'
import { changedWithinChecks } from '@/lib/site/within-checks'
import type { Tx } from '../../db/client'
import { contentPages, journalStories, siteDocuments } from '../../db/schema'
import { rowSchema } from '../../site/stored'
import { recordAction } from '../audit'
import { addRevision, type Actor, type RevisionKind } from './engine'

/** A document, page or story, as a change across the site finds it. */
export interface Rewritten {
  kind: RevisionKind
  /** The document's key, or the page's or story's id. */
  ref: string
}

/** What a change across the site did: what it altered, and what holds a text that stayed as it was. */
export interface Rewriting {
  changed: Rewritten[]
  stayed: Rewritten[]
}

/**
 * Keeps everything written in the office for this change, always in one order, so that two changes across the site at
 * the same moment wait for one another. A step that needs a page or a story of its own takes everything with this
 * first: holding only that, it would wait for a change that waits for it, and one of the two would fail.
 */
export async function lockContent(tx: Tx): Promise<void> {
  await tx.select({ key: siteDocuments.key }).from(siteDocuments).orderBy(siteDocuments.key).for('update')
  await tx.select({ id: contentPages.id }).from(contentPages).orderBy(contentPages.id).for('update')
  await tx.select({ id: journalStories.id }).from(journalStories).orderBy(journalStories.id).for('update')
}

/**
 * One change made to everything written in the office at once (an address that moved, a collection
 * renamed, a photograph replaced): `change` gets each stored document, page and story, published and draft in turn, and
 * answers the same value when there is nothing to change in it. What it alters stays published or a
 * draft as it was, is kept as a version with `note` and is audited (`<kind>.<action>`). It takes nothing
 * past its checks: a text without room for the change `stays` as it was (src/lib/site/within-checks.ts).
 * Expiring what the shop has cached is left to the caller, once the transaction is done.
 */
export async function rewriteContent(
  tx: Tx,
  actor: Actor,
  change: (value: unknown, stays: (path: string) => boolean, item: Rewritten) => unknown,
  { action, note, detail }: { action: 'links_followed' | 'links_renamed' | 'photograph_replaced'; note: string; detail: Record<string, unknown> },
): Promise<Rewriting> {
  await lockContent(tx)
  const tables: { kind: RevisionKind; rows: { ref: string; entityId: string; version: number; shown: boolean; schema: z.ZodType; published: unknown; draft: unknown }[]; write: (ref: string, change: Record<string, unknown>) => Promise<unknown> }[] = [
    {
      kind: 'document',
      rows: (await tx.select().from(siteDocuments).for('update')).map((row) => ({ ...row, ref: row.key, entityId: row.key, shown: true, schema: rowSchema(row.key) })),
      write: (ref, next) => tx.update(siteDocuments).set(next).where(eq(siteDocuments.key, ref)),
    },
    {
      kind: 'page',
      rows: (await tx.select().from(contentPages).for('update')).map((row) => ({ ...row, ref: String(row.id), entityId: row.href, shown: row.status === 'published', schema: pageDocumentSchema })),
      write: (ref, next) => tx.update(contentPages).set(next).where(eq(contentPages.id, Number(ref))),
    },
    {
      kind: 'story',
      rows: (await tx.select().from(journalStories).for('update')).map((row) => ({ ...row, ref: String(row.id), entityId: row.slug, shown: row.status === 'published', schema: storyDocumentSchema })),
      write: (ref, next) => tx.update(journalStories).set(next).where(eq(journalStories.id, Number(ref))),
    },
  ]
  const changed: Rewritten[] = []
  const stayed: Rewritten[] = []
  for (const { kind, rows, write } of tables) {
    for (const row of rows) {
      const item = { kind, ref: row.ref }
      const within = (value: unknown) => changedWithinChecks(row.schema, value, (words, stays) => change(words, stays, item))
      const published = within(row.published)
      const draft = within(row.draft)
      if (published.stayed || draft.stayed) stayed.push(item)
      const live = published.value !== row.published
      if (!live && draft.value === row.draft) continue
      // A version for each of the two that changed: what the shop shows, then the draft.
      const kept = [...(live ? [{ snapshot: published.value, state: 'published' as const }] : []), ...(draft.value !== row.draft ? [{ snapshot: draft.value, state: 'draft' as const }] : [])]
      const version = row.version + kept.length
      const now = new Date()
      // What customers see has changed now, so the screen says it was published now.
      await write(row.ref, { published: published.value, draft: draft.value, version, updatedAt: now, updatedBy: actor.id, ...(live && row.shown ? { publishedAt: now, publishedBy: actor.id } : {}) })
      for (const [index, revision] of kept.entries()) {
        await addRevision(tx, { kind, ref: row.ref, version: row.version + 1 + index, ...revision, staffId: actor.id, note })
      }
      await recordAction(tx, actor, `${kind}.${action}`, kind, row.entityId, { version, ...detail, ...(kind === 'document' ? {} : { id: Number(row.ref) }) })
      changed.push(item)
    }
  }
  return { changed, stayed }
}
