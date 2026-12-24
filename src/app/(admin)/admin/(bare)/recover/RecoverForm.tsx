'use client'

import { useEffect, useId, useRef } from 'react'
import { recoverAction, type RecoverState } from '@/app/actions/admin/auth'
import { OLD_PAGE } from '@/lib/admin-result'
import { STAFF_PASSWORD_MIN } from '@/lib/staff-account'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { TextInput } from '@/ui/TextInput'
import { useFormAnswer } from '@/ui/useFormAnswer'
import { PASSWORD_LOST } from '../password/ChangePasswordForm'
import styles from '../password/password.module.css'

const lost = (reload: boolean): RecoverState => ({ ok: false, message: reload ? OLD_PAGE.message : PASSWORD_LOST, email: '' })

/** Email address, recovery code and the new password. A form action, so it works before the page is interactive. */
export function RecoverForm() {
  const id = useId()
  const formRef = useRef<HTMLFormElement>(null)
  const { state, posted, pending, form } = useFormAnswer<RecoverState>(recoverAction, lost)
  const errors = state?.fieldErrors ?? {}

  useEffect(() => {
    if (state) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [state])

  return (
    <form ref={formRef} {...form} className={styles.form} noValidate>
      <Field id={`${id}-email`} label="Email address" error={errors.email}>
        {(field) => <TextInput {...field} name="email" type="email" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required defaultValue={posted?.email ?? ''} />}
      </Field>
      <Field id={`${id}-code`} label="Recovery code" hint="Each code can be used once." error={errors.code}>
        {(field) => <TextInput {...field} name="code" autoComplete="off" autoCapitalize="none" spellCheck={false} required maxLength={60} />}
      </Field>
      <Field id={`${id}-password`} label="New password" hint={`At least ${STAFF_PASSWORD_MIN} characters.`} error={errors.password}>
        {(field) => <TextInput {...field} name="password" type="password" autoComplete="new-password" autoCapitalize="none" spellCheck={false} required minLength={STAFF_PASSWORD_MIN} />}
      </Field>
      {state && !state.fieldErrors ? (
        <p role="alert" className={styles.alert}>
          <Icon name="alert" size={16} />
          <span>{state.message}</span>
        </p>
      ) : null}
      <Button type="submit" size="lg" fullWidth loading={pending} loadingLabel="Setting new password">
        Set password and sign in
      </Button>
    </form>
  )
}
