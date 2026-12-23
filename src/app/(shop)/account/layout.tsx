import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import styles from './account.module.css'

/** Account pages are private: kept out of search results whatever each page sets. */
export const metadata: Metadata = { robots: { index: false, follow: true } }

/**
 * The account area: Orders & returns, an order, a return request, details and addresses. Each
 * page reads the signed-in customer inside its own Suspense boundary and sends anyone signed out
 * to /sign-in with the way back; this frame is static.
 */
export default function AccountLayout({ children }: { children: ReactNode }) {
  return <div className={styles.page}>{children}</div>
}
