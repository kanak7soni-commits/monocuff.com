'use client'

import { useActionState, useEffect, useId, useRef } from 'react'
import { changePasswordAction, type ChangePasswordState } from '@/app/actions/admin/auth'
import { STAFF_PASSWORD_MIN } from '@/lib/staff-account'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Notice } from '@/ui/Notice'
import { TextInput } from '@/ui/TextInput'
import styles from './password.module.css'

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
  const [state, formAction, pending] = useActionState<ChangePasswordState | null, FormData>(changePasswordAction, null)
  const currentRef = useRef<HTMLInputElement>(null)
  const newRef = useRef<HTMLInputElement>(null)
  const doneRef = useRef<HTMLDivElement>(null)

  const failed = state && !state.ok ? state : null
  const currentError = failed?.fieldErrors?.current
  const newError = failed?.fieldErrors?.new
  const generalError = failed && !currentError && !newError ? failed.message : null

  useEffect(() => {
    if (state?.ok) doneRef.current?.focus()
    else if (failed) (currentError ? currentRef : newRef).current?.focus()
  }, [state, failed, currentError])

  if (state?.ok) {
    return (
      <div ref={doneRef} tabIndex={-1} className={styles.done}>
        <Notice tone="success" title="Your new password is saved.">
          You are still signed in here. Anywhere else you were signed in, you will need to sign in again.
        </Notice>
        <Button href={next} size="lg" fullWidth>
          Continue to the office
        </Button>
      </div>
    )
  }

  return (
    <form action={formAction} className={styles.form} noValidate>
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
        hint={`At least ${STAFF_PASSWORD_MIN} characters. A short sentence you will remember works well.`}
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
      <Button type="submit" size="lg" fullWidth loading={pending} loadingLabel="Saving your new password">
        Save new password
      </Button>
    </form>
  )
}
