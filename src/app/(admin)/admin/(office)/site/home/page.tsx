import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { formatStamp } from '@/lib/admin-format'
import { requireStaff } from '@/server/admin/session'
import { readDocument } from '@/server/admin/site/documents'
import type { VersionInfo } from '@/server/admin/site/engine'
import { AdminSection } from '@/ui/admin/AdminSection'
import { DataTable } from '@/ui/admin/DataTable'
import { Chip } from '@/ui/admin/StatusChip'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader, ViewOnShop } from '../../_shell/SiteScreen'
import styles from './editor.module.css'

export const metadata: Metadata = { title: 'Home page' }

const PATH = '/admin/site/home'

interface Row {
  key: string
  label: string
  what: string
  href: string
  shopHref: string
  info: VersionInfo
}

function stateOf(info: VersionInfo): { label: string; tone: 'positive' | 'attention' } {
  return info.hasDraft ? { label: 'Unpublished changes', tone: 'attention' } : { label: 'Published', tone: 'positive' }
}

/**
 * /admin/site/home: the home page and its bands (Why choose us and the services section), each with where it stands and
 * who changed it last, and what on the page comes from elsewhere (the catalogue, the settings). The
 * shop sells men only, so its home page is the men's (home.men); the women's document is dormant
 * and has no editor.
 */
export default function HomePagesScreen() {
  return (
    <>
      <SiteScreenHeader section="site-home" />
      <Suspense fallback={<Skeleton lines={8} />}>
        <Pages />
      </Suspense>
    </>
  )
}

async function Pages() {
  await requireStaff('content.view', PATH)
  const [men, bands] = await Promise.all([readDocument('home.men'), readDocument('home.bands')])
  const now = new Date()
  const rows: Row[] = [
    { key: 'men', label: 'Main content', what: 'Main photograph, headline, paragraph and links, Shop the look, Shop by category, featured fabric and journal stories.', href: `${PATH}/men`, shopHref: '/', info: men.info },
    { key: 'bands', label: 'Why choose us and services', what: 'Reasons to choose the store, and delivery, returns and size assistance.', href: `${PATH}/bands`, shopHref: '/#home-services', info: bands.info },
  ]
  return (
    <>
      <div className={styles.lead}>
        <p className={styles.note}>
          Save your changes as a draft, preview them, then publish. New in, categories and fabric details update automatically from the catalogue.
        </p>
      </div>
      <AdminSection title="Home page sections">
        <DataTable<Row>
          caption="Home page sections"
          rows={rows}
          rowKey={(row) => row.key}
          columns={[
            {
              key: 'page',
              header: 'Section',
              width: '40%',
              phone: 'title',
              cell: (row) => (
                <span className={styles.group}>
                  <Link href={row.href} className={styles.rowTitle}>
                    {row.label}
                  </Link>
                  <span className={styles.note}>{row.what}</span>
                </span>
              ),
            },
            {
              key: 'state',
              header: 'Status',
              cell: (row) => {
                const state = stateOf(row.info)
                return <Chip tone={state.tone}>{state.label}</Chip>
              },
            },
            { key: 'changed', header: 'Last change', cell: (row) => (row.info.updatedBy ? `${formatStamp(row.info.updatedAt, now)}, ${row.info.updatedBy}` : 'Initial setup') },
            { key: 'shop', header: 'Shop', cell: (row) => <ViewOnShop href={row.shopHref} label="View" /> },
          ]}
        />
      </AdminSection>
    </>
  )
}
