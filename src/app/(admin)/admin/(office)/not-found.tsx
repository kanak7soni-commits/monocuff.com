import { ADMIN_HOME } from '@/lib/admin-paths'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Button } from '@/ui/Button'
import styles from './boundary.module.css'

/** An order, return, product or customer the office cannot find (notFound() from an office page). */
export default function AdminNotFound() {
  return (
    <>
      <PageHeader title="We can’t find that" />
      <div className={styles.body}>
        <p>It may have been mistyped, or it no longer exists. Search from its section, or go back to the overview.</p>
        <div>
          <Button href={ADMIN_HOME} variant="secondary">
            Go to the overview
          </Button>
        </div>
      </div>
    </>
  )
}
