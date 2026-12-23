import type { Metadata } from 'next'
import { Suspense } from 'react'
import { pageMetadata } from '@/lib/metadata'
import { MAX_ADDRESSES } from '@/lib/order-limits'
import { listAddresses } from '@/server/account'
import { mobileNumberHint } from '@/server/senders/updates'
import { getSettings } from '@/server/site'
import { Skeleton } from '@/ui/Skeleton'
import { AccountFrame, TitleBlock } from '../AccountFrame'
import { requireAccount } from '../shared'
import { AddressBook } from './AddressBook'
import styles from '../forms.module.css'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings()
  return pageMetadata({
    title: 'Addresses',
    description: 'Add and edit your delivery addresses, and choose your default address for checkout.',
    path: '/account/addresses',
    noIndex: true,
    store: settings.store,
  })
}

/** Saved addresses: add, change, delete, and choose the default that checkout and returns start with. */
export default function AddressesPage() {
  return (
    <AccountFrame current="addresses" heading={<TitleBlock title="Addresses" next="/account/addresses" />}>
      <Suspense fallback={<AddressesPlaceholder />}>
        <Addresses />
      </Suspense>
    </AccountFrame>
  )
}

async function Addresses() {
  const user = await requireAccount('/account/addresses')
  const [addresses, settings] = await Promise.all([listAddresses(), getSettings()])
  // An account opened by email has no number of its own: the default address's is the likely one.
  const mobile = user.mobile ?? (addresses.find((a) => a.isDefault) ?? addresses[0])?.mobile
  const typed = mobile ? `${mobile.slice(3, 8)} ${mobile.slice(8)}` : ''
  return <AddressBook initial={addresses} defaults={{ fullName: user.name ?? '', mobile: typed }} max={MAX_ADDRESSES} mobileHint={mobileNumberHint(settings)} collected={settings.policies.returnsBy === 'pickup'} />
}

function AddressesPlaceholder() {
  return (
    <div className={styles.stack} aria-busy="true">
      <span className="visually-hidden">Loading your addresses</span>
      <Skeleton height={150} />
      <Skeleton width={200} height={48} />
    </div>
  )
}
