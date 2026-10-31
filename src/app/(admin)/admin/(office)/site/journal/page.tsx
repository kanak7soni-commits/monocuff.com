import type { Metadata } from 'next'
import { SitePlaceholder } from '../../_shell/SiteScreen'

export const metadata: Metadata = { title: 'Journal' }

/** /admin/site/journal: provisional; the journal assignment replaces it with the real screen. */
export default function Page() {
  return <SitePlaceholder section="site-journal" path="/admin/site/journal" />
}
