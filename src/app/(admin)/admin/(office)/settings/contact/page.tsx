import type { Metadata } from 'next'
import { SitePlaceholder } from '../../_shell/SiteScreen'

export const metadata: Metadata = { title: 'Contact and legal' }

/** /admin/settings/contact: provisional; the store settings assignment replaces it with the real screen. */
export default function Page() {
  return <SitePlaceholder section="settings-contact" path="/admin/settings/contact" />
}
