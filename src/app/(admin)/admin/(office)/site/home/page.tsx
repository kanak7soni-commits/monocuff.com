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
import { notOnShopLine, OFF_FOR_CUSTOMERS } from '@/lib/admin-sides'
import { getShopScope } from '@/server/site/sides'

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
 * /admin/site/home: the two home pages and the bands they share, each with where it stands and who
 * changed it last, and what on the page comes from elsewhere (the catalogue, the settings).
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
  const [women, men, bands, scope] = await Promise.all([readDocument('home.women'), readDocument('home.men'), readDocument('home.bands'), getShopScope()])
  const now = new Date()
  const rows: Row[] = [
    { key: 'women', label: 'Women’s home page', what: 'Photograph, headline, paragraph and links, the look, the photograph beside Shop by category, the gifts and the journal band.', href: `${PATH}/women`, shopHref: '/women', info: women.info },
    { key: 'men', label: 'Men’s home page', what: 'The same parts for the Men home page.', href: `${PATH}/men`, shopHref: '/men', info: men.info },
    { key: 'bands', label: 'Gifting and atelier bands', what: 'On both home pages: the gifting band’s words and whether it shows, and the atelier band.', href: `${PATH}/bands`, shopHref: '/women#home-gifts', info: bands.info },
  ]
  return (
    <>
      <div className={styles.lead}>
        <p className={styles.note}>
          Each home page is changed as a draft: save it, preview the real page with it, then publish. New in, the categories and their counts, Shop by fabric and Our services follow the catalogue and
          the store’s settings by themselves.
        </p>
      </div>
      <AdminSection title="The home pages">
        <DataTable<Row>
          caption="Home pages and the bands they share"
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
                // The closed side's home page stays editable, off the shop (spec/SIDES.md §20.7).
                return row.key === scope.closed ? (
                  <span className={styles.note}>{OFF_FOR_CUSTOMERS}</span>
                ) : (
                  <Chip tone={state.tone}>{state.label}</Chip>
                )
              },
            },
            { key: 'changed', header: 'Last change', cell: (row) => (row.info.updatedBy ? `${formatStamp(row.info.updatedAt, now)}, ${row.info.updatedBy}` : 'Loaded with the shop') },
            { key: 'shop', header: 'On the shop', cell: (row) => (row.key === scope.closed ? <span className={styles.note}>{notOnShopLine(scope.closed)}</span> : <ViewOnShop href={row.shopHref} label="View" />) },
          ]}
        />
      </AdminSection>
    </>
  )
}
