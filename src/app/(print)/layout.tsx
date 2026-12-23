import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import styles from './print.module.css'

/** Printable documents are private: kept out of search results whatever each page sets. */
export const metadata: Metadata = { robots: { index: false, follow: false } }

/**
 * Printable documents (the GST tax invoice). No shop header, footer or bag: the page is the
 * document, on a sheet the width of A4, with an A4 print stylesheet.
 */
export default function PrintLayout({ children }: { children: ReactNode }) {
  return (
    <div className={styles.frame}>
      <main id="main" className={styles.main}>
        {children}
      </main>
    </div>
  )
}
