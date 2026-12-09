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

const JOURNALS = { women: 'Women’s journal', men: 'Men’s journal', both: 'Women and men' } as const

function storyState(row: OfficeStoryRow): { label: string; tone: 'positive' | 'attention' | 'neutral' } {
  if (row.status === 'published') return row.hasDraft ? { label: 'On the journal, draft waiting', tone: 'attention' } : { label: 'On the journal', tone: 'positive' }
  return { label: 'Not on the journal', tone: 'neutral' }
}

/**
 * /admin/site/journal: the journal's stories, newest first (the order the journal shows them),
 * with where each stands, its date and who changed it last; the journal's own page (its title and
 * introduction); and, for managers and owners, Add a story.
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
          The journal shows its stories newest first, by their date. The home pages show the newest four for their side unless chosen in Home pages.
          {canEdit ? null : ' You can see the journal but not change it. Managers and owners can.'}
        </p>
        {canEdit ? (
          <Button href={`${PATH}/new`} icon={<Icon name="plus" size={16} />}>
            Add a story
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
            { key: 'journal', header: 'Journal', cell: (row) => [row.side ? JOURNALS[row.side] : null, row.category].filter(Boolean).join(', ') },
            {
              key: 'state',
              header: 'On the journal',
              cell: (row) => {
                const state = storyState(row)
                // A story for the side that is off stays editable, off the journal (spec/SIDES.md §20.7).
                if (row.status === 'published' && scope.closed && row.side === scope.closed) return <span className={styles.note}>{OFF_FOR_CUSTOMERS}</span>
                return <Chip tone={state.tone}>{state.label}</Chip>
              },
            },
            { key: 'changed', header: 'Last change', cell: (row) => `${formatStamp(row.updatedAt, now)}${row.updatedBy ? `, ${row.updatedBy}` : ', loaded with the shop'}` },
          ]}
        />
      </AdminSection>

      <AdminSection
        title="The journal’s page"
        description="The title and introduction at the top of /journal, and its description for search engines."
        actions={<Link href={`${PATH}/intro`}>{canEdit ? 'Change the journal’s page' : 'Read the journal’s page'}</Link>}
      >
        <p>
          <strong>{withFacts(index.value.title, facts)}</strong>. {withFacts(index.value.intro, facts)}
        </p>
        {index.info.hasDraft ? <p className={styles.note}>A draft is waiting to be published.</p> : null}
      </AdminSection>
    </>
  )
}
