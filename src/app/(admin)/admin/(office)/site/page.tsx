import type { Metadata } from 'next'
import { GroupOverview } from '../_shell/GroupOverview'

export const metadata: Metadata = { title: 'Site' }

/** /admin/site: the Site screens (home pages, collections, pages, journal, menus, announcement, photographs). */
export default function SitePage() {
  return <GroupOverview group="site" />
}
