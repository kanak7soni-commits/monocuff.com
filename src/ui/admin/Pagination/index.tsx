import Link from 'next/link'
import { countLabel } from '@/lib/admin-format'
import { hrefWith, lastPage, type SearchParamsRecord } from '@/lib/admin-query'
import { Icon } from '@/ui/Icon'
import styles from './Pagination.module.css'

export interface PaginationProps {
  /** The page shown, from 1 (pageParam in src/lib/admin-query.ts). */
  page: number
  pageSize: number
  /** Every row the filters match. */
  total: number
  /** The list's address and its current parameters: the links keep the filters and the sort. */
  path: string
  params: SearchParamsRecord
  /** What is counted: ['order', 'orders']. */
  noun: readonly [singular: string, plural: string]
  className?: string
}

/**
 * Under an office list: how many rows match ("Showing 51 to 100 of 312 orders", or "12 orders" on one
 * page) and Previous and Next as links that keep the filters and the sort. After a search or a filter
 * the number is read out too (data-found, src/ui/keep-focus.ts), which tells one search from another by its key.
 */
export function Pagination({ page, pageSize, total, path, params, noun, className }: PaginationProps) {
  const search = hrefWith(path, params, {})
  if (total <= 0) return <div key={search} data-found={`No ${noun[1]} found.`} />
  const last = lastPage(total, pageSize)
  const current = Math.min(Math.max(1, page), last)
  const first = (current - 1) * pageSize + 1
  const end = Math.min(total, current * pageSize)
  const counted = countLabel(total, noun[0], noun[1])
  const classes = className ? `${styles.pagination} ${className}` : styles.pagination
  if (last === 1) {
    return (
      <div key={search} data-found={counted} className={classes}>
        <p className={styles.count}>{counted}</p>
      </div>
    )
  }
  const position = `Page ${current} of ${last}`
  return (
    // data-pages: once it changes, src/ui/keep-focus.ts leads the keyboard to the beginning of the list (data-list).
    <nav key={search} aria-label="Pages" data-pages={position} data-found={counted} className={classes}>
      <p className={styles.count}>
        Showing {first.toLocaleString('en-IN')} to {end.toLocaleString('en-IN')} of {counted}
      </p>
      <div className={styles.links}>
        {current > 1 ? (
          <Link href={hrefWith(path, params, { page: current - 1 })} rel="prev" className={styles.link}>
            <Icon name="chevron-left" size={16} />
            Previous
          </Link>
        ) : (
          <span className={`${styles.link} ${styles.disabled}`} aria-disabled="true">
            <Icon name="chevron-left" size={16} />
            Previous
          </span>
        )}
        <span className={styles.position}>{position}</span>
        {current < last ? (
          <Link href={hrefWith(path, params, { page: current + 1 })} rel="next" className={styles.link}>
            Next
            <Icon name="chevron-right" size={16} />
          </Link>
        ) : (
          <span className={`${styles.link} ${styles.disabled}`} aria-disabled="true">
            Next
            <Icon name="chevron-right" size={16} />
          </span>
        )}
      </div>
    </nav>
  )
}
