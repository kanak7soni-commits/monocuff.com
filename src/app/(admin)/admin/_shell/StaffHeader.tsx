import { Suspense } from 'react'
import { navigationCounts } from '@/server/admin/overview'
import { groupsFor, ROLE_LABELS } from '@/server/admin/permissions'
import { getStaff } from '@/server/admin/session'
import { placesFor } from '@/lib/office-finder'
import { brandOf } from '@/lib/site/settings'
import { getSettings } from '@/server/site'
import { AdminHeader, StaffMenu, StaffMenuSkeleton } from '@/ui/admin/AdminHeader'
import { AdminNav } from '@/ui/admin/AdminNav'
import { AdminNavSkeleton } from '@/ui/admin/AdminNav/skeleton'
import { FindSetting } from '@/ui/admin/FindSetting'
import { SignedIn } from '@/ui/admin/signed-in'

/**
 * The office's header with Find a setting and who is signed in, streamed in (the frame itself is static).
 * `quiet`, for the pages that stand alone and are usually seen signed out (sign-in), leaves out the
 * search and the placeholder while the staff member is read.
 */
export async function StaffHeader({ quiet = false }: { quiet?: boolean }) {
  const settings = await getSettings()
  return (
    <AdminHeader brand={brandOf(settings)} officeName={settings.store.officeName}>
      <Suspense fallback={quiet ? null : <StaffMenuSkeleton />}>
        <SignedInStaff search={!quiet} />
      </Suspense>
    </AdminHeader>
  )
}

/** The staff member's name, role and Sign out; nothing when signed out, or when the database cannot be read for a moment. */
async function SignedInStaff({ search }: { search: boolean }) {
  const staff = await getStaff().catch(() => null)
  if (!staff) return null
  return (
    <>
      {search ? <FindSetting places={placesFor(staff.role)} /> : null}
      <StaffMenu name={staff.name} roleLabel={ROLE_LABELS[staff.role]} />
      <SignedIn id={staff.id} />
    </>
  )
}

/** The sections the staff member's role includes, in their groups, with the orders to pack and the open returns counted, streamed in. */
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
  const waiting = await navigationCounts().catch(() => null)
  const counts: Record<string, { n: number; of: string }> = waiting
    ? {
        orders: { n: waiting.orders, of: waiting.orders === 1 ? 'order to pack' : 'orders to pack' },
        returns: { n: waiting.returns, of: waiting.returns === 1 ? 'open return' : 'open returns' },
      }
    : {}
  const groups = groupsFor(staff.role).map(({ key, label, href, sections }) => ({
    key,
    label,
    href,
    items: sections.map((s) => ({ key: s.key, label: s.label, href: s.href, count: counts[s.key]?.n ? counts[s.key] : undefined })),
  }))
  const { store } = await getSettings()
  return <AdminNav groups={groups} label={store.officeName} />
}
