import type { Metadata } from 'next'
import { SitePlaceholder } from '../../_shell/SiteScreen'

export const metadata: Metadata = { title: 'Appearance' }

/** /admin/settings/appearance: provisional; the appearance assignment replaces it with the real screen. */
export default function Page() {
  return <SitePlaceholder section="settings-appearance" path="/admin/settings/appearance" />
}
