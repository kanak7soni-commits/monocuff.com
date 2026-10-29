'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { ADMIN_PASSWORD, ADMIN_SIGN_IN, safeAdminPath } from '@/lib/admin-paths'
import { changeOwnPassword, signInStaff } from '@/server/admin/auth'
import { getStaff, signOutStaff } from '@/server/admin/session'

/** The sign-in form's state between attempts (useActionState). The password is never sent back. */
export type StaffSignInState =
  | { ok: true }
  | { ok: false; message: string; fieldErrors?: { email?: string; password?: string }; email: string }

/**
 * Signs a staff member in from the office's sign-in form, then goes to `next` (a path in the
 * office; the overview by default), or first to choose a new password after a temporary one.
 * Works as a plain form post too, before the page is interactive.
 */
export async function staffSignInAction(_previous: StaffSignInState, form: FormData): Promise<StaffSignInState> {
  const email = typeof form.get('email') === 'string' ? (form.get('email') as string) : ''
  const password = typeof form.get('password') === 'string' ? (form.get('password') as string) : ''
  const next = safeAdminPath(form.get('next'))
  const userAgent = (await headers()).get('user-agent')
  const result = await signInStaff(email, password, { userAgent })
  if (!result.ok) return { ok: false, message: result.message, fieldErrors: result.fieldErrors, email: email.trim().slice(0, 254) }
  redirect(result.staff.mustChangePassword ? `${ADMIN_PASSWORD}?next=${encodeURIComponent(next)}` : next)
}

/** Signs this browser out of the office and returns to the sign-in page. */
export async function staffSignOutAction(): Promise<void> {
  await signOutStaff()
  redirect(ADMIN_SIGN_IN)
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
  | { ok: true; done: boolean }
  | { ok: false; message: string; fieldErrors?: { current?: string; next?: string } }

/** The signed-in staff member chooses a new password; their other sessions end. */
export async function changePasswordAction(_previous: ChangePasswordState, form: FormData): Promise<ChangePasswordState> {
  const current = typeof form.get('current') === 'string' ? (form.get('current') as string) : ''
  const next = typeof form.get('new') === 'string' ? (form.get('new') as string) : ''
  const result = await changeOwnPassword(current, next)
  if (!result.ok) return result
  return { ok: true, done: true }
}
