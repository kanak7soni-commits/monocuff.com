import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { formatStamp } from '@/lib/admin-format'
import { withFacts } from '@/lib/site/facts'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { readDocument } from '@/server/admin/site/documents'
import { currentFacts } from '@/server/admin/site/engine'
import { listOfficeStories, type OfficeStoryRow } from '@/server/admin/site/stories'
import { AdminSection } from '@/ui/admin/AdminSection'
import { DataTable } from '@/ui/admin/DataTable'
import { Chip } from '@/ui/admin/StatusChip'
import { Button } from '@/ui/Button'
import { contentDate } from '@/ui/ContentPage'
import { Icon } from '@/ui/Icon'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import styles from '../pages/pages.module.css'
import { OFF_FOR_CUSTOMERS } from '@/lib/admin-sides'
import { getShopScope } from '@/server/site/sides'

export const metadata: Metadata = { title: 'Journal' }

const PATH = '/admin/site/journal'

function storyState(row: OfficeStoryRow): { label: string; tone: 'positive' | 'attention' | 'neutral' } {
  if (row.status === 'published') return row.hasDraft ? { label: 'Unpublished changes', tone: 'attention' } : { label: 'Published', tone: 'positive' }
  return { label: 'Draft', tone: 'neutral' }
}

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
  const [rows, index, facts, scope] = await Promise.all([listOfficeStories(), readDocument('journal.index'), currentFacts(), getShopScope()])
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
                const state = storyState(row)
                // A story stored for women stays editable, off the journal: the shop sells men only.
                if (row.status === 'published' && scope.closed && row.side === scope.closed) return <span className={styles.note}>{OFF_FOR_CUSTOMERS}</span>
                return <Chip tone={state.tone}>{state.label}</Chip>
              },
            },
            { key: 'changed', header: 'Last change', cell: (row) => `${formatStamp(row.updatedAt, now)}${row.updatedBy ? `, ${row.updatedBy}` : ', initial setup'}` },
          ]}
        />
      </AdminSection>

      <AdminSection
        title="Journal page"
        description="The title, introduction and search engine description of /journal."
        actions={<Link href={`${PATH}/intro`}>{canEdit ? 'Edit journal page' : 'View journal page'}</Link>}
      >
        <p>
          <strong>{withFacts(index.value.title, facts)}</strong>. {withFacts(index.value.intro, facts)}
        </p>
        {index.info.hasDraft ? <p className={styles.note}>This page has unpublished changes.</p> : null}
      </AdminSection>
    </>
  )
}
