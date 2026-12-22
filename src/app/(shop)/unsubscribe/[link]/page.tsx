import type { Metadata } from 'next'
import { Suspense } from 'react'
import { maskedEmail } from '@/lib/admin-newsletter'
import { unsubscribeEmail } from '@/server/newsletter'
import { getSettings } from '@/server/site'
import { Skeleton } from '@/ui/Skeleton'
import { UnsubscribeForm } from './UnsubscribeForm'
import styles from './unsubscribe.module.css'

export const metadata: Metadata = { title: 'Unsubscribe', robots: { index: false, follow: false }, referrer: 'no-referrer' }

/**
 * /unsubscribe/<link>: leaving the newsletter from a link in an email, without signing in. The link
 * is signed by the shop (src/server/newsletter.ts), so it works for its own address only; opening it
 * changes nothing (mail programs open links themselves), and one button leaves.
 */
export default function UnsubscribePage({ params }: { params: Promise<{ link: string }> }) {
  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Unsubscribe</h1>
      <Suspense fallback={<Skeleton lines={3} />}>
        <Unsubscribe params={params} />
      </Suspense>
    </div>
  )
}

async function Unsubscribe({ params }: { params: Promise<{ link: string }> }) {
  const { link } = await params
  const email = unsubscribeEmail(link)
  if (email) return <UnsubscribeForm link={link} email={maskedEmail(email)} />
  const care = (await getSettings()).contact.clientServices
  return (
    <p className={styles.text}>
      This link is not valid. Please open the link in our most recent email to you, or write to <a href={`mailto:${care.email}`}>{care.email}</a> and we will unsubscribe you.
    </p>
  )
}
