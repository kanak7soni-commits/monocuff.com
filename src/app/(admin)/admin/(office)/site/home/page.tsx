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

export const metadata: Metadata = { title: 'Home pages' }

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
  return info.hasDraft ? { label: 'On the shop, draft waiting', tone: 'attention' } : { label: 'On the shop', tone: 'positive' }
}

/**
 * /admin/site/home: the home page and its bands (the making band and Our services), each with where it stands and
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
    { key: 'men', label: 'Home page', what: 'The picture, the neck label, headline, paragraph and links, the look, the photograph beside Shop by category, the fabric story and the journal band.', href: `${PATH}/men`, shopHref: '/', info: men.info },
    { key: 'bands', label: 'Our services', what: 'The making band (its title and facts) and Our services (delivery, returns and help with size), near the foot of the home page.', href: `${PATH}/bands`, shopHref: '/#home-services', info: bands.info },
  ]
  return (
    <>
      <div className={styles.lead}>
        <p className={styles.note}>
          Each home page is changed as a draft: save it, preview the real page with it, then publish. New in, the categories and their counts and the fabric story’s words follow the catalogue by
          themselves.
        </p>
      </div>
      <AdminSection title="The home page">
        <DataTable<Row>
          caption="The home page and its bands"
          rows={rows}
          rowKey={(row) => row.key}
          columns={[
            {
              key: 'page',
              header: 'Page',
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
              header: 'Where it stands',
              cell: (row) => {
                const state = stateOf(row.info)
                return <Chip tone={state.tone}>{state.label}</Chip>
              },
            },
            { key: 'changed', header: 'Last change', cell: (row) => (row.info.updatedBy ? `${formatStamp(row.info.updatedAt, now)}, ${row.info.updatedBy}` : 'Loaded with the shop') },
            { key: 'shop', header: 'On the shop', cell: (row) => <ViewOnShop href={row.shopHref} label="View" /> },
          ]}
        />
      </AdminSection>
    </>
  )
}
