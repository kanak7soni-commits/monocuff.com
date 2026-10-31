import { Skeleton } from '@/ui/Skeleton'
import styles from './AdminNav.module.css'

/** The navigation's shape while the staff member's role is read: quiet bars, no shimmer. */
export function AdminNavSkeleton({ count = 6 }: { count?: number }) {
  const bars = (n: number, link: string) =>
    Array.from({ length: n }, (_, index) => (
      <li key={index} className={styles.item}>
        <span className={link}>
          <Skeleton width={index % 2 ? 56 : 72} height={12} />
        </span>
      </li>
    ))
  return (
    <div className={styles.nav} aria-hidden="true">
      <div className={styles.compact}>
        <ul className={styles.groups}>{bars(4, styles.groupLink!)}</ul>
        <ul className={styles.list}>{bars(count, styles.link!)}</ul>
      </div>
      <div className={styles.column}>
        <ul className={styles.columnList}>{bars(count * 3, styles.link!)}</ul>
      </div>
    </div>
  )
}
