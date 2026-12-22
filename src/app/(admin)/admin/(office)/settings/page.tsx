import type { Metadata } from 'next'
import { openingStatus } from '@/server/admin/before-opening'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { OpeningStatus } from '../_shell/BeforeYouOpen'
import { GroupOverview } from '../_shell/GroupOverview'

export const metadata: Metadata = { title: 'Settings' }

/**
 * /admin/settings: for managers and owners, where Before you open stands, and for owners the way to
 * show it on Overview again; then the Settings screens (shop status, store details, contact and legal,
 * policies, delivery, appearance, staff).
 */
export default function SettingsPage() {
  return (
    <GroupOverview group="settings">
      <Opening />
    </GroupOverview>
  )
}

async function Opening() {
  const staff = await requireStaff('content.view', '/admin/settings')
  return can(staff.role, 'settings.policies') ? <OpeningStatus {...await openingStatus()} role={staff.role} now={new Date()} /> : null
}
