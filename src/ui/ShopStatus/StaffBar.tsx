import Link from 'next/link'
import { connection } from 'next/server'
import { getStaff } from '@/server/admin/session'
import styles from './StaffBar.module.css'

/**
 * The small bar over the shop while it is closed, for signed-in staff (nobody else sees these pages,
 * except a customer in their account or tracking an order, who gets no bar). Reads the staff session:
 * render it inside <Suspense>.
 */
export async function StaffBar() {
  await connection()
  if (!(await getStaff())) return null
  return (
    <p className={styles.bar}>
      The shop is closed. Only signed-in staff can see it. <Link href="/admin/settings/status">Shop status</Link>
    </p>
  )
}
