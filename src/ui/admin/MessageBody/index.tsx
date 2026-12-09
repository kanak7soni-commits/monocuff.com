import { Icon } from '@/ui/Icon'
import styles from './MessageBody.module.css'

/** Longer than this, a message opens on request (a dispatch email carries the whole tax invoice). */
const SHORT = 220

/**
 * What a customer was sent, as they read it: a short message in full; a long one as its first
 * lines, with "Read the whole message" to open the rest.
 */
export function MessageBody({ body }: { body: string }) {
  if (body.length <= SHORT) return <p className={styles.body}>{body}</p>
  return (
    <div className={styles.long}>
      <p className={styles.preview} aria-hidden="true">
        {body}
      </p>
      <details className={styles.details}>
        <summary className={styles.summary}>
          <Icon name="chevron-down" size={16} className={styles.chevron} />
          Read the whole message
        </summary>
        <p className={styles.body}>{body}</p>
      </details>
    </div>
  )
}
