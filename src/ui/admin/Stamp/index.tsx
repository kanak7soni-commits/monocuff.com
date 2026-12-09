import { formatStamp } from '@/lib/admin-format'
import styles from './Stamp.module.css'

/**
 * When something happened, in a table cell: the day on one line and the time under it in muted
 * ("Wednesday 28 October" / "6:19 pm"), so a narrow column never leaves "pm" on a line of its own.
 */
export function Stamp({ at, now = new Date() }: { at: Date; now?: Date }) {
  const text = formatStamp(at, now)
  const split = text.lastIndexOf(', ')
  return (
    <time dateTime={at.toISOString()} className={styles.stamp}>
      <span>{split > 0 ? text.slice(0, split) : text}</span>
      {split > 0 ? <span className={styles.time}>{text.slice(split + 2)}</span> : null}
    </time>
  )
}
