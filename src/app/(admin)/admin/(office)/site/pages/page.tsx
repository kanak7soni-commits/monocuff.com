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
import { worthReadingFor } from '@/server/admin/site/sides'
import { getShopScope } from '@/server/site/sides'

export const metadata: Metadata = { title: 'Pages' }

const PATH = '/admin/site/pages'

/** What each part of the site holds, under its heading. */
const SECTION_LINES = {
  help: 'Delivery, returns, sizes and how to reach us. Their addresses start /help/.',
  legal: 'Terms, privacy, cookies and the other legal pages. Their addresses start /legal/.',
  house: 'About the house, the atelier, careers, and the four fixed pages: About, Fittings & repairs, Gift cards and Credits.',
} as const

/** Where a page stands, in words, with its chip's tone. */
function pageState(row: { status: 'draft' | 'published'; hasDraft: boolean }): { label: string; tone: 'positive' | 'attention' | 'neutral' } {
  if (row.status === 'published') return row.hasDraft ? { label: 'On the shop, draft waiting', tone: 'attention' } : { label: 'On the shop', tone: 'positive' }
  return { label: 'Not on the shop', tone: 'neutral' }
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
  const [rows, scope] = await Promise.all([listOfficePages(), getShopScope()])
  const canEdit = can(staff.role, 'content.edit')
  // While a side is off, "Worth reading again" is noted on the pages it concerns (spec/SIDES.md §20.7).
  const worth = scope.closed ? await worthReadingFor(scope.closed) : []
  const notesFor = (id: number) => worth.filter((w) => w.href === `${PATH}/${id}`)
  const now = new Date()

  return (
    <>
      <div className={styles.lead}>
        <p className={styles.note}>
          The footer lists these pages in the order set in <Link href="/admin/site/menus">Menus and footer</Link>. A page added here can be linked from there, from a button or from another
          page’s words.
          {canEdit ? null : ' You can see the pages but not change them. Managers and owners can.'}
        </p>
        {canEdit ? (
          <Button href={`${PATH}/new`} icon={<Icon name="plus" size={16} />}>
            Add a page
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
              empty={<p className={styles.note}>No pages here yet.</p>}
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
                      {notesFor(row.id).map((note) => (
                        <span key={note.text} className={styles.note}>
                          {' '}
                          Worth reading again: {note.text.replace(/^[^:]+: /, '')}
                        </span>
                      ))}
                    </>
                  ),
                },
                { key: 'href', header: 'Address', width: '22%', cell: (row) => <span className={styles.address}>{row.href}</span> },
                {
                  key: 'state',
                  header: 'On the shop',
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
                { key: 'changed', header: 'Last change', cell: (row) => `${formatStamp(row.updatedAt, now)}${row.updatedBy ? `, ${row.updatedBy}` : ', loaded with the shop'}` },
              ]}
            />
          </AdminSection>
        )
      })}
    </>
  )
}
