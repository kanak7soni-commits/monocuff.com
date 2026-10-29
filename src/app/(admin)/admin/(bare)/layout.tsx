import type { ReactNode } from 'react'
import { StaffHeader } from '../_shell/StaffHeader'
import styles from './bare.module.css'

/** Pages that stand alone in the office (signing in, choosing a password): the header and the page, no navigation. */
export default function BareLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <a href="#content" className="skip-link">
        Skip to content
      </a>
      <StaffHeader quiet />
      <main id="content" className={styles.main} tabIndex={-1}>
        {children}
      </main>
    </>
  )
}
