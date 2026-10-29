import type { ReactNode } from 'react'
import styles from './AdminBare.module.css'

/**
 * The content of a page that stands alone in the office (signing in, choosing a password): a
 * narrow column in the middle. Such pages live in `src/app/(admin)/admin/(bare)/`, whose layout
 * has no navigation.
 */
export function AdminBare({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={className ? `${styles.bare} ${className}` : styles.bare}>{children}</div>
}
