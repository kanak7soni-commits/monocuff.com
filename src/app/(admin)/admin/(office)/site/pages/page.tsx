import type { Metadata } from 'next'
import { SitePlaceholder } from '../../_shell/SiteScreen'

export const metadata: Metadata = { title: 'Pages' }

/** /admin/site/pages: provisional; the written pages assignment replaces it with the real screen. */
export default function Page() {
  return <SitePlaceholder section="site-pages" path="/admin/site/pages" />
}
