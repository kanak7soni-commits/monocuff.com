import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { ADMIN_HOME, ADMIN_PASSWORD, adminSignInHref, safeAdminPath } from '@/lib/admin-paths'
import { recoveryCodesLeft } from '@/server/admin/recovery'
import { getStaff } from '@/server/admin/session'
import { AdminBare } from '@/ui/admin/AdminBare'
import { ResetWhenHidden } from '@/ui/admin/ResetWhenHidden'
import { Skeleton } from '@/ui/Skeleton'
import { ChangePasswordForm } from './ChangePasswordForm'
import styles from './password.module.css'
import { RecoveryCodes } from './RecoveryCodes'

export const metadata: Metadata = { title: 'Change password' }

type SearchParams = Promise<Record<string, string | string[] | undefined>>

/**
 * /admin/password: a staff member changes their password, and must after signing in with a
 * temporary one (every other office page sends them here until they have). Other sessions of
 * theirs end; this browser stays signed in. Owners also make their recovery codes here.
 */
export default function ChangePasswordPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <AdminBare>
      <Suspense fallback={<PasswordSkeleton />}>
        <PasswordContent searchParams={searchParams} />
      </Suspense>
    </AdminBare>
  )
}

async function PasswordContent({ searchParams }: { searchParams: SearchParams }) {
  const [params, staff] = await Promise.all([searchParams, getStaff()])
  if (!staff) redirect(adminSignInHref(ADMIN_PASSWORD))
  const next = safeAdminPath(params.next)
  const temporary = staff.mustChangePassword
  return (
    <>
      <div className={styles.intro}>
        <h1 className={styles.title}>{temporary ? 'Set a new password' : 'Change password'}</h1>
        <p className={styles.lede}>
          {temporary
            ? 'You signed in with a temporary password. Set a new one to continue.'
            : 'You will be signed out on all other devices.'}
        </p>
      </div>
      <ResetWhenHidden>
        <ChangePasswordForm email={staff.email} temporary={temporary} next={next} />
      </ResetWhenHidden>
      {staff.role === 'owner' && !temporary ? (
        <ResetWhenHidden>
          <RecoveryCodes left={await recoveryCodesLeft(staff.id)} />
        </ResetWhenHidden>
      ) : null}
      {temporary ? null : (
        <p className={styles.back}>
          <Link href={next === ADMIN_PASSWORD ? ADMIN_HOME : next}>Back to the office</Link>
        </p>
      )}
    </>
  )
}

function PasswordSkeleton() {
  return (
    <div className={styles.intro} aria-busy="true">
      <Skeleton width="70%" height={36} />
      <Skeleton lines={2} />
      <Skeleton height={48} />
      <Skeleton height={48} />
    </div>
  )
}
