import type { Metadata } from 'next'
import { GroupOverview } from '../_shell/GroupOverview'

export const metadata: Metadata = { title: 'Settings' }

/** /admin/settings: the Settings screens (shop status, store details, contact and legal, policies, delivery, appearance, staff). */
export default function SettingsPage() {
  return <GroupOverview group="settings" />
}
