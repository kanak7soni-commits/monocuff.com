import Link from 'next/link'
import { Suspense } from 'react'
import { brandOf, derivedSettings } from '@/lib/site/settings'
import { getAnnouncement, getSettings } from '@/server/site'
import { AnnouncementBar } from '@/ui/AnnouncementBar'
import { Icon } from '@/ui/Icon'
import { Selvedge } from '@/ui/Selvedge'
import { Typeset } from '@/ui/Typeset'
import { Wordmark } from '@/ui/Wordmark'
import { BackToBag } from './BackToBag'
import styles from './CheckoutHeader.module.css'

/**
 * The reduced header for checkout and the payment pages (Checkout and MCheckout boards): the
 * selvedge, the announcement when it is also shown at checkout (Site, Announcement), "Back to bag",
 * the wordmark, "Secure checkout" with the lock, and the client services number from 768 px. The
 * name and number are the store's live settings.
 */
export async function CheckoutHeader() {
  const [settings, announcement] = await Promise.all([getSettings(), getAnnouncement()])
  const { phoneHref } = derivedSettings(settings)
  return (
    <header className={styles.header}>
      <Selvedge />
      <AnnouncementBar announcement={announcement?.checkout ? announcement : null} words />
      <div className={styles.bar}>
        <div className={styles.start}>
          <Suspense fallback={null}>
            <BackToBag />
          </Suspense>
        </div>
        <Link href="/" aria-label={`${settings.store.name}, home`} className={styles.wordmark}>
          <Wordmark brand={brandOf(settings)} />
        </Link>
        <div className={styles.end}>
          <span className={styles.secure}>
            <Icon name="lock" size={14} strokeWidth={1.4} className={styles.lock} />
            <span className={styles.secureLabel}>Secure checkout</span>
          </span>
          <span className={styles.help}>
            Need help?{' '}
            <a href={phoneHref}>
              <Typeset text={settings.contact.clientServices.phone} />
            </a>
          </span>
        </div>
      </div>
    </header>
  )
}
