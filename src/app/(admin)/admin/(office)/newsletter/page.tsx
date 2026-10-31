import type { Metadata } from 'next'
import { SitePlaceholder } from '../_shell/SiteScreen'

export const metadata: Metadata = { title: 'Newsletter' }

/** /admin/newsletter: provisional; the newsletter assignment replaces it with the real screen. */
export default function Page() {
  return <SitePlaceholder section="newsletter" path="/admin/newsletter" />
}
