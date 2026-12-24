'use client'

import { useEffect, useId, useRef } from 'react'
import { changePasswordAction, type ChangePasswordState } from '@/app/actions/admin/auth'
import { OLD_PAGE } from '@/lib/admin-result'
import { STAFF_PASSWORD_MIN } from '@/lib/staff-account'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Notice } from '@/ui/Notice'
import { TextInput } from '@/ui/TextInput'
import { typeAgain, useFormAnswer } from '@/ui/useFormAnswer'
import styles from './password.module.css'

/** Said when no answer came back. The password may have been changed all the same: the form sent again then says so (src/server/admin/auth.ts, recovery.ts). */
export const PASSWORD_LOST = 'The connection was lost before your new password was confirmed. Please check your connection and try again.'

const lost = (reload: boolean): ChangePasswordState => ({ ok: false, message: reload ? OLD_PAGE.message : PASSWORD_LOST })

export interface ChangePasswordFormProps {
  /** The staff member's email address, for password managers (a hidden username field). */
  email: string
  /** Signed in with a temporary password given by an owner. */
  temporary: boolean
  /** Where to go once the new password is saved. */
  next: string
}

/** Current (or temporary) password and the new one. After saving, the way on to the office. */
export function ChangePasswordForm({ email, temporary, next }: ChangePasswordFormProps) {
  const id = useId()
  const { state, pending, form } = useFormAnswer<ChangePasswordState>(changePasswordAction, lost)
  const currentRef = useRef<HTMLInputElement>(null)
  const newRef = useRef<HTMLInputElement>(null)
  const doneRef = useRef<HTMLDivElement>(null)

  const failed = state && !state.ok ? state : null
  const currentError = failed?.fieldErrors?.current
  const newError = failed?.fieldErrors?.new
  const generalError = failed && !currentError && !newError ? failed.message : null

  useEffect(() => {
    if (state?.ok) doneRef.current?.focus()
    else if (currentError || newError) typeAgain((currentError ? currentRef : newRef).current)
  }, [state, currentError, newError])

  if (state?.ok) {
    return (
      <div ref={doneRef} tabIndex={-1} className={styles.done}>
        <Notice tone="success" title="Password changed.">
          You have been signed out on all other devices.
        </Notice>
        <Button href={next} size="lg" fullWidth>
          Continue to the office
        </Button>
      </div>
    )
  }

  return (
    <form {...form} className={styles.form} noValidate>
      {/* For password managers: whose password this is. */}
      <input type="text" name="username" autoComplete="username" defaultValue={email} hidden readOnly />
      <Field id={`${id}-current`} label={temporary ? 'Temporary password' : 'Current password'} error={currentError}>
        {(field) => (
          <TextInput {...field} ref={currentRef} name="current" type="password" autoComplete="current-password" required autoCapitalize="none" spellCheck={false} />
        )}
      </Field>
      <Field
        id={`${id}-new`}
        label="New password"
        hint={`At least ${STAFF_PASSWORD_MIN} characters.`}
        error={newError}
      >
        {(field) => (
          <TextInput {...field} ref={newRef} name="new" type="password" autoComplete="new-password" required minLength={STAFF_PASSWORD_MIN} autoCapitalize="none" spellCheck={false} />
        )}
      </Field>
      {generalError ? (
        <p role="alert" className={styles.alert}>
          <Icon name="alert" size={16} />
          <span>{generalError}</span>
        </p>
      ) : null}
      <Button type="submit" size="lg" fullWidth loading={pending} loadingLabel="Saving new password">
        Save new password
      </Button>
    </form>
  )
}
