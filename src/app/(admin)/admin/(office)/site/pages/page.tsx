import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { formatStamp } from '@/lib/admin-format'
import { CONTENT_SECTIONS, SECTION_PATHS } from '@/lib/site/content'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { listOfficePages, type OfficePageRow } from '@/server/admin/site/pages'
import { AdminSection } from '@/ui/admin/AdminSection'
import { DataTable } from '@/ui/admin/DataTable'
import { Chip } from '@/ui/admin/StatusChip'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import styles from './pages.module.css'

export const metadata: Metadata = { title: 'Pages' }

const PATH = '/admin/site/pages'

/** What each part of the site holds, under its heading. */
const SECTION_LINES = {
  help: 'Delivery, returns, sizes and contact pages. Web addresses start with /help/.',
  legal: 'Terms, privacy, cookies and other legal pages. Web addresses start with /legal/.',
  house: 'Pages about the company. Web addresses start with /about/, except for the fixed pages About and Credits.',
} as const

/** Where a page stands, in words, with its chip's tone. */
function pageState(row: { status: 'draft' | 'published'; hasDraft: boolean }): { label: string; tone: 'positive' | 'attention' | 'neutral' } {
  if (row.status === 'published') return row.hasDraft ? { label: 'Unpublished changes', tone: 'attention' } : { label: 'Published', tone: 'positive' }
  return { label: 'Draft', tone: 'neutral' }
}

/**
 * /admin/site/pages: every written page, by the part of the site it is in (Help, Legal, The
 * house), with where it stands, its address and who changed it last. Managers and owners add a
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
  const rows = await listOfficePages()
  const canEdit = can(staff.role, 'content.edit')
  const now = new Date()

  return (
    <>
      <div className={styles.lead}>
        <p className={styles.note}>
          To show a new page in the footer, add a link to it in <Link href="/admin/site/menus">Menus and footer</Link>. You can also link to it from a button or from another page.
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
                    <Link href={`${PATH}/${row.id}`} className={styles.title}>
                      {row.title}
                    </Link>
                  ),
                },
                { key: 'href', header: 'Web address', width: '22%', cell: (row) => <span className={styles.address}>{row.href}</span> },
                {
                  key: 'state',
                  header: 'Status',
                  width: '24%',
                  cell: (row) => {
                    const state = pageState(row)
                    return (
                      <span className={styles.state}>
                        <Chip tone={state.tone}>{state.label}</Chip>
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
    </>
  )
}
