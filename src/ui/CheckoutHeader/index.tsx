import Link from 'next/link'
import { Suspense } from 'react'
import { store } from '@/theme/store'
import { Icon } from '@/ui/Icon'
import { Selvedge } from '@/ui/Selvedge'
import { BackToBag } from './BackToBag'
import styles from './CheckoutHeader.module.css'

/**
 * The reduced header for checkout and the payment pages (Checkout and MCheckout boards): the
 * selvedge, "Back to bag", the wordmark, "Secure checkout" with the lock, and the client
 * services number from 768 px.
 */
export function CheckoutHeader() {
  return (
    <header className={styles.header}>
      <Selvedge />
      <div className={styles.bar}>
        <div className={styles.start}>
          <Suspense fallback={null}>
            <BackToBag />
          </Suspense>
        </div>
        <Link href="/" aria-label={`${store.name}, home`} className={styles.wordmark}>
          {store.wordmark}
        </Link>
        <div className={styles.end}>
          <span className={styles.secure}>
            <Icon name="lock" size={14} strokeWidth={1.4} className={styles.lock} />
            <span className={styles.secureLabel}>Secure checkout</span>
          </span>
          <span className={styles.help}>
            Need help? <a href={store.clientServices.phoneHref}>{store.clientServices.phone}</a>
          </span>
        </div>
      </div>
    </header>
  )
}
