import Link from 'next/link'
import { cacheLife } from 'next/cache'
import { istParts } from '@/lib/dates'
import { derivedSettings } from '@/lib/site/settings'
import { getSettings } from '@/server/site'
import { Typeset } from '@/ui/Typeset'
import styles from './CheckoutFooter.module.css'

async function copyrightYear(): Promise<number> {
  'use cache'
  cacheLife('days')
  return istParts(new Date()).year
}

/**
 * The compact footer for checkout and the payment pages: the company, GSTIN and CIN, the
 * policies that matter at the point of paying, WhatsApp while it is offered, and customer care's number with its hours.
 */
export async function CheckoutFooter() {
  const [year, settings] = await Promise.all([copyrightYear(), getSettings()])
  const { contact } = settings
  const { clientServices } = contact
  const { whatsappHref, hours } = derivedSettings(settings)
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <p>
          © {year} {contact.legalName}. GSTIN {contact.gstin}.{contact.cin ? ` CIN ${contact.cin}.` : null}
        </p>
        <nav aria-label="Checkout help" className={styles.links}>
          <Link href="/legal/terms">Terms of sale</Link>
          <Link href="/legal/privacy">Privacy policy</Link>
          <Link href="/help/returns">Returns &amp; exchanges</Link>
          {whatsappHref ? <a href={whatsappHref}>Chat with us on WhatsApp</a> : null}
          <span>
            <Typeset text={`${clientServices.phone}, ${hours}`} />
          </span>
        </nav>
      </div>
    </footer>
  )
}
