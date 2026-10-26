import { Suspense, type ReactNode } from 'react'
import { BagDrawer, BagProvider } from '@/ui/BagDrawer'
import { SiteFooter } from '@/ui/SiteFooter'
import { SiteHeader } from '@/ui/SiteHeader'
import { ToastRegion } from '@/ui/Toast'
import styles from './ShopFrame.module.css'

/**
 * Every shop page's frame: "Skip to content", the site header, <main id="main">, the footer,
 * the bag drawer (BagProvider, so any page can call useBag().openBag) and the toast region.
 * Used by the (shop) layout and by the 404 page, which renders outside that layout.
 */
export function ShopFrame({ children }: { children: ReactNode }) {
  return (
    <BagProvider>
      <div className={styles.frame}>
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        <SiteHeader />
        <main id="main" tabIndex={-1} className={styles.main}>
          {children}
        </main>
        <SiteFooter />
      </div>
      <Suspense fallback={null}>
        <BagDrawer />
      </Suspense>
      <ToastRegion />
    </BagProvider>
  )
}
