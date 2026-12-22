import type { ReactNode } from 'react'
import { formatStamp } from '@/lib/admin-format'
import styles from './Timeline.module.css'

/** A shipment's carrier scans: use the shop's TrackingTimeline, as the customer sees it. */
export { TrackingTimeline } from '@/ui/TrackingTimeline'

export interface TimelineEntry {
  id: string | number
  /** When it happened (a Date or an ISO string). */
  at: Date | string
  /** What happened: "Marked as dispatched", "Refund recorded". */
  title: ReactNode
  /** Who did it ("Priya Nair"); left out for the shop's own events (a payment, the customer). */
  by?: string | null
  /** A line of detail: "Delhivery, AWB 7731 2045 1180", "₹68,500 to the original payment method". */
  detail?: ReactNode
}

export interface TimelineProps {
  entries: readonly TimelineEntry[]
  /** The heading above the list; null leaves it out (an AdminSection usually gives it). */
  heading?: string | null
  headingLevel?: 2 | 3
  /** Shown when there are no entries. Default "No activity yet." */
  empty?: ReactNode
  /** For "Today" and "Yesterday"; defaults to now. */
  now?: Date
  className?: string
}

/**
 * What happened to something, newest first: the audit trail of an order or a staff member, a
 * payment's events, a size's stock movements. Each entry has its time ("Today, 10:12 am"), what
 * happened, who did it and a line of detail, on a hairline with a small square mark.
 */
export function Timeline({ entries, heading = null, headingLevel = 2, empty = 'No activity yet.', now = new Date(), className }: TimelineProps) {
  const Heading = `h${headingLevel}` as const
  const sorted = [...entries].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
  return (
    <div className={className ? `${styles.timeline} ${className}` : styles.timeline}>
      {heading ? <Heading className={styles.heading}>{heading}</Heading> : null}
      {sorted.length === 0 ? (
        <p className={styles.empty}>{empty}</p>
      ) : (
        <ol className={styles.list}>
          {sorted.map((entry) => {
            const at = new Date(entry.at)
            return (
              <li key={entry.id} className={styles.entry}>
                <span className={styles.mark} aria-hidden="true" />
                <div className={styles.text}>
                  <p className={styles.title}>
                    {entry.title}
                    {entry.by ? <span className={styles.by}> by {entry.by}</span> : null}
                  </p>
                  {entry.detail ? <div className={styles.detail}>{entry.detail}</div> : null}
                  <time className={styles.when} dateTime={at.toISOString()}>
                    {formatStamp(at, now)}
                  </time>
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
