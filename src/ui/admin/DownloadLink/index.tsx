import { Icon } from '@/ui/Icon'
import styles from './DownloadLink.module.css'

/**
 * A file to download from the office, with a line that says what is in it. Each route logs the download
 * itself, and says that its answer is a file: like every link to one, this has no `download` of its own, with
 * which a browser would save the sign-in page as the file once the session has ended.
 */
export function DownloadLink({ href, label, note }: { href: string; label: string; note: string }) {
  return (
    <a href={href} className={styles.download}>
      <Icon name="arrow-right" size={16} className={styles.icon} />
      <span className={styles.label}>{label}</span>
      <span className={styles.note}>{note}</span>
    </a>
  )
}
