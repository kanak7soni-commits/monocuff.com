import type { CSSProperties } from 'react'
import { Skeleton } from '@/ui/Skeleton'
import styles from './AdminNav.module.css'

/** The navigation's shape while the staff member's role is read: quiet bars, no shimmer. */
export function AdminNavSkeleton({ count = 7 }: { count?: number }) {
  return (
    <div className={styles.nav} aria-hidden="true">
      <ul className={styles.list} style={{ '--items': count } as CSSProperties}>
        {Array.from({ length: count }, (_, index) => (
          <li key={index} className={styles.item}>
            <span className={styles.link}>
              <Skeleton width={index % 2 ? 64 : 80} height={12} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
