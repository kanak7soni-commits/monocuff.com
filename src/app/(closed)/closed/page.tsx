import type { Metadata } from 'next'
import Link from 'next/link'
import { pageMetadata } from '@/lib/metadata'
import { opensAgainLine } from '@/lib/site/shop-status'
import { brandOf, derivedSettings } from '@/lib/site/settings'
import { getShopStatus } from '@/server/shop-status'
import { getSettings } from '@/server/site'
import { Selvedge } from '@/ui/Selvedge'
import { Typeset } from '@/ui/Typeset'
import { Wordmark } from '@/ui/Wordmark'
import styles from './closed.module.css'

export async function generateMetadata(): Promise<Metadata> {
  const { store } = await getSettings()
  return pageMetadata({ title: 'Currently closed', description: `${store.name} is currently closed.`, path: '/', noIndex: true, store })
}

/**
 * The one page of a closed shop (Settings, Shop status), answered by src/proxy.ts at every address with
 * 503 (this address itself is not one the shop answers to): the wordmark, the message, when the shop
 * opens again and how to reach customer care. Orders already placed can still be tracked.
 */
export default async function ClosedPage() {
  const [settings, status] = await Promise.all([getSettings(), getShopStatus()])
  const { clientServices } = settings.contact
  const { phoneHref, whatsappHref } = derivedSettings(settings)
  const again = opensAgainLine(status)
  return (
    <div className={styles.frame}>
      <Selvedge />
      <main id="main" className={styles.main}>
        <p className={styles.wordmark}>
          <Wordmark brand={brandOf(settings)} named />
        </p>
        <h1 className={styles.title}>We are currently closed</h1>
        <p className={styles.message}>
          <Typeset text={status.message} />
        </p>
        {again ? <p className={styles.again}>{again}</p> : null}
        <ul className={styles.contact} aria-label="Contact us">
          {whatsappHref ? (
            <li>
              <a href={whatsappHref}>Chat with us on WhatsApp</a>
            </li>
          ) : null}
          <li>
            <a href={phoneHref}>{clientServices.phone}</a>
            <span className={styles.hours}>{clientServices.hours}</span>
          </li>
          <li>
            <a href={`mailto:${clientServices.email}`}>{clientServices.email}</a>
          </li>
          <li>
            <Link href="/track">Track your order</Link>
          </li>
        </ul>
      </main>
    </div>
  )
}
