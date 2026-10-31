import type { Metadata } from 'next'
import { SitePlaceholder } from '../../_shell/SiteScreen'

export const metadata: Metadata = { title: 'Delivery' }

/** /admin/settings/delivery: provisional; the store settings assignment replaces it with the real screen. */
export default function Page() {
  return <SitePlaceholder section="settings-delivery" path="/admin/settings/delivery" />
}
