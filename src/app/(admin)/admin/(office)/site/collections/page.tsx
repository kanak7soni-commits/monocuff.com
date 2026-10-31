import type { Metadata } from 'next'
import { SitePlaceholder } from '../../_shell/SiteScreen'

export const metadata: Metadata = { title: 'Collections' }

/** /admin/site/collections: provisional; the collections assignment replaces it with the real screen. */
export default function Page() {
  return <SitePlaceholder section="site-collections" path="/admin/site/collections" />
}
