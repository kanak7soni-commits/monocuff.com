import type { Metadata } from 'next'
import { Suspense, type ReactNode } from 'react'
import { getSettings } from '@/server/site'
import { GoToPart } from '@/ui/admin/GoToPart'
import { ToastRegion } from '@/ui/Toast'
import styles from './layout.module.css'

/**
 * Every office page is private: out of search results (the proxy also sends X-Robots-Tag), titled
 * "Orders | Stitchford office" with the office's name now (Settings, Store details).
 */
export async function generateMetadata(): Promise<Metadata> {
  const { store } = await getSettings()
  return {
    // `absolute`: a page without its own title (the office's 404) is "Stitchford office", not "Stitchford office | Stitchford".
    title: { absolute: store.officeName, template: `%s | ${store.officeName}` },
    robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  }
}

/**
 * The staff office (/admin). Not the shop's frame: no shop header, footer or bag. Two kinds of page
 * share it:
 *
 * - `(office)/`: every section, with the header (selvedge, wordmark, office name, who is signed
 *   in, Sign out) and the navigation for the staff member's role. Section pages go here.
 * - `(bare)/`: pages that stand alone, signing in and setting a password: the header only.
 *
 * They are separate layouts rather than one that hides its navigation, because the router keeps
 * recently visited pages in the document (hidden) to return to them quickly.
 */
export default function AdminLayout({ children }: { children: ReactNode }) {
  // data-palette: the office keeps tokens.css's colours, typeface and wordmark whatever Settings,
  // Appearance gives the shop (a staff preview puts the shop's back, src/ui/admin/PreviewFrame).
  return (
    <div className={styles.frame} data-palette="office">
      {children}
      <Suspense fallback={null}>
        <GoToPart />
      </Suspense>
      <ToastRegion />
    </div>
  )
}
