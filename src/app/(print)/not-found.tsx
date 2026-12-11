import type { Metadata } from 'next'
import Link from 'next/link'
import { derivedSettings } from '@/lib/site/settings'
import { getSettings } from '@/server/site'
import { Selvedge } from '@/ui/Selvedge'
import { Wordmark } from '@/ui/Wordmark'
import styles from './print.module.css'

export const metadata: Metadata = {
  title: 'Invoice not found',
  description: 'The link may be out of date, or the invoice belongs to another account.',
}

/**
 * notFound() for a printable document (an invoice that does not exist, or one that belongs to
 * another customer). It stays inside the plain print frame, so it says the same thing in both
 * cases and offers the ways back.
 */
export default async function PrintNotFound() {
  const settings = await getSettings()
  const { store } = settings
  return (
    <div className={styles.missing}>
      <Selvedge />
      <div className={styles.missingBody}>
        <Link href="/" className={styles.wordmark} aria-label={`${store.name}, home`}>
          <Wordmark wordmark={store.wordmark} />
        </Link>
        <h1 className={styles.missingTitle}>We can&rsquo;t find that invoice</h1>
        <p>
          A GST invoice opens only for the account that placed the order. Please check that you are signed in to that account, or find the
          invoice with the order in Orders &amp; returns.
        </p>
        <ul className={styles.missingLinks}>
          <li>
            <Link href="/account">Go to Orders &amp; returns</Link>
          </li>
          <li>
            <Link href="/track">Track an order</Link>
          </li>
          <li>
            <a href={derivedSettings(settings).whatsappHref}>Chat with a client advisor on WhatsApp</a>
          </li>
        </ul>
      </div>
    </div>
  )
}
