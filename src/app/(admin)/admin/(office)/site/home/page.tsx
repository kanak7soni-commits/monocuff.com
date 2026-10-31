import type { Metadata } from 'next'
import { SitePlaceholder } from '../../_shell/SiteScreen'

export const metadata: Metadata = { title: 'Home pages' }

/** /admin/site/home: provisional; the home pages assignment replaces it with the real screen. */
export default function Page() {
  return <SitePlaceholder section="site-home" path="/admin/site/home" />
}
