import type { Metadata } from 'next'
import Link from 'next/link'
import { formatStamp } from '@/lib/admin-format'
import { formatMoment } from '@/lib/dates'
import { requireStaff } from '@/server/admin/session'
import { draftsWaiting } from '@/server/admin/site/waiting'
import { AdminSection } from '@/ui/admin/AdminSection'
import { DataTable } from '@/ui/admin/DataTable'
import { GroupOverview } from '../_shell/GroupOverview'

export const metadata: Metadata = { title: 'Site' }

/** /admin/site: the drafts waiting to be published, then the Site screens (home page, collections, pages, journal, menus, announcement, photographs). */
export default function SitePage() {
  return (
    <GroupOverview group="site">
      <Drafts />
    </GroupOverview>
  )
}

async function Drafts() {
  await requireStaff('content.view', '/admin/site')
  const now = new Date()
  const drafts = await draftsWaiting()
  if (!drafts.length) return null
  return (
    <AdminSection title="Drafts waiting" description="Changes that are not in the shop yet, latest first.">
      <DataTable
        caption="Drafts waiting"
        rows={drafts}
        rowKey={(draft) => draft.officeHref}
        columns={[
          { key: 'draft', header: 'Draft', phone: 'title', cell: (draft) => <Link href={draft.officeHref}>{draft.label}</Link> },
          { key: 'saved', header: 'Saved', cell: (draft) => `${formatStamp(draft.updatedAt, now)}${draft.updatedBy ? ` by ${draft.updatedBy}` : ''}` },
          { key: 'when', header: 'Publication', cell: (draft) => (draft.scheduledAt ? `Scheduled for ${formatMoment(draft.scheduledAt, now)}` : 'Not scheduled') },
          {
            key: 'preview',
            header: 'Preview',
            cell: (draft) =>
              draft.previewHref ? (
                <a href={draft.previewHref} target="_blank" rel="noopener">
                  Preview<span className="visually-hidden"> {draft.label}</span>
                </a>
              ) : (
                'Open the draft to preview it'
              ),
          },
        ]}
      />
    </AdminSection>
  )
}
