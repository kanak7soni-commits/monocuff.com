import type { Metadata } from 'next'
import { SitePlaceholder } from '../../_shell/SiteScreen'

export const metadata: Metadata = { title: 'Menus and footer' }

/** /admin/site/menus: provisional; the store settings assignment replaces it with the real screen. */
export default function Page() {
  return <SitePlaceholder section="site-menus" path="/admin/site/menus" />
}
