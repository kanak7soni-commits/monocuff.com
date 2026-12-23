import { hrefWith } from '@/lib/admin-query'
import { Icon } from '@/ui/Icon'
import styles from './products.module.css'

/** The products as a CSV file, those the list's filters find when it is given them. A plain link: the browser saves the file. */
export function DownloadProducts({ label, filters = {} }: { label: string; filters?: Record<string, string | number | undefined> }) {
  return (
    <a href={hrefWith('/admin/products/spreadsheet/file', {}, filters)} download className={styles.download}>
      <Icon name="arrow-right" size={16} className={styles.downloadIcon} />
      <span>{label}</span>
    </a>
  )
}
