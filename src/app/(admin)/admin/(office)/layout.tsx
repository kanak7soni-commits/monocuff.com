import Link from 'next/link'
import type { ReactNode } from 'react'
import { ADMIN_PASSWORD } from '@/lib/admin-paths'
import { StaffHeader, StaffSections } from '../_shell/StaffHeader'
import styles from './office.module.css'

/**
 * The office's sections: the header, the navigation for the staff member's role (a column on the
 * left from 1080 px, a compact grid under the header below that) and the page; on phones, Change
 * password and View the shop under the page. The frame is static; who is signed in and their
 * sections stream in.
 */
export default function OfficeLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <StaffHeader />
      <div className={styles.body}>
        <div className={styles.navSlot}>
          <StaffSections />
        </div>
        <main id="main" className={styles.main} tabIndex={-1}>
          {children}
        </main>
      </div>
      {/* Phones have no room for these in the header (from 768 px they are there). */}
      <footer className={styles.phoneLinks}>
        <Link href={ADMIN_PASSWORD} className={styles.phoneLink}>
          Change password
        </Link>
        <a href="/" target="_blank" rel="noopener" className={styles.phoneLink}>
          View the shop<span className="visually-hidden"> (opens in a new tab)</span>
        </a>
      </footer>
    </>
  )
}
