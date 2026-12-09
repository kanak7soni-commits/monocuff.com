import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { formatStamp } from '@/lib/admin-format'
import { auditDetail, inSentence } from '@/lib/admin-orders'
import { auditSubjectHref, staffAuditDetail } from '@/lib/admin-staff'
import { formatFullDate } from '@/lib/dates'
import { ADMIN_PASSWORD } from '@/lib/admin-paths'
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { getStaffMember, type ActivityEntry } from '@/server/admin/staff'
import { AdminSection } from '@/ui/admin/AdminSection'
import { KeyValue } from '@/ui/admin/KeyValue'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Chip, StatusChip } from '@/ui/admin/StatusChip'
import { Timeline } from '@/ui/admin/Timeline'
import { Skeleton } from '@/ui/Skeleton'
import { ROLE_OPTIONS } from '../roles'
import { StaffMemberActions } from '../StaffControls'
import styles from '../staff.module.css'

export const metadata: Metadata = { title: 'Staff member' }

type Params = Promise<{ id: string }>

const CRUMB = { label: 'Staff', href: '/admin/staff' }

/**
 * /admin/staff/<id> (owners only): one staff account. Change role, Reset password, Deactivate or
 * Reactivate, each asked about first (never for one's own account, nor to leave the shop without an
 * active owner); what the account is (role, password, devices signed in), what the person did in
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

function devices(n: number): string {
  return `${n} ${n === 1 ? 'device' : 'devices'}`
}

function ActivityTitle({ entry }: { entry: ActivityEntry }) {
  const href = entry.subject ? auditSubjectHref(entry.entity, entry.entityId) : null
  if (!entry.subject) return <>{entry.label}</>
  return (
    <>
      {entry.label}: {href ? <Link href={href} prefetch={false}>{entry.subject}</Link> : entry.subject}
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
          member.isSelf ? null : (
            <StaffMemberActions
              id={member.id}
              name={member.name}
              role={member.role}
              active={member.active}
              sessions={member.sessions}
              roles={ROLE_OPTIONS}
              lastOwner={lastOwner}
            />
          )
        }
      />

      {member.isSelf ? (
        <p className={styles.note}>
          This is your own account. Another owner can change your role or deactivate it. To change your password, use{' '}
          <Link href={ADMIN_PASSWORD}>Change password</Link>.
        </p>
      ) : lastOwner ? (
        <p className={styles.note}>
          {member.name} is the only active owner, so their role cannot be changed and the account cannot be deactivated. Make someone else an owner
          first.
        </p>
      ) : null}

      <div className={styles.grid}>
        <div className={styles.main}>
          <AdminSection title="What they did" description="Their changes in the office, newest first.">
            <Timeline
              now={now}
              entries={member.activity.map((entry) => ({
                id: entry.id,
                at: entry.createdAt,
                title: <ActivityTitle entry={entry} />,
                detail: entry.entity === 'staff' ? staffAuditDetail(entry.action, entry.detail) : auditDetail(entry.action, entry.detail),
              }))}
              empty="No changes yet."
            />
          </AdminSection>
        </div>
        <aside className={styles.side} aria-label="The account">
          <AdminSection title="Account">
            <KeyValue
              layout="stacked"
              items={[
                { label: 'Email', value: <a href={`mailto:${member.email}`}>{member.email}</a> },
                { label: 'Role', value: ROLE_LABELS[member.role], hint: ROLE_DESCRIPTIONS[member.role] },
                {
                  label: 'Signed in now',
                  value: member.active ? (member.sessions ? `On ${devices(member.sessions)}` : 'Not signed in') : 'Deactivated: cannot sign in',
                },
                {
                  label: 'Password',
                  value: member.mustChangePassword ? 'Temporary' : 'Chosen by them',
                  hint: member.mustChangePassword ? 'They choose their own when they next sign in.' : undefined,
                },
              ]}
            />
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
