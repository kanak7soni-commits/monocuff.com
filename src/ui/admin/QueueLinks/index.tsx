import Link from 'next/link'
import { Count } from '@/ui/Count'
import styles from './QueueLinks.module.css'

export interface QueueLink {
  label: string
  href: string
  /** How many wait there; left out for a view that is not a queue (the dates of the Sales figures). */
  count?: number
  /** This view is the one shown. */
  current?: boolean
}

/**
 * The shortcuts above an office list to the work waiting at each step ("To pack 3", "Packed 2"),
 * as plain links: the count says how many, the current one is marked for the eye and for screen
 * readers. Empty queues are shown muted, so the row keeps its shape.
 */
export function QueueLinks({ label, links }: { label: string; links: readonly QueueLink[] }) {
  return (
    <nav aria-label={label} className={styles.nav}>
      <ul className={styles.list}>
        {links.map((link) => (
          <li key={link.label}>
            <Link
              href={link.href}
              prefetch={false}
              aria-current={link.current ? 'page' : undefined}
              className={[styles.link, link.count === 0 ? styles.empty : null].filter(Boolean).join(' ')}
            >
              <span>{link.label}</span>
              {link.count === undefined ? null : (
                <span className={styles.count}>
                  <Count n={link.count} />
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
