import Link from 'next/link'
import { cacheLife } from 'next/cache'
import { store } from '@/theme/store'
import styles from './CheckoutFooter.module.css'

async function copyrightYear(): Promise<number> {
  'use cache'
  cacheLife('days')
  return new Date().getFullYear()
}

/**
 * The compact footer for checkout and the payment pages: the company and GSTIN, the policies
 * that matter at the point of paying, WhatsApp and the client services number with its hours.
 */
export async function CheckoutFooter() {
  const year = await copyrightYear()
  const { clientServices } = store
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <p>
          © {year} {store.legalName}. GSTIN {store.gstin}.
        </p>
        <nav aria-label="Checkout help" className={styles.links}>
          <Link href="/legal/terms">Terms of sale</Link>
          <Link href="/legal/privacy">Privacy policy</Link>
          <Link href="/help/returns">Returns &amp; exchanges</Link>
          <Link href="/legal/grievance">Grievance redressal</Link>
          <a href={clientServices.whatsappHref}>Chat on WhatsApp</a>
          <span>
            {clientServices.phone}, {clientServices.hours}
          </span>
        </nav>
      </div>
    </footer>
  )
}
