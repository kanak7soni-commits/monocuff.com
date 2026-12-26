'use server'

import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { ADMIN_HOME, ADMIN_PASSWORD, safeAdminPath } from '@/lib/admin-paths'
import { ANSWERED_HERE, formValues } from '@/lib/form-values'
import { STAFF_SIGN_IN_FAILED, changeOwnPassword, signInStaff } from '@/server/admin/auth'
import { createRecoveryCodes, recoverWithCode, type RecoverResult, type RecoveryCodesResult } from '@/server/admin/recovery'
import { getStaff } from '@/server/admin/session'

/** Signed in: the page the office opens with. */
type Opens = { ok: true; opens: string }

/** The sign-in form's state between attempts (useFormAnswer, src/ui). The password is never sent back. */
export type StaffSignInState = Opens | { ok: false; message: string; fieldErrors?: { email?: string; password?: string }; email: string }

/**
 * The way into the office, always as a full page load: somebody else may have been signed in at this computer until
 * their session ended, and the pages the office keeps in memory would be theirs. The form loads it; one that the
 * browser sent by itself is redirected.
 */
function openOffice(form: FormData, page: string): Opens {
  if (!form.has(ANSWERED_HERE)) redirect(page)
  return { ok: true, opens: page }
}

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
  return openOffice(form, result.staff.mustChangePassword ? `${ADMIN_PASSWORD}?next=${encodeURIComponent(next)}` : next)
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
    // this page: drop them, so "Continue to the office" opens the office. The path names the folders, the
    // group in brackets with them: without it no layout is found.
    revalidatePath('/(admin)/admin', 'layout')
    return { ok: true }
  }
  const errors = result.fieldErrors
  return {
    ok: false,
    message: result.message,
    fieldErrors: errors ? { current: errors.current, new: errors.next } : undefined,
  }
}

/** The Forgotten password form's state between attempts: only the address is given back. */
export type RecoverState = Opens | (Extract<RecoverResult, { ok: false }> & { email: string })

/** Forgotten password: an owner's recovery code sets a new password and signs this browser in. */
export async function recoverAction(_previous: RecoverState | null, form: FormData): Promise<RecoverState> {
  const result = await recoverWithCode(formValues(form), { userAgent: (await headers()).get('user-agent') })
  if (!result.ok) return { ...result, email: String(form.get('email') ?? '').trim().slice(0, 254) }
  return openOffice(form, ADMIN_HOME)
}

/** New recovery codes for the signed-in owner, returned once. */
export async function createRecoveryCodesAction(_previous: RecoveryCodesResult | null, form: FormData): Promise<RecoveryCodesResult> {
  return createRecoveryCodes(form.get('current'))
}
