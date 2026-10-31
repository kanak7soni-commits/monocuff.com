import { Suspense } from 'react'
import { groupsFor, ROLE_LABELS } from '@/server/admin/permissions'
import { getStaff } from '@/server/admin/session'
import { store } from '@/theme/store'
import { AdminHeader, StaffMenu, StaffMenuSkeleton } from '@/ui/admin/AdminHeader'
import { AdminNav } from '@/ui/admin/AdminNav'
import { AdminNavSkeleton } from '@/ui/admin/AdminNav/skeleton'

/**
 * The office's header with who is signed in, streamed in (the frame itself is static). `quiet`
 * leaves out the placeholder while it is read, for pages usually seen signed out (sign-in).
 */
export function StaffHeader({ quiet = false }: { quiet?: boolean }) {
  return (
    <AdminHeader>
      <Suspense fallback={quiet ? null : <StaffMenuSkeleton />}>
        <SignedInStaff />
      </Suspense>
    </AdminHeader>
  )
}

/** The staff member's name, role and Sign out; nothing when signed out, or when the database cannot be read for a moment. */
async function SignedInStaff() {
  const staff = await getStaff().catch(() => null)
  if (!staff) return null
  return <StaffMenu name={staff.name} roleLabel={ROLE_LABELS[staff.role]} />
}

/** The sections the staff member's role includes, in their groups, streamed in. */
export function StaffSections() {
  return (
    <Suspense fallback={<AdminNavSkeleton />}>
      <Sections />
    </Suspense>
  )
}

async function Sections() {
  const staff = await getStaff().catch(() => null)
  if (!staff) return null
  const groups = groupsFor(staff.role).map(({ key, label, href, sections }) => ({
    key,
    label,
    href,
    items: sections.map((s) => ({ key: s.key, label: s.label, href: s.href })),
  }))
  return <AdminNav groups={groups} label={store.office.name} />
}
