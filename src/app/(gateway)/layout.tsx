import type { ReactNode } from 'react'
import styles from './gateway.module.css'

/**
 * The payment provider's own pages (the built-in test gateway). Deliberately not the shop's
 * frame: no wordmark, no selvedge, a plain system typeface, so it reads as the partner's page
 * the shopper has been sent to.
 */
export default function GatewayLayout({ children }: { children: ReactNode }) {
  return (
    <div className={styles.frame}>
      <main id="main" className={styles.main}>
        {children}
      </main>
    </div>
  )
}
