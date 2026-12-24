import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { ADMIN_PASSWORD } from '@/lib/admin-paths'
import { formatDay } from '@/lib/admin-format'
import { canRecover } from '@/server/admin/before-opening'
import { ROLE_LABELS } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { listStaff, type StaffListRow } from '@/server/admin/staff'
import { AdminSection } from '@/ui/admin/AdminSection'
import { DataTable } from '@/ui/admin/DataTable'
import { KeyValue } from '@/ui/admin/KeyValue'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Chip, StatusChip } from '@/ui/admin/StatusChip'
import { Stamp } from '@/ui/admin/Stamp'
import { Skeleton } from '@/ui/Skeleton'
import { ROLE_OPTIONS } from './roles'
import { AddStaffButton } from './StaffControls'
import styles from './staff.module.css'

export const metadata: Metadata = { title: 'Staff' }

const PATH = '/admin/staff'
const DESCRIPTION = 'Staff accounts, roles and permissions.'

/**
 * /admin/staff (owners only): every staff account, active ones first, with Add staff member (a
 * temporary password, shown once). Each name leads to the account's page, where an owner changes
 * the role, resets the password, deactivates or reactivates it, and sees what that person did.
 */
export default function StaffPage() {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Staff" description={DESCRIPTION} />
          <Skeleton lines={8} />
        </>
      }
    >
      <StaffOffice />
    </Suspense>
  )
}

async function StaffOffice() {
  const viewer = await requireStaff('staff.manage', PATH)
  const [rows, secondWayIn] = await Promise.all([listStaff(viewer), canRecover()])
  const now = new Date()
  return (
    <>
      <PageHeader title="Staff" description={DESCRIPTION} actions={<AddStaffButton roles={ROLE_OPTIONS} />} />
      {secondWayIn ? null : (
        <p className={styles.note}>
          There is one owner. Add a second, or create recovery codes under <Link href={ADMIN_PASSWORD}>Change password</Link>, so that you can sign in even if a password is forgotten.
        </p>
      )}
      <DataTable<StaffListRow>
        caption="Staff accounts"
        rows={rows}
        rowKey={(s) => s.id}
        isMuted={(s) => !s.active}
        columns={[
          {
            key: 'name',
            header: 'Name',
            phone: 'title',
            cell: (s) => (
              <span className={styles.person}>
                <Link href={`${PATH}/${s.id}`} className={styles.name}>
                  {s.name}
                </Link>
                {s.id === viewer.id ? <span className={styles.muted}>You</span> : null}
              </span>
            ),
          },
          // Straight after the name: on phones both share the row's first line.
          {
            key: 'status',
            header: 'Status',
            phone: 'title',
            cell: (s) => (
              <span className={styles.chips}>
                <StatusChip kind="staff" status={s.active ? 'active' : 'inactive'} />
                {s.active && s.mustChangePassword ? <Chip tone="attention">Temporary password</Chip> : null}
              </span>
            ),
          },
          { key: 'role', header: 'Role', cell: (s) => ROLE_LABELS[s.role] },
          { key: 'email', header: 'Email', cell: (s) => <span className={styles.email}>{s.email}</span> },
          {
            key: 'last',
            header: 'Last signed in',
            cell: (s) => (s.lastSignInAt ? <Stamp at={s.lastSignInAt} now={now} /> : <span className={styles.muted}>Never</span>),
          },
          { key: 'added', header: 'Added', phone: 'hide', cell: (s) => formatDay(s.createdAt, now) },
        ]}
        empty="No staff accounts."
      />

      <AdminSection title="Roles and permissions" className={styles.rolesSection}>
        <KeyValue items={ROLE_OPTIONS.map((r) => ({ label: r.label, value: r.description }))} />
      </AdminSection>
    </>
  )
}
