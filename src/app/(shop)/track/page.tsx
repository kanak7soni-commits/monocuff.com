import type { Metadata } from 'next'
import { pageMetadata } from '@/lib/metadata'
import { derivedSettings } from '@/lib/site/settings'
import { getSettings } from '@/server/site'
import { InlineText } from '@/ui/ContentPage/InlineText'
import { SignInLink } from '@/ui/SignInDrawer/SignInLink'
import { Typeset } from '@/ui/Typeset'
import { TrackForm } from './TrackForm'
import styles from './track.module.css'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings()
  return pageMetadata({
    title: 'Track an order',
    description: 'Track your order with your order number and the mobile number used at checkout. You do not need to sign in.',
    path: '/track',
    store: settings.store,
  })
}

/**
 * Track an order (from the SignIn board's "Ordered as a guest?"): the order number and the mobile
 * number given at checkout show where an order is, without an account. Its introduction and the notes
 * beside the form are the owner's (Site, Standard wording). Static: the look-up
 * happens in a Server Action, limited to ten an hour for each browser session (src/server/track.ts).
 */
export default async function TrackPage() {
  const settings = await getSettings()
  const cs = settings.contact.clientServices
  const words = settings.words.track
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
              <Typeset text={`${cs.phone}.`} />
            </p>
          </noscript>
          <TrackForm intro={words.intro} phone={cs.phone} phoneHref={phoneHref} whatsappHref={whatsappHref} />
        </div>
        <aside className={styles.aside} aria-label="More ways to track an order">
          <section aria-labelledby="h-account" className={styles.note}>
            <h2 id="h-account" className={styles.noteTitle}>
              <Typeset text={words.accountHeading} />
            </h2>
            {words.accountText ? (
              <p className={styles.noteText}>
                <InlineText text={words.accountText} />
              </p>
            ) : null}
            <SignInLink next="/account" className={styles.noteLink} />
          </section>
          <section aria-labelledby="h-help" className={styles.note}>
            <h2 id="h-help" className={styles.noteTitle}>
              <Typeset text={words.helpHeading} />
            </h2>
            {words.helpText ? (
              <p className={styles.noteText}>
                <InlineText text={words.helpText} />
              </p>
            ) : null}
            <p className={styles.noteText}>
              {whatsappHref ? (
                <>
                  <a href={whatsappHref}>Chat with us on WhatsApp</a> or call
                </>
              ) : (
                'Call'
              )}{' '}
              <a href={phoneHref}><Typeset text={cs.phone} /></a>
            </p>
          </section>
        </aside>
      </div>
    </div>
  )
}
