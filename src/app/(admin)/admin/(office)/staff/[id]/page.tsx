import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { signOutStaffDeviceAction } from '@/app/actions/admin/staff'
import { formatStamp } from '@/lib/admin-format'
import { historyDetail } from '@/lib/admin-history'
import { inSentence } from '@/lib/admin-orders'
import { staffAuditDetail } from '@/lib/admin-staff'
import { formatFullDate } from '@/lib/dates'
import { ADMIN_PASSWORD } from '@/lib/admin-paths'
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { titleOf } from '@/server/admin/titles'
import { getStaffMember, type ActivityEntry } from '@/server/admin/staff'
import { AdminSection } from '@/ui/admin/AdminSection'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { KeyValue } from '@/ui/admin/KeyValue'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Chip, StatusChip } from '@/ui/admin/StatusChip'
import { Timeline } from '@/ui/admin/Timeline'
import { Skeleton } from '@/ui/Skeleton'
import { ROLE_OPTIONS } from '../roles'
import { EditStaffButton, StaffMemberActions } from '../StaffControls'
import styles from '../staff.module.css'

/** Named in the browser tab, so several open at once can be told apart. */
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  return titleOf('staff', (await params).id, 'Staff member', (name) => `${name}, staff member`)
}

type Params = Promise<{ id: string }>

const CRUMB = { label: 'Staff', href: '/admin/staff' }

/**
 * /admin/staff/<id> (owners only): one staff account. Edit details, Change role, Reset password, Deactivate or
 * Reactivate, each asked about first (never for one's own account, nor to leave the shop without an
 * active owner); what the account is (role, password), the devices signed in, each with Sign out, what the person did in
 * the office, and the changes made to the account and by whom.
 */
export default function StaffMemberPage({ params }: { params: Params }) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Staff member" breadcrumbs={[CRUMB, { label: 'Staff member' }]} />
          <Skeleton lines={10} />
        </>
      }
    >
      <StaffMemberOffice params={params} />
    </Suspense>
  )
}

function ActivityTitle({ entry }: { entry: ActivityEntry }) {
  if (!entry.subject) return <>{entry.label}</>
  return (
    <>
      {entry.label}: {entry.href ? <Link href={entry.href} prefetch={false}>{entry.subject}</Link> : entry.subject}
    </>
  )
}

async function StaffMemberOffice({ params }: { params: Params }) {
  const { id } = await params
  const viewer = await requireStaff('staff.manage', `/admin/staff/${encodeURIComponent(id)}`)
  const member = await getStaffMember(viewer, id)
  if (!member) notFound()
  const now = new Date()
  // The only active owner: their role and account cannot be taken away (the server checks again).
  const lastOwner = member.active && member.role === 'owner' && member.activeOwners <= 1

  return (
    <>
      <PageHeader
        breadcrumbs={[CRUMB, { label: member.name }]}
        title={member.name}
        status={
          <>
            <StatusChip kind="staff" status={member.active ? 'active' : 'inactive'} />
            {member.active && member.mustChangePassword ? <Chip tone="attention">Temporary password</Chip> : null}
          </>
        }
        description={`${ROLE_LABELS[member.role]}. Added ${formatFullDate(member.createdAt)}. ${
          member.lastSignInAt ? `Last signed in ${inSentence(formatStamp(member.lastSignInAt, now))}.` : 'Not signed in yet.'
        }`}
        actions={
          <div className={styles.actions}>
            <EditStaffButton id={member.id} name={member.name} email={member.email} />
            {member.isSelf ? null : (
              <StaffMemberActions
                id={member.id}
                name={member.name}
                role={member.role}
                active={member.active}
                sessions={member.sessions}
                roles={ROLE_OPTIONS}
                lastOwner={lastOwner}
              />
            )}
          </div>
        }
      />

      {member.isSelf ? (
        <p className={styles.note}>
          This is your own account. Only another owner can change your role or deactivate it. To change your password{member.role === 'owner' ? ' or create recovery codes' : ''}, use{' '}
          <Link href={ADMIN_PASSWORD}>Change password</Link>.
        </p>
      ) : lastOwner ? (
        <p className={styles.note}>
          {member.name} is the only active owner, so their role cannot be changed and the account cannot be deactivated. Assign another owner
          first.
        </p>
      ) : null}

      <div className={styles.grid}>
        <div className={styles.main}>
          <AdminSection title="Activity" description="Changes made in the office, newest first.">
            <Timeline
              now={now}
              entries={member.activity.map((entry) => ({
                id: entry.id,
                at: entry.createdAt,
                title: <ActivityTitle entry={entry} />,
                detail: historyDetail(entry.entity, entry.action, entry.detail, entry.createdAt),
              }))}
              empty="No changes yet."
            />
          </AdminSection>
        </div>
        <aside className={styles.side} aria-label="Account details">
          <AdminSection title="Account">
            <KeyValue
              layout="stacked"
              items={[
                { label: 'Email', value: <a href={`mailto:${member.email}`}>{member.email}</a> },
                { label: 'Role', value: ROLE_LABELS[member.role], hint: ROLE_DESCRIPTIONS[member.role] },
                {
                  label: 'Password',
                  value: member.mustChangePassword ? 'Temporary' : 'Set by the staff member',
                  hint: member.mustChangePassword ? 'Must be changed at the next sign-in.' : undefined,
                },
              ]}
            />
          </AdminSection>
          <AdminSection title="Signed in on">
            {member.signedInOn.length ? (
              <ul className={styles.devices}>
                {member.signedInOn.map((device) => (
                  <li key={device.id} className={styles.device}>
                    <span>
                      {device.browser}
                      <span className={styles.seen}>
                        {device.current ? 'This device' : `Last used ${inSentence(formatStamp(device.lastSeenAt, now))}`}
                      </span>
                    </span>
                    {device.current ? null : (
                      <ConfirmDialog
                        // Two devices often have the same browser, so the button gives the time as well.
                        trigger={{ label: 'Sign out', variant: 'text', hiddenText: ` of ${device.browser}, last used ${inSentence(formatStamp(device.lastSeenAt, now))}` }}
                        title={`Sign out of ${device.browser}?`}
                        confirmLabel="Sign out"
                        pendingLabel="Signing out"
                        hidden={{ id: member.id, session: device.id }}
                        action={signOutStaffDeviceAction}
                      >
                        <p>{member.isSelf ? 'You' : member.name} will need to sign in again on this device. Signed in {inSentence(formatStamp(device.signedInAt, now))}.</p>
                      </ConfirmDialog>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.muted}>Not signed in.</p>
            )}
          </AdminSection>
          <AdminSection title="Changes to this account">
            <Timeline
              now={now}
              entries={member.changes.map((entry) => ({
                id: entry.id,
                at: entry.createdAt,
                title: entry.label,
                by: entry.staff.id === member.id ? null : entry.staff.name,
                detail: staffAuditDetail(entry.action, entry.detail),
              }))}
              empty="No changes yet."
            />
          </AdminSection>
        </aside>
      </div>
    </>
  )
}
