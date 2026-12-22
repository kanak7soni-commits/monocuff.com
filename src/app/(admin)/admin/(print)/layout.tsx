import type { ReactNode } from 'react'
import styles from './print.module.css'

/**
 * The office's printable documents (an order's GST tax invoice, packing slips, address labels, the picking list): no header or navigation, the
 * document on a sheet the width of A4, as the shop's own printable pages.
 */
export default function OfficePrintLayout({ children }: { children: ReactNode }) {
  return (
    <div className={styles.frame}>
      <main id="main" className={styles.main}>
        {children}
      </main>
    </div>
  )
}
