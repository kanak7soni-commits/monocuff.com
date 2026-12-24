import Link from 'next/link'
import type { ReactNode } from 'react'
import { ADMIN_HOME, ADMIN_PASSWORD, ADMIN_SIGN_OUT } from '@/lib/admin-paths'
import { officeNameUnderWordmark, type Brand } from '@/lib/site/settings'
import { Selvedge } from '@/ui/Selvedge'
import { Skeleton } from '@/ui/Skeleton'
import { Wordmark } from '@/ui/Wordmark'
import styles from './AdminHeader.module.css'
import { SignOutForm } from './SignOutForm'

export interface AdminHeaderProps {
  /** The signed-in staff member (`StaffMenu`), streamed in its own Suspense boundary; nothing when signed out. */
  children?: ReactNode
  /** The store's name, wordmark and logo (Settings, Store details). */
  brand: Brand
  /** "Stitchford office" (Settings, Store details). */
  officeName: string
}

/**
 * The office's header: the selvedge, the wordmark or logo with the office's name (a link to the
 * overview), and the signed-in staff member at the end. Quiet and short, never sticky, so tables
 * keep the screen.
 */
export function AdminHeader({ children, brand, officeName }: AdminHeaderProps) {
  const office = officeNameUnderWordmark(brand, officeName)
  return (
    <header className={styles.header}>
      <Selvedge />
      <div className={styles.bar}>
        <div className={styles.start}>
          {/* Named with the words it shows ("Stitchford office": the wordmark, then "office"), then where it goes. */}
          <Link href={ADMIN_HOME} className={styles.brand} aria-label={`${brand.name} ${office}, overview`}>
            <Wordmark brand={brand} className={styles.wordmark} />{' '}
            <span className={styles.office}>{office}</span>
          </Link>
        </div>
        <div className={styles.end}>{children}</div>
      </div>
    </header>
  )
}

export interface StaffMenuProps {
  name: string
  /** "Owner", "Manager", "Assistant". */
  roleLabel: string
}

/**
 * Who is signed in, View shop (in a new tab, so the office page stays where it was),
 * Change password and Sign out. Sign out is a plain form post to /admin/sign-out (`SignOutForm`): it
 * works before the page is interactive, and the full page load that follows leaves nothing of the
 * office in the browser's memory for the next person at a shared computer.
 */
export function StaffMenu({ name, roleLabel }: StaffMenuProps) {
  return (
    <div className={styles.staff}>
      <a href="/" target="_blank" rel="noopener" className={styles.shopLink}>
        View shop<span className="visually-hidden"> (opens in a new tab)</span>
      </a>
      <p className={styles.who}>
        <span className="visually-hidden">Signed in as </span>
        <span className={styles.name}>{name}</span>
        <span className="visually-hidden">, </span>
        <span className={styles.role}>{roleLabel}</span>
      </p>
      <Link href={ADMIN_PASSWORD} className={styles.password}>
        Change password
      </Link>
      <SignOutForm action={ADMIN_SIGN_OUT} className={styles.signOutForm} buttonClassName={styles.signOut}>
        Sign out
      </SignOutForm>
    </div>
  )
}

/** The same size as StaffMenu while the staff member is read. */
export function StaffMenuSkeleton() {
  return (
    <div className={styles.staff} aria-hidden="true">
      <span className={styles.who}>
        <Skeleton width={88} height={14} />
        <Skeleton width={56} height={12} />
      </span>
      <Skeleton width={64} height={20} />
    </div>
  )
}
