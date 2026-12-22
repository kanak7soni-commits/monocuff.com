import type { ReactNode } from 'react'
import { getShopChoices } from '@/server/shop-choices'
import { CheckoutFooter } from '@/ui/CheckoutFooter'
import { CheckoutHeader } from '@/ui/CheckoutHeader'
import { ShopChoicesProvider } from '@/ui/ShopChoices'
import { ToastRegion } from '@/ui/Toast'
import styles from './checkout.module.css'

/** Checkout and payment pages: the reduced header and the compact footer, nothing to wander off to. */
export default async function CheckoutLayout({ children }: { children: ReactNode }) {
  return (
    <ShopChoicesProvider choices={await getShopChoices()}>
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
    </ShopChoicesProvider>
  )
}
