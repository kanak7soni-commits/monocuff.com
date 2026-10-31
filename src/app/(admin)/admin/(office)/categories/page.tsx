import type { Metadata } from 'next'
import { SitePlaceholder } from '../_shell/SiteScreen'

export const metadata: Metadata = { title: 'Categories' }

/** /admin/categories: provisional; the categories assignment replaces it with the real screen. */
export default function Page() {
  return <SitePlaceholder section="categories" path="/admin/categories" />
}
