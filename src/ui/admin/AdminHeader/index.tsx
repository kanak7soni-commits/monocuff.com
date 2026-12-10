import Link from 'next/link'
import type { ReactNode } from 'react'
import { ADMIN_HOME, ADMIN_PASSWORD, ADMIN_SIGN_OUT } from '@/lib/admin-paths'
import { officeStateLine } from '@/lib/admin-sides'
import { officeNameUnderWordmark, type Brand } from '@/lib/site/settings'
import type { Side } from '@/lib/sides'
import { Selvedge } from '@/ui/Selvedge'
import { Skeleton } from '@/ui/Skeleton'
import styles from './AdminHeader.module.css'

export interface AdminHeaderProps {
  /** The signed-in staff member (`StaffMenu`), streamed in its own Suspense boundary; nothing when signed out. */
  children?: ReactNode
  /** The store's name and wordmark (Settings, Store details). */
  brand: Brand
  /** "monocuff office" (Settings, Store details). */
  officeName: string
  /**
   * The side that is off, if one is (spec/SIDES.md §20.5): "Men is off" beside the office's name,
   * and on phones a line under the bar, on every office screen, so nobody on staff is surprised by a
   * customer's question. It cannot be dismissed.
   */
  closedSide?: Side | null
}

/**
 * The office's header: the selvedge, the wordmark with the office's name (a link to the
 * overview), and the signed-in staff member at the end. Quiet and short, never sticky, so tables
 * keep the screen.
 */
export function AdminHeader({ children, brand, officeName, closedSide = null }: AdminHeaderProps) {
  const state = closedSide ? officeStateLine(closedSide) : null
  const office = officeNameUnderWordmark(brand, officeName)
  return (
    <header className={styles.header}>
      <Selvedge />
      <div className={styles.bar}>
        <div className={styles.start}>
          {/* Named with the words it shows ("monocuff office": the wordmark, then "office"), then where it goes. */}
          <Link href={ADMIN_HOME} className={styles.brand} aria-label={`${brand.name} ${office}, overview`}>
            <span className={styles.wordmark}>{brand.wordmark}</span>{' '}
            <span className={styles.office}>{office}</span>
          </Link>
          {state ? (
            <Link href="/admin/sides" className={styles.state}>
              {state.short}
            </Link>
          ) : null}
        </div>
        <div className={styles.end}>{children}</div>
      </div>
      {state ? (
        <p className={styles.stateLine}>
          {state.long} <Link href="/admin/sides">Women and Men</Link>
        </p>
      ) : null}
    </header>
  )
}

export interface StaffMenuProps {
  name: string
  /** "Owner", "Manager", "Assistant". */
  roleLabel: string
}

/**
 * Who is signed in, a link to the shop (in a new tab, so the office page stays where it was),
 * Change password and Sign out. Sign out is a plain form post to /admin/sign-out: it works before
 * the page is interactive, and the full page load that follows leaves nothing of the office in
 * the browser's memory for the next person at a shared computer.
 */
export function StaffMenu({ name, roleLabel }: StaffMenuProps) {
  return (
    <div className={styles.staff}>
      <a href="/" target="_blank" rel="noopener" className={styles.shopLink}>
        View the shop<span className="visually-hidden"> (opens in a new tab)</span>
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
      <form method="post" action={ADMIN_SIGN_OUT} className={styles.signOutForm}>
        <button type="submit" className={styles.signOut}>
          Sign out
        </button>
      </form>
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
