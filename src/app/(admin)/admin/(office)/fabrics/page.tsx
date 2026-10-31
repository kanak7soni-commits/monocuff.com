import type { Metadata } from 'next'
import { SitePlaceholder } from '../_shell/SiteScreen'

export const metadata: Metadata = { title: 'Fabrics' }

/** /admin/fabrics: provisional; the fabrics assignment replaces it with the real screen. */
export default function Page() {
  return <SitePlaceholder section="fabrics" path="/admin/fabrics" />
}
