import Link from 'next/link'
import { opensAgainLine, type ShopStatus } from '@/lib/site/shop-status'
import { brandOf, derivedSettings } from '@/lib/site/settings'
import { getSettings } from '@/server/site'
import { Selvedge } from '@/ui/Selvedge'
import { Typeset } from '@/ui/Typeset'
import { Wordmark } from '@/ui/Wordmark'
import styles from './ClosedPage.module.css'

/**
 * What customers see in place of a closed shop (Settings, Shop status): the wordmark, the owner's heading
 * and message, when the shop opens and how to reach customer care. Orders already placed can still be
 * tracked. Drawn by src/app/(closed), and by the office's preview with words not saved yet.
 */
export async function ClosedPage({ status }: { status: ShopStatus }) {
  const settings = await getSettings()
  const { clientServices } = settings.contact
  const { phoneHref, whatsappHref, hoursAlone } = derivedSettings(settings)
  const opens = opensAgainLine(status)
  return (
    <div className={styles.frame}>
      <Selvedge />
      <main id="main" className={styles.main}>
        <p className={styles.wordmark}>
          <Wordmark brand={brandOf(settings)} named />
        </p>
        <h1 className={styles.title}>
          <Typeset text={status.heading} />
        </h1>
        <p className={styles.message}>
          <Typeset text={status.message} />
        </p>
        {opens ? <p className={styles.again}>{opens}</p> : null}
        <ul className={styles.contact} aria-label="Contact us">
          {whatsappHref ? (
            <li>
              <a href={whatsappHref}>Chat with us on WhatsApp</a>
            </li>
          ) : null}
          <li>
            <a href={phoneHref}>
              <Typeset text={clientServices.phone} />
            </a>
            <span className={styles.hours}>
              <Typeset text={hoursAlone} />
            </span>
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
