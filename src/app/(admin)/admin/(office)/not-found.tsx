import { ADMIN_HOME } from '@/lib/admin-paths'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Button } from '@/ui/Button'
import styles from './boundary.module.css'

/** An order, return, product or customer the office cannot find (notFound() from an office page). */
export default function AdminNotFound() {
  return (
    <>
      <PageHeader title="Page not found" />
      <div className={styles.body}>
        <p>The page you are looking for may have moved or is no longer available.</p>
        <div>
          <Button href={ADMIN_HOME} variant="secondary">
            Go to overview
          </Button>
        </div>
      </div>
    </>
  )
}
