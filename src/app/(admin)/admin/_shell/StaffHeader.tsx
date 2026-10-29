import { Suspense } from 'react'
import { ROLE_LABELS, sectionsFor } from '@/server/admin/permissions'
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

/** The sections the staff member's role includes, streamed in. */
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
  const items = sectionsFor(staff.role).map(({ key, label, href }) => ({ key, label, href }))
  return <AdminNav items={items} label={store.office.name} />
}
