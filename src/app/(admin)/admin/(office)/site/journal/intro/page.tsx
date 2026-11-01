import type { Metadata } from 'next'
import { Suspense } from 'react'
import { draftLine, historyRows } from '@/lib/site/versions'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { loadDocumentEditor } from '@/server/admin/site/editor'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../../_shell/SiteScreen'
import { JournalIndexEditor } from './JournalIndexEditor'

export const metadata: Metadata = { title: 'The journal’s page' }

/**
 * /admin/site/journal/intro: the journal page's own words (the journal.index document): its title,
 * introduction and description for search engines, with a draft, Preview and versions.
 */
export default function JournalIntroScreen() {
  return (
    <>
      <SiteScreenHeader section="site-journal" title="The journal’s page" trail={[{ label: 'Journal', href: '/admin/site/journal' }, { label: 'The journal’s page' }]} shopHref="/journal" />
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
      facts={context.facts}
      history={historyRows(history, document.info.version)}
      readOnly={canEdit ? null : 'You can read the journal’s page but not change it. Managers and owners can.'}
    />
  )
}
