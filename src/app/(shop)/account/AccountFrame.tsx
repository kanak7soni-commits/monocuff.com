import Link from 'next/link'
import { Suspense, type ReactNode } from 'react'
import { getWishlistProductIds } from '@/server/wishlist'
import { derivedSettings } from '@/lib/site/settings'
import { getSettings } from '@/server/site'
import { SignOutButton } from './SignOutButton'
import { requireAccount } from './shared'
import styles from './account.module.css'

export type AccountSection = 'orders' | 'addresses' | 'details'

export interface AccountFrameProps {
  /** Which part of the account this page belongs to, for `aria-current`. */
  current: AccountSection
  /** The page's heading block: an h1 and, usually, "Signed in as …". */
  heading: ReactNode
  children: ReactNode
}

/**
 * The account pages' frame (Account board): the heading and customer care's line above a hairline,
 * then the account navigation beside the page. From 1080 px the navigation is a column on the
 * left; below that it is a row of links under the heading.
 */
export async function AccountFrame({ current, heading, children }: AccountFrameProps) {
  const settings = await getSettings()
  const { whatsappHref, phoneHref } = derivedSettings(settings)
  return (
    <>
      <div className={styles.header}>
        <div className={styles.heading}>{heading}</div>
        <p className={styles.help}>
          Questions about an order?
          <br />
          {whatsappHref ? <a href={whatsappHref}>Chat with us on WhatsApp</a> : <a href={phoneHref}>Call {settings.contact.clientServices.phone}</a>}
        </p>
      </div>
      <div className={styles.columns}>
        <AccountNav current={current} />
        <div className={styles.content}>{children}</div>
      </div>
    </>
  )
}

function AccountNav({ current }: { current: AccountSection }) {
  const item = (section: AccountSection | null, href: string, label: ReactNode) => (
    <li>
      <Link href={href} className={styles.navLink} aria-current={section === current ? 'page' : undefined}>
        {label}
      </Link>
    </li>
  )
  return (
    <nav aria-label="Your account" className={styles.nav}>
      <ul className={styles.navList}>
        {item('orders', '/account', 'Orders & returns')}
        {item(
          null,
          '/wishlist',
          <Suspense fallback="Wishlist">
            <WishlistLabel />
          </Suspense>,
        )}
        {item('addresses', '/account/addresses', 'Addresses')}
        {item('details', '/account/details', 'Account details')}
      </ul>
      <SignOutButton className={styles.signOut} />
    </nav>
  )
}

async function WishlistLabel() {
  const count = (await getWishlistProductIds()).length
  return count ? (
    <>
      Wishlist (<span className="num">{count}</span>)
    </>
  ) : (
    'Wishlist'
  )
}

/** The page title with "Signed in as …" under it; the line streams in. `next` is where to return after signing in. */
export function TitleBlock({ title, next }: { title: string; next: string }) {
  return (
    <>
      <h1 className={styles.title}>{title}</h1>
      <Suspense fallback={<span className={styles.signedInPlaceholder} aria-hidden="true" />}>
        <SignedInAs next={next} />
      </Suspense>
    </>
  )
}

async function SignedInAs({ next }: { next: string }) {
  const user = await requireAccount(next)
  return <p className={styles.signedIn}>Signed in as {user.email ?? user.mobileShown}</p>
}

/** "Hello, Ananya" with "Signed in as …", for Orders & returns. */
export function Greeting({ next }: { next: string }) {
  return (
    <Suspense
      fallback={
        <div className={styles.headingPlaceholder} aria-hidden="true">
          <span className={styles.titlePlaceholder} />
          <span className={styles.signedInPlaceholder} />
        </div>
      }
    >
      <GreetingText next={next} />
    </Suspense>
  )
}

async function GreetingText({ next }: { next: string }) {
  const user = await requireAccount(next)
  return (
    <>
      <h1 className={styles.title}>{user.firstName ? `Hello, ${user.firstName}` : 'Your account'}</h1>
      <p className={styles.signedIn}>Signed in as {user.email ?? user.mobileShown}</p>
    </>
  )
}
