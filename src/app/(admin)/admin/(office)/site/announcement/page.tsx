import type { Metadata } from 'next'
import { Suspense } from 'react'
import { draftLine, historyRows } from '@/lib/site/versions'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { loadDocumentEditor } from '@/server/admin/site/editor'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { AnnouncementEditor } from './AnnouncementEditor'

export const metadata: Metadata = { title: 'Announcement' }

/**
 * /admin/site/announcement: the line above the header on every page of the shop. The worked
 * example of a site editor (src/server/site/README.md): the header says what it changes and links
 * to the shop; the editor reads the document, its version and history and the facts at request
 * time, inside Suspense; everyone in the office can see it, managers and owners change it.
 */
export default function AnnouncementPage() {
  return (
    <>
      <SiteScreenHeader section="site-announcement" />
      <Suspense fallback={<Skeleton lines={12} />}>
        <Editor />
      </Suspense>
    </>
  )
}

async function Editor() {
  const staff = await requireStaff('content.view', '/admin/site/announcement')
  const { document, history, context } = await loadDocumentEditor('settings.announcement')
  const canEdit = can(staff.role, 'content.edit')
  return (
    <AnnouncementEditor
      value={document.value}
      version={document.info.version}
      state={document.info.hasDraft ? draftLine(document.info) : canEdit ? 'Changes appear in the shop as soon as you save.' : 'This is the current announcement.'}
      facts={context.facts}
      paths={context.paths}
      now={new Date().toISOString()}
      history={historyRows(history, document.info.version)}
      readOnly={canEdit ? null : 'You can view the announcement. Only managers and owners can edit it.'}
    />
  )
}
