import type { Metadata } from 'next'
import Link from 'next/link'
import { brandOf, derivedSettings } from '@/lib/site/settings'
import { getSettings } from '@/server/site'
import { Selvedge } from '@/ui/Selvedge'
import { Typeset } from '@/ui/Typeset'
import { Wordmark } from '@/ui/Wordmark'
import styles from './print.module.css'

export const metadata: Metadata = {
  title: 'Invoice not found',
  description: 'This invoice is not available, or it belongs to another account.',
}

/**
 * notFound() for a printable document (an invoice that does not exist, or one that belongs to
 * another customer). It stays inside the plain print frame, so it says the same thing in both
 * cases and offers the ways back.
 */
export default async function PrintNotFound() {
  const settings = await getSettings()
  const { store, contact } = settings
  const { whatsappHref, phoneHref } = derivedSettings(settings)
  return (
    <div className={styles.missing}>
      <Selvedge />
      <div className={styles.missingBody}>
        <Link href="/" className={styles.wordmark} aria-label={`${store.name}, home`}>
          <Wordmark brand={brandOf(settings)} />
        </Link>
        <h1 className={styles.missingTitle}>Invoice not found</h1>
        <p>
          A GST invoice can be viewed only from the account that placed the order. Please sign in to that account, or find the invoice with
          your order in Orders &amp; returns.
        </p>
        <ul className={styles.missingLinks}>
          <li>
            <Link href="/account">Go to Orders &amp; returns</Link>
          </li>
          <li>
            <Link href="/track">Track an order</Link>
          </li>
          <li>
            {whatsappHref ? <a href={whatsappHref}>Chat with us on WhatsApp</a> : <a href={phoneHref}><Typeset text={`Call ${contact.clientServices.phone}`} /></a>}
          </li>
        </ul>
      </div>
    </div>
  )
}
