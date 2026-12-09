import type { ReactNode } from 'react'
import { CheckoutFooter } from '@/ui/CheckoutFooter'
import { CheckoutHeader } from '@/ui/CheckoutHeader'
import { ToastRegion } from '@/ui/Toast'
import styles from './checkout.module.css'

/** Checkout and payment pages: the reduced header and the compact footer, nothing to wander off to. */
export default function CheckoutLayout({ children }: { children: ReactNode }) {
  return (
    <div className={styles.frame}>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <CheckoutHeader />
      <main id="main" tabIndex={-1} className={styles.main}>
        {children}
      </main>
      <CheckoutFooter />
      <ToastRegion />
    </div>
  )
}
