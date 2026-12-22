import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { pageMetadata } from '@/lib/metadata'
import { derivedSettings } from '@/lib/site/settings'
import { signInHref } from '@/lib/sign-in'
import { getAccountDetails } from '@/server/account'
import { formatMobile } from '@/server/auth'
import { reaches } from '@/server/senders'
import { sendsOnWhatsapp } from '@/server/senders/updates'
import { getSettings } from '@/server/site'
import { Skeleton } from '@/ui/Skeleton'
import { AccountFrame, TitleBlock } from '../AccountFrame'
import { requireAccount } from '../shared'
import { DetailsForm } from './DetailsForm'
import styles from '../forms.module.css'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings()
  return pageMetadata({
    title: 'Account details',
    description: 'Update your name, email address and communication preferences.',
    path: '/account/details',
    noIndex: true,
    store: settings.store,
  })
}

/** Account details: name and email address, the number or address used to sign in, and communication choices. */
export default function DetailsPage() {
  return (
    <AccountFrame current="details" heading={<TitleBlock title="Account details" next="/account/details" />}>
      <Suspense fallback={<DetailsPlaceholder />}>
        <Details />
      </Suspense>
    </AccountFrame>
  )
}

async function Details() {
  await requireAccount('/account/details')
  const [details, settings] = await Promise.all([getAccountDetails(), getSettings()])
  if (!details) redirect(signInHref('/account/details'))
  const words = {
    phone: settings.contact.clientServices.phone,
    phoneHref: derivedSettings(settings).phoneHref,
    newsletter: settings.menus.footer.newsletter,
    whatsapp: sendsOnWhatsapp(settings),
    sms: reaches('sms'),
    codeUsed: settings.delivery.deliveryCode === 'shop',
  }
  return <DetailsForm initial={details} mobile={details.mobile ? formatMobile(details.mobile) : null} words={words} />
}

function DetailsPlaceholder() {
  return (
    <div className={styles.stack} aria-busy="true">
      <span className="visually-hidden">Loading your details</span>
      <Skeleton width={180} height={28} />
      <Skeleton height={76} />
      <Skeleton height={76} />
      <Skeleton width={180} height={52} />
    </div>
  )
}
