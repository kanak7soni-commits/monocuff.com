'use server'

import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { ADMIN_PASSWORD, safeAdminPath } from '@/lib/admin-paths'
import { STAFF_SIGN_IN_FAILED, changeOwnPassword, signInStaff } from '@/server/admin/auth'
import { getStaff } from '@/server/admin/session'

/** The sign-in form's state between attempts (useActionState). The password is never sent back. */
export type StaffSignInState =
  | { ok: true }
  | { ok: false; message: string; fieldErrors?: { email?: string; password?: string }; email: string }

/**
 * Signs a staff member in from the office's sign-in form, then goes to `next` (a path in the
 * office; the overview by default), or first to choose a new password after a temporary one.
 * Works as a plain form post too, before the page is interactive.
 */
export async function staffSignInAction(_previous: StaffSignInState | null, form: FormData): Promise<StaffSignInState> {
  const email = typeof form.get('email') === 'string' ? (form.get('email') as string) : ''
  const password = typeof form.get('password') === 'string' ? (form.get('password') as string) : ''
  const next = safeAdminPath(form.get('next'))
  const userAgent = (await headers()).get('user-agent')
  const result = await signInStaff(email, password, { userAgent })
  if (!result.ok) {
    // A wrong address or password is told beside the password, to type again; it never says which was wrong.
    const fieldErrors = result.fieldErrors ?? (result.message === STAFF_SIGN_IN_FAILED ? { password: result.message } : undefined)
    return { ok: false, message: result.message, fieldErrors, email: email.trim().slice(0, 254) }
  }
  redirect(result.staff.mustChangePassword ? `${ADMIN_PASSWORD}?next=${encodeURIComponent(next)}` : next)
}

/**
 * Whether this browser is signed in to the office. The staff cookie is same-site strict, so a page
 * opened from a link in an email or a chat arrives without it and is sent to sign in; the sign-in
 * page asks here (a same-site request, which carries the cookie) and moves straight on if so.
 */
export async function staffSessionAction(): Promise<{ signedIn: boolean }> {
  return { signedIn: Boolean(await getStaff()) }
}

export type ChangePasswordState =
  | { ok: true }
  | { ok: false; message: string; fieldErrors?: { current?: string; new?: string } }

/**
 * The signed-in staff member chooses a new password (required after a temporary one). This
 * browser stays signed in; every other session of theirs ends. The page then offers the way on.
 */
export async function changePasswordAction(_previous: ChangePasswordState | null, form: FormData): Promise<ChangePasswordState> {
  const current = typeof form.get('current') === 'string' ? (form.get('current') as string) : ''
  const chosen = typeof form.get('new') === 'string' ? (form.get('new') as string) : ''
  const result = await changeOwnPassword(current, chosen)
  if (result.ok) {
    // The office's pages this browser prefetched while the password was temporary are redirects to
    // this page: drop them, so "Continue to the office" opens the office.
    revalidatePath('/admin', 'layout')
    return { ok: true }
  }
  const errors = result.fieldErrors
  return {
    ok: false,
    message: result.message,
    fieldErrors: errors ? { current: errors.current, new: errors.next } : undefined,
  }
}
