import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { formatStamp } from '@/lib/admin-format'
import { formatMoment } from '@/lib/dates'
import { withFacts } from '@/lib/site/facts'
import { contentState } from '@/lib/site/versions'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { readDocument } from '@/server/admin/site/documents'
import { currentFacts } from '@/server/admin/site/engine'
import { listOfficeStories, type OfficeStoryRow } from '@/server/admin/site/stories'
import { removedItems } from '@/server/admin/site/removed'
import { AdminSection } from '@/ui/admin/AdminSection'
import { DataTable } from '@/ui/admin/DataTable'
import { Chip } from '@/ui/admin/StatusChip'
import { Button } from '@/ui/Button'
import { contentDate } from '@/ui/ContentPage'
import { Icon } from '@/ui/Icon'
import { Notice } from '@/ui/Notice'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { Removed } from '../pages/Removed'
import styles from '../pages/pages.module.css'
import { OFF_FOR_CUSTOMERS } from '@/lib/admin-sides'
import { getShopScope } from '@/server/site/sides'

export const metadata: Metadata = { title: 'Journal' }

const PATH = '/admin/site/journal'

/**
 * /admin/site/journal: the journal's stories, newest first (the order the journal shows them),
 * with where each stands, its date and who changed it last; the journal's own page (its title and
 * introduction); and, for managers and owners, Add story.
 */
export default function JournalScreen() {
  return (
    <>
      <SiteScreenHeader section="site-journal" />
      <Suspense fallback={<Skeleton lines={12} />}>
        <Stories />
      </Suspense>
    </>
  )
}

async function Stories() {
  const staff = await requireStaff('content.view', PATH)
  const [rows, removed, index, facts, scope] = await Promise.all([listOfficeStories(), removedItems('story'), readDocument('journal.index'), currentFacts(), getShopScope()])
  const canEdit = can(staff.role, 'content.edit')
  const now = new Date()
  return (
    <>
      <div className={styles.lead}>
        <p className={styles.note}>
          Stories are listed by date, newest first. The home page shows the newest four unless you choose others in Site, Home page.
          {canEdit ? null : ' You can view the journal. Only managers and owners can edit it.'}
        </p>
        {canEdit ? (
          <Button href={`${PATH}/new`} icon={<Icon name="plus" size={16} />}>
            Add story
          </Button>
        ) : null}
      </div>

      {index.published.shown ? null : (
        <Notice tone="info" title="The journal is hidden from the shop.">
          <p>
            Customers cannot see its stories or any link to them. To show it, open <Link href={`${PATH}/intro`}>Journal page</Link>.
          </p>
        </Notice>
      )}

      <AdminSection title="Stories">
        <DataTable<OfficeStoryRow>
          caption="Journal stories"
          rows={rows}
          rowKey={(row) => row.id}
          empty={<p className={styles.note}>No stories yet.</p>}
          isMuted={(row) => row.status !== 'published'}
          columns={[
            {
              key: 'title',
              header: 'Story',
              width: '34%',
              phone: 'title',
              cell: (row) => (
                <Link href={`${PATH}/${row.id}`} className={styles.title}>
                  {row.title}
                </Link>
              ),
            },
            { key: 'date', header: 'Date', cell: (row) => contentDate(row.date) },
            { key: 'journal', header: 'Category', cell: (row) => row.category ?? '' },
            {
              key: 'state',
              header: 'Status',
              cell: (row) => {
                const state = contentState({ ...row, isPublished: row.status === 'published' })
                // A story stored for women stays editable, off the journal: the shop sells men only.
                if (row.status === 'published' && scope.closed && row.side === scope.closed) return <span className={styles.note}>{OFF_FOR_CUSTOMERS}</span>
                return (
                  <span className={styles.state}>
                    <Chip tone={state.tone}>{state.label}</Chip>
                    {row.scheduledAt ? <span className={styles.fixed}>{formatMoment(row.scheduledAt, now)}</span> : null}
                  </span>
                )
              },
            },
            { key: 'changed', header: 'Last change', cell: (row) => `${formatStamp(row.updatedAt, now)}${row.updatedBy ? `, ${row.updatedBy}` : ', initial setup'}` },
          ]}
        />
      </AdminSection>

      <Removed kind="story" items={removed} canEdit={canEdit} now={now} />

      <AdminSection
        title="Journal page"
        description="The title and introduction of /journal, whether the journal is shown, and the story categories."
        actions={<Link href={`${PATH}/intro`}>{canEdit ? 'Edit journal page' : 'View journal page'}</Link>}
      >
        <p>
          <strong>{withFacts(index.value.title, facts)}</strong>. {withFacts(index.value.intro, facts)}
        </p>
        {index.info.hasDraft ? <p className={styles.note}>{index.info.scheduledAt ? `This page has changes scheduled for ${formatMoment(index.info.scheduledAt, now)}.` : 'This page has unpublished changes.'}</p> : null}
      </AdminSection>
    </>
  )
}
