import 'server-only'

import { documentDefinition, isDocumentKey } from '@/lib/site/documents'
import { documentRows, pageRows, storyRows } from '../../site/rows'
import { currentFacts, readableTitle, staffNames } from './engine'

/** A draft that is not in the shop yet: what it is, where to open it and where to preview it. */
export interface WaitingDraft {
  /** "Delivery (page)", "Menus and footer". */
  label: string
  officeHref: string
  /** Its preview in a tab of its own; null when its editor shows it (the words of the messages). */
  previewHref: string | null
  updatedAt: Date
  updatedBy: string | null
  /** When it will be published by itself; null when it waits for someone to publish it. */
  scheduledAt: Date | null
}

/** Where a document's draft is seen. */
const PREVIEWS: Record<string, string | null> = {
  'home.men': '/admin/preview/home/men',
  collections: '/admin/preview/collections/men/new-in?from=shared',
  'journal.index': '/admin/preview/journal',
  'settings.menus': '/admin/preview/menus',
  messages: null,
}

/** Every draft of the site's documents, pages and stories, the latest changed first. */
export async function draftsWaiting(): Promise<WaitingDraft[]> {
  const [documents, pages, stories, facts] = await Promise.all([documentRows(), pageRows(), storyRows(), currentFacts()])
  const found = [
    ...documents.flatMap((row) => {
      const definition = isDocumentKey(row.key) ? documentDefinition(row.key) : null
      const previewHref = PREVIEWS[row.key]
      return row.draft === null || !definition || definition.dormant || previewHref === undefined ? [] : [{ row, label: definition.label, officeHref: definition.officeHref, previewHref }]
    }),
    ...pages.flatMap((row) => (row.draft === null ? [] : [{ row, label: `${readableTitle(row.draft, facts) || row.href} (page)`, officeHref: `/admin/site/pages/${row.id}`, previewHref: `/admin/preview/pages/${row.id}` }])),
    ...stories.flatMap((row) => (row.draft === null ? [] : [{ row, label: `${readableTitle(row.draft, facts) || row.slug} (journal story)`, officeHref: `/admin/site/journal/${row.id}`, previewHref: `/admin/preview/stories/${row.id}` }])),
  ]
  const names = await staffNames(found.map(({ row }) => row.updatedBy))
  return found
    .map(({ row, ...draft }) => ({ ...draft, updatedAt: row.updatedAt, updatedBy: row.updatedBy ? (names.get(row.updatedBy) ?? null) : null, scheduledAt: row.scheduledAt }))
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
}
