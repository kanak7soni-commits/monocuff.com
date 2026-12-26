import type { Metadata } from 'next'
import { Suspense } from 'react'
import { draftLine, historyRows } from '@/lib/site/versions'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { loadDocumentEditor } from '@/server/admin/site/editor'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../../_shell/SiteScreen'
import { JournalIndexEditor } from './JournalIndexEditor'

export const metadata: Metadata = { title: 'Journal page' }

/**
 * /admin/site/journal/intro: the journal page (the journal.index document): whether the journal is on
 * the shop, its title, introduction and description for search engines, and the kinds of story, with
 * a draft, Preview and versions.
 */
export default function JournalIntroScreen() {
  return (
    <>
      <SiteScreenHeader section="site-journal" title="Journal page" trail={[{ label: 'Journal', href: '/admin/site/journal' }, { label: 'Journal page' }]} shopHref="/journal" />
      <Suspense fallback={<Skeleton lines={10} />}>
        <Editor />
      </Suspense>
    </>
  )
}

async function Editor() {
  const staff = await requireStaff('content.view', '/admin/site/journal/intro')
  const { document, history, context } = await loadDocumentEditor('journal.index')
  const canEdit = can(staff.role, 'content.edit')
  return (
    <JournalIndexEditor
      value={document.value}
      version={document.info.version}
      state={draftLine(document.info)}
      hasDraft={document.info.hasDraft}
      scheduledAt={document.info.scheduledAt?.toISOString() ?? null}
      facts={context.facts}
      history={historyRows(history)}
      readOnly={canEdit ? null : 'You can view the journal page. Only managers and owners can edit it.'}
      staffId={staff.id}
    />
  )
}
