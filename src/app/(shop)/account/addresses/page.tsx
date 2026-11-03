import type { Metadata } from 'next'
import { Suspense } from 'react'
import { pageMetadata } from '@/lib/metadata'
import { listAddresses, MAX_ADDRESSES } from '@/server/account'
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
    description: 'The delivery addresses saved to your account, and the one checkout starts with.',
    path: '/account/addresses',
    noIndex: true,
    siteName: settings.store.name,
    sides: settings.sides,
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
  const addresses = await listAddresses()
  const typed = user.mobile ? `${user.mobile.slice(3, 8)} ${user.mobile.slice(8)}` : ''
  return <AddressBook initial={addresses} defaults={{ fullName: user.name ?? '', mobile: typed }} max={MAX_ADDRESSES} />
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
