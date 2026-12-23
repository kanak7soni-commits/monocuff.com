import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { removeOfficeAddressAction } from '@/app/actions/admin/office-notices'
import { OFFICE_NOTICES } from '@/lib/office-notices'
import { officeAddresses, type OfficeAddress } from '@/server/admin/office-notices'
import { can, settingsReadOnlyLine } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { DataTable } from '@/ui/admin/DataTable'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { AddressDialog } from './AddressDialog'
import styles from './notices.module.css'

export const metadata: Metadata = { title: 'Office notices' }

/**
 * /admin/settings/notices: the addresses in the shop emailed about a new order, a return booked, a
 * refund to pay and a size sold out, each with the notices it receives. Everyone in the office can
 * see it; owners change it.
 */
export default function OfficeNoticesPage() {
  return (
    <>
      <SiteScreenHeader section="settings-notices" />
      <Suspense fallback={<Skeleton lines={8} />}>
        <Addresses />
      </Suspense>
    </>
  )
}

async function Addresses() {
  const staff = await requireStaff('content.view', '/admin/settings/notices')
  const canEdit = can(staff.role, 'settings.edit')
  const rows = await officeAddresses()
  return (
    <>
      {canEdit ? (
        <div className={styles.add}>
          <AddressDialog />
        </div>
      ) : (
        <p className={styles.add}>{settingsReadOnlyLine('settings.edit')}</p>
      )}
      <DataTable<OfficeAddress>
        caption="Addresses that receive notices"
        rows={rows}
        rowKey={(a) => a.email}
        columns={[
          { key: 'email', header: 'Email address', phone: 'title', cell: (a) => <span className={styles.email}>{a.email}</span> },
          {
            key: 'notices',
            header: 'Notices',
            cell: (a) => (OFFICE_NOTICES.every((n) => a[n.key]) ? 'All' : OFFICE_NOTICES.filter((n) => a[n.key]).map((n, i) => (i ? n.label.toLowerCase() : n.label)).join(', ')),
          },
          ...(canEdit
            ? [
                {
                  key: 'actions',
                  header: 'Actions',
                  width: '14rem',
                  cell: (a: OfficeAddress) => (
                    <span className={styles.rowActions}>
                      <AddressDialog address={a} />
                      <ConfirmDialog
                        title={`Remove ${a.email}?`}
                        confirmLabel="Remove address"
                        pendingLabel="Removing"
                        trigger={{ label: 'Remove', variant: 'text', hiddenText: ` ${a.email}` }}
                        hidden={{ email: a.email }}
                        action={removeOfficeAddressAction}
                      >
                        This address will no longer receive notices.
                      </ConfirmDialog>
                    </span>
                  ),
                },
              ]
            : []),
        ]}
        empty="No addresses yet. Add an address to be notified by email when something needs attention."
      />
      <p className={styles.note}>
        Notices give the order, return or size and a link to it, without the customer’s details. They are listed in <Link href="/admin/messages">Messages</Link>. While no email provider is connected, they are saved there and are not sent.
      </p>
    </>
  )
}
