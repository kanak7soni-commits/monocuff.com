import Link from 'next/link'
import { Suspense } from 'react'
import { derivedSettings } from '@/lib/site/settings'
import { getSettings } from '@/server/site'
import { Icon } from '@/ui/Icon'
import { Selvedge } from '@/ui/Selvedge'
import { Wordmark } from '@/ui/Wordmark'
import { BackToBag } from './BackToBag'
import styles from './CheckoutHeader.module.css'

/**
 * The reduced header for checkout and the payment pages (Checkout and MCheckout boards): the
 * selvedge, "Back to bag", the wordmark, "Secure checkout" with the lock, and the client
 * services number from 768 px. The name and number are the store's live settings.
 */
export async function CheckoutHeader() {
  const settings = await getSettings()
  const { phoneHref } = derivedSettings(settings)
  return (
    <header className={styles.header}>
      <Selvedge />
      <div className={styles.bar}>
        <div className={styles.start}>
          <Suspense fallback={null}>
            <BackToBag />
          </Suspense>
        </div>
        <Link href="/" aria-label={`${settings.store.name}, home`} className={styles.wordmark}>
          <Wordmark wordmark={settings.store.wordmark} />
        </Link>
        <div className={styles.end}>
          <span className={styles.secure}>
            <Icon name="lock" size={14} strokeWidth={1.4} className={styles.lock} />
            <span className={styles.secureLabel}>Secure checkout</span>
          </span>
          <span className={styles.help}>
            Need help? <a href={phoneHref}>{settings.contact.clientServices.phone}</a>
          </span>
        </div>
      </div>
    </header>
  )
}
