import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { formatStamp } from '@/lib/admin-format'
import { formatMoment } from '@/lib/dates'
import { CONTENT_SECTIONS, SECTION_PATHS } from '@/lib/site/content'
import { contentState } from '@/lib/site/versions'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { listOfficePages, type OfficePageRow } from '@/server/admin/site/pages'
import { removedItems } from '@/server/admin/site/removed'
import { AdminSection } from '@/ui/admin/AdminSection'
import { DataTable } from '@/ui/admin/DataTable'
import { Chip } from '@/ui/admin/StatusChip'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { Removed } from './Removed'
import styles from './pages.module.css'

export const metadata: Metadata = { title: 'Pages' }

const PATH = '/admin/site/pages'

/** What each part of the site holds, under its heading. */
const SECTION_LINES = {
  help: 'Delivery, returns, sizes and contact pages. Web addresses start with /help/.',
  legal: 'Terms, privacy, cookies and other legal pages. Web addresses start with /legal/.',
  house: 'Pages about the company. Web addresses start with /about/, except for the fixed pages About and Credits.',
  offers: 'Pages for a festival, a launch or a sale. Web addresses start with /offers/.',
} as const

/**
 * /admin/site/pages: every written page, by the part of the site it is in (Help, Legal,
 * About, Campaign), with where it stands, its address and who changed it last. Managers and owners add a
 * page; everyone in the office can open each to read it. The order of the pages in the footer is
 * set in Menus and footer.
 */
export default function PagesScreen() {
  return (
    <>
      <SiteScreenHeader section="site-pages" />
      <Suspense fallback={<Skeleton lines={14} />}>
        <PagesList />
      </Suspense>
    </>
  )
}

async function PagesList() {
  const staff = await requireStaff('content.view', PATH)
  const [rows, removed] = await Promise.all([listOfficePages(), removedItems('page')])
  const canEdit = can(staff.role, 'content.edit')
  const now = new Date()

  return (
    <>
      <div className={styles.lead}>
        <p className={styles.note}>
          Open a published page to add it to the menu or the footer, or arrange the links in <Link href="/admin/site/menus">Menus and footer</Link>. You can also link to it from a button or from another page.
          {canEdit ? null : ' You can view the pages. Only managers and owners can edit them.'}
        </p>
        {canEdit ? (
          <Button href={`${PATH}/new`} icon={<Icon name="plus" size={16} />}>
            Add page
          </Button>
        ) : null}
      </div>
      {CONTENT_SECTIONS.map((section) => {
        const pages = rows.filter((row) => row.section === section)
        return (
          <AdminSection key={section} title={SECTION_PATHS[section].label} description={SECTION_LINES[section]}>
            <DataTable<OfficePageRow>
              caption={`${SECTION_PATHS[section].label} pages`}
              rows={pages}
              rowKey={(row) => row.id}
              empty={<p className={styles.note}>No pages yet.</p>}
              isMuted={(row) => row.status !== 'published'}
              columns={[
                {
                  key: 'title',
                  header: 'Page',
                  width: '30%',
                  phone: 'title',
                  cell: (row) => (
                    <>
                      <Link href={`${PATH}/${row.id}`} className={styles.title}>
                        {row.title}
                      </Link>
                      {row.unlinked ? <span className={styles.unlinked}>Not linked from anywhere</span> : null}
                    </>
                  ),
                },
                { key: 'href', header: 'Web address', width: '22%', cell: (row) => <span className={styles.address}>{row.href}</span> },
                {
                  key: 'state',
                  header: 'Status',
                  width: '24%',
                  cell: (row) => {
                    const state = contentState({ ...row, isPublished: row.status === 'published' })
                    return (
                      <span className={styles.state}>
                        <Chip tone={state.tone}>{state.label}</Chip>
                        {row.scheduledAt ? <span className={styles.fixed}>{formatMoment(row.scheduledAt, now)}</span> : null}
                        {row.fixed ? <span className={styles.fixed}>Fixed page</span> : null}
                      </span>
                    )
                  },
                },
                { key: 'changed', header: 'Last change', cell: (row) => `${formatStamp(row.updatedAt, now)}${row.updatedBy ? `, ${row.updatedBy}` : ', initial setup'}` },
              ]}
            />
          </AdminSection>
        )
      })}
      <Removed kind="page" items={removed} canEdit={canEdit} now={now} />
    </>
  )
}
