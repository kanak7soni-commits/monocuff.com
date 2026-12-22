import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { ADMIN_RECOVER, safeAdminPath } from '@/lib/admin-paths'
import { getStaff } from '@/server/admin/session'
import { getSettings } from '@/server/site'
import { AdminBare } from '@/ui/admin/AdminBare'
import { ResetWhenHidden } from '@/ui/admin/ResetWhenHidden'
import { STAFF_SIGN_IN_FORM, StaffSignInForm } from './StaffSignInForm'
import styles from './sign-in.module.css'

export const metadata: Metadata = { title: 'Sign in' }

type SearchParams = Promise<Record<string, string | string[] | undefined>>

/**
 * /admin/sign-in?next=/admin/orders. The form is in the static shell, so it can be used at once
 * (and without JavaScript); where to go afterwards is read from the address and added to the form
 * as a hidden field when it streams in. Only paths in the office are followed.
 */
export default async function StaffSignInPage({ searchParams }: { searchParams: SearchParams }) {
  const next = searchParams.then((params) => safeAdminPath(params.next))
  const { store } = await getSettings()
  return (
    <AdminBare>
      <div className={styles.intro}>
        <h1 className={styles.title}>Sign in</h1>
        <p className={styles.lede}>Sign in to the {store.officeName} with your work email address and password.</p>
      </div>
      <ResetWhenHidden>
        <StaffSignInForm />
      </ResetWhenHidden>
      <Suspense fallback={null}>
        <NextField next={next} />
      </Suspense>
      <p className={styles.help}>
        <Link href={ADMIN_RECOVER}>Forgotten password</Link>
      </p>
    </AdminBare>
  )
}

/** Where to go after signing in, sent with the form; a browser already signed in goes straight there. */
async function NextField({ next }: { next: Promise<string> }) {
  const [path, staff] = await Promise.all([next, getStaff().catch(() => null)])
  if (staff) redirect(path)
  return <input type="hidden" name="next" value={path} form={STAFF_SIGN_IN_FORM} />
}
