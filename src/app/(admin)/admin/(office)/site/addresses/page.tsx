import type { Metadata } from 'next'
import { Suspense } from 'react'
import { formatStamp } from '@/lib/admin-format'
import { param, type SearchParamsRecord } from '@/lib/admin-query'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { listOldAddresses, type OldAddress } from '@/server/admin/site/addresses'
import { linkChoices } from '@/server/admin/site/paths'
import { linkedPlaces } from '@/server/admin/site/usage'
import { AdminSection } from '@/ui/admin/AdminSection'
import { DataTable } from '@/ui/admin/DataTable'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { AddOldAddress, RemoveOldAddress } from './AddressForms'
import styles from './addresses.module.css'

export const metadata: Metadata = { title: 'Old addresses' }

const PATH = '/admin/site/addresses'

/** What a row says when its address does not send visitors on. */
const STATE_LINES: Record<Exclude<OldAddress['state'], 'open'>, string> = {
  paged: 'Not in use: this address has a page of its own in the shop.',
  closed: 'Shows Page not found while this page is not in the shop.',
}

/**
 * /admin/site/addresses: every address that sends visitors to another page. Those of a page, story,
 * product, category or fabric whose address changed arrive by themselves; managers and owners add
 * others by hand (a short address for a poster, an archived product's: `?from=` fills it in).
 */
export default function OldAddressesPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <SiteScreenHeader section="site-addresses" />
      <Suspense fallback={<Skeleton lines={10} />}>
        <Addresses searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function Addresses({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const staff = await requireStaff('content.view', PATH)
  const from = param(await searchParams, 'from') ?? ''
  const canEdit = can(staff.role, 'content.edit')
  const [choices, linked] = await Promise.all([linkChoices(), canEdit ? linkedPlaces() : null])
  const rows = await listOldAddresses(choices)
  const now = new Date()
  return (
    <>
      {canEdit ? (
        <AdminSection title="Add an address" description="For the address of a product or page no longer in the shop, or a short address for a poster or a parcel, such as /festive.">
          <AddOldAddress key={from} from={from} linkChoices={choices} />
        </AdminSection>
      ) : null}
      <AdminSection title="Addresses" description="When you change the web address of a page, story, product, category or fabric, its old address is added here.">
        <DataTable<OldAddress>
          caption="Old addresses"
          rows={rows}
          rowKey={(row) => row.path}
          empty={<p className={styles.note}>No old addresses yet.</p>}
          isMuted={(row) => row.state !== 'open'}
          columns={[
            { key: 'path', header: 'Old address', width: '28%', phone: 'title', cell: (row) => <span className={styles.address}>{row.path}</span> },
            {
              key: 'target',
              header: 'Opens',
              width: '36%',
              cell: (row) => (
                <span className={styles.target}>
                  {row.name ? <span>{row.name}</span> : null}
                  <span className={row.name ? styles.muted : styles.address}>{row.target}</span>
                  {row.state === 'open' ? null : <span className={styles.muted}>{STATE_LINES[row.state]}</span>}
                </span>
              ),
            },
            { key: 'added', header: 'Added', cell: (row) => `${formatStamp(row.at, now)}${row.by ? `, ${row.by}` : ''}` },
            ...(canEdit ? [{ key: 'remove', header: 'Remove', cell: (row: OldAddress) => <RemoveOldAddress path={row.path} moved={row.reason === 'moved'} places={(row.state === 'open' && linked?.get(row.path)) || []} /> }] : []),
          ]}
        />
      </AdminSection>
    </>
  )
}
