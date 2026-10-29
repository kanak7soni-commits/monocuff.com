import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { store } from '@/theme/store'
import { ToastRegion } from '@/ui/Toast'
import styles from './layout.module.css'

/** Every office page is private: out of search results (the proxy also sends X-Robots-Tag), titled "Orders | Atelier office". */
export const metadata: Metadata = {
  // `absolute`: a page without its own title (the office's 404) is "Atelier office", not "Atelier office | Tenter".
  title: { absolute: store.office.name, template: `%s | ${store.office.name}` },
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
}

/**
 * The staff office (/admin). Not the shop's frame: no shop header, footer or bag. Two kinds of page
 * share it:
 *
 * - `(office)/`: every section, with the header (selvedge, wordmark, office name, who is signed
 *   in, Sign out) and the navigation for the staff member's role. Section pages go here.
 * - `(bare)/`: pages that stand alone, signing in and choosing a password: the header only.
 *
 * They are separate layouts rather than one that hides its navigation, because the router keeps
 * recently visited pages in the document (hidden) to return to them quickly.
 */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <div className={styles.frame}>
      {children}
      <ToastRegion />
    </div>
  )
}
