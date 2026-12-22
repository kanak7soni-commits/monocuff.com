import 'server-only'

import { eq } from 'drizzle-orm'
import type { Tx } from '../../db/client'
import { contentPages, journalStories, siteDocuments } from '../../db/schema'
import { recordAction } from '../audit'
import { addRevision, type Actor, type RevisionKind } from './engine'

/** A document, page or story that a change across the site altered. */
export interface Rewritten {
  kind: RevisionKind
  /** The document's key, or the page's or story's id. */
  ref: string
}

/**
 * One change made to everything written in the office at once (an address that moved, a collection
 * renamed, a photograph replaced): `change` gets each stored document, page and story, published and draft in turn, and
 * answers the same value when there is nothing to change in it. What it alters stays published or a
 * draft as it was, is kept as a version with `note` and is audited (`<kind>.<action>`). Expiring
 * what the shop has cached is left to the caller, once the transaction is done.
 */
export async function rewriteContent(
  tx: Tx,
  actor: Actor,
  change: (value: unknown, item: Rewritten) => unknown,
  { action, note, detail }: { action: 'links_followed' | 'links_renamed' | 'photograph_replaced'; note: string; detail: Record<string, unknown> },
): Promise<Rewritten[]> {
  const tables: { kind: RevisionKind; rows: { ref: string; entityId: string; version: number; shown: boolean; published: unknown; draft: unknown }[]; write: (ref: string, change: Record<string, unknown>) => Promise<unknown> }[] = [
    {
      kind: 'document',
      rows: (await tx.select().from(siteDocuments).for('update')).map((row) => ({ ...row, ref: row.key, entityId: row.key, shown: true })),
      write: (ref, next) => tx.update(siteDocuments).set(next).where(eq(siteDocuments.key, ref)),
    },
    {
      kind: 'page',
      rows: (await tx.select().from(contentPages).for('update')).map((row) => ({ ...row, ref: String(row.id), entityId: row.href, shown: row.status === 'published' })),
      write: (ref, next) => tx.update(contentPages).set(next).where(eq(contentPages.id, Number(ref))),
    },
    {
      kind: 'story',
      rows: (await tx.select().from(journalStories).for('update')).map((row) => ({ ...row, ref: String(row.id), entityId: row.slug, shown: row.status === 'published' })),
      write: (ref, next) => tx.update(journalStories).set(next).where(eq(journalStories.id, Number(ref))),
    },
  ]
  const done: Rewritten[] = []
  for (const { kind, rows, write } of tables) {
    for (const row of rows) {
      const item = { kind, ref: row.ref }
      const published = change(row.published, item)
      const draft = change(row.draft, item)
      const live = published !== row.published
      if (!live && draft === row.draft) continue
      // A version for each of the two that changed: what the shop shows, then the draft.
      const kept = [...(live ? [{ snapshot: published, state: 'published' as const }] : []), ...(draft !== row.draft ? [{ snapshot: draft, state: 'draft' as const }] : [])]
      const version = row.version + kept.length
      const now = new Date()
      // What customers see has changed now, so the screen says it was published now.
      await write(row.ref, { published, draft, version, updatedAt: now, updatedBy: actor.id, ...(live && row.shown ? { publishedAt: now, publishedBy: actor.id } : {}) })
      for (const [index, revision] of kept.entries()) {
        await addRevision(tx, { kind, ref: row.ref, version: row.version + 1 + index, ...revision, staffId: actor.id, note })
      }
      await recordAction(tx, actor, `${kind}.${action}`, kind, row.entityId, { version, ...detail, ...(kind === 'document' ? {} : { id: Number(row.ref) }) })
      done.push(item)
    }
  }
  return done
}
