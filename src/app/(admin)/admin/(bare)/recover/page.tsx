import type { Metadata } from 'next'
import Link from 'next/link'
import { ADMIN_SIGN_IN } from '@/lib/admin-paths'
import { AdminBare } from '@/ui/admin/AdminBare'
import { ResetWhenHidden } from '@/ui/admin/ResetWhenHidden'
import styles from '../password/password.module.css'
import { RecoverForm } from './RecoverForm'

export const metadata: Metadata = { title: 'Forgotten password' }

/**
 * /admin/recover: for a staff member who has forgotten their password. An owner uses one of their
 * recovery codes here; anyone else asks an owner for a temporary password.
 */
export default function RecoverPage() {
  return (
    <AdminBare>
      <div className={styles.intro}>
        <h1 className={styles.title}>Forgotten password</h1>
        <p className={styles.lede}>Managers and assistants: ask an owner to reset your password.</p>
        <p className={styles.lede}>Owners: ask another owner, or set a new password with one of your recovery codes.</p>
      </div>
      <ResetWhenHidden>
        <RecoverForm />
      </ResetWhenHidden>
      <p className={styles.back}>
        <Link href={ADMIN_SIGN_IN}>Back to sign in</Link>
      </p>
    </AdminBare>
  )
}
