import type { Metadata } from 'next'
import { SitePlaceholder } from '../_shell/SiteScreen'

export const metadata: Metadata = { title: 'Size guide' }

/** /admin/size-guide: provisional; the size charts assignment replaces it with the real screen. */
export default function Page() {
  return <SitePlaceholder section="size-guide" path="/admin/size-guide" />
}
