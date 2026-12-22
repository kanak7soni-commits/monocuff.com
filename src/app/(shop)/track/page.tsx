import type { Metadata } from 'next'
import { ORDER_PREFIX } from '@/lib/ids'
import { pageMetadata } from '@/lib/metadata'
import { derivedSettings } from '@/lib/site/settings'
import { getSettings } from '@/server/site'
import { SignInLink } from '@/ui/SignInDrawer/SignInLink'
import { TrackForm } from './TrackForm'
import styles from './track.module.css'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings()
  return pageMetadata({
    title: 'Track an order',
    description: 'Track your order with your order number and the mobile number used at checkout. You do not need to sign in.',
    path: '/track',
    siteName: settings.store.name,
  })
}

/**
 * Track an order (from the SignIn board's "Ordered as a guest?"): the order number and the mobile
 * number given at checkout show where an order is, without an account. Static: the look-up
 * happens in a Server Action, limited to ten an hour for each browser session (src/server/track.ts).
 */
export default async function TrackPage() {
  const settings = await getSettings()
  const cs = settings.contact.clientServices
  const { phoneHref, whatsappHref } = derivedSettings(settings)
  return (
    <div className={styles.page}>
      <noscript>
        <style>{'[data-track-form]{display:none}'}</style>
      </noscript>
      <h1 className={styles.title}>Track an order</h1>
      <div className={styles.layout}>
        <div className={styles.main}>
          <noscript>
            <p className={styles.noscript}>
              To track an order, please enable JavaScript in your browser and reload this page, or call customer care on{' '}
              {cs.phone}.
            </p>
          </noscript>
          <TrackForm phone={cs.phone} phoneHref={phoneHref} whatsappHref={whatsappHref} />
        </div>
        <aside className={styles.aside} aria-label="More ways to track an order">
          <section aria-labelledby="h-account" className={styles.note}>
            <h2 id="h-account" className={styles.noteTitle}>
              Have an account?
            </h2>
            <p className={styles.noteText}>Sign in to view all your orders, track returns and refunds, and download GST invoices.</p>
            <SignInLink next="/account" className={styles.noteLink} />
          </section>
          <section aria-labelledby="h-help" className={styles.note}>
            <h2 id="h-help" className={styles.noteTitle}>
              Cannot find your order number?
            </h2>
            <p className={styles.noteText}>
              Your order number begins with {ORDER_PREFIX} and is in your order confirmation email. Our customer care team can also find it for
              you, {cs.hours}.
            </p>
            <p className={styles.noteText}>
              {whatsappHref ? (
                <>
                  <a href={whatsappHref}>Chat with us on WhatsApp</a> or call
                </>
              ) : (
                'Call'
              )}{' '}
              <a href={phoneHref}>{cs.phone}</a>
            </p>
          </section>
        </aside>
      </div>
    </div>
  )
}
