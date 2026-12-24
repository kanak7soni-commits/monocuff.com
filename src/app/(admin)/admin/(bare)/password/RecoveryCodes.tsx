'use client'

import { useEffect, useId, useRef } from 'react'
import { createRecoveryCodesAction } from '@/app/actions/admin/auth'
import { OLD_PAGE } from '@/lib/admin-result'
import type { RecoveryCodesResult } from '@/server/admin/recovery'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { typeAgain, useFormAnswer } from '@/ui/useFormAnswer'
import styles from './password.module.css'

/** Its heading, which Before you open links to. */
const TITLE = 'recovery-codes'

const lost = (reload: boolean): RecoveryCodesResult => ({
  ok: false,
  message: reload ? OLD_PAGE.message : 'The connection was lost before your new codes could be shown. Please check your connection and try again. Your earlier codes may no longer work.',
})

/** An owner's recovery codes: made with the password, shown once, copied or written down. */
export function RecoveryCodes({ left }: { left: number }) {
  const id = useId()
  const { state, pending, form } = useFormAnswer<RecoveryCodesResult>(createRecoveryCodesAction, lost)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (state?.ok) listRef.current?.focus()
    else if (state?.fieldErrors) typeAgain(inputRef.current)
  }, [state])

  if (state?.ok) {
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(state.codes.join('\n'))
        toast({ message: 'Recovery codes copied.' })
      } catch {
        toast({ message: 'The codes could not be copied. Please write them down.' })
      }
    }
    return (
      <section className={styles.recovery} aria-labelledby={TITLE}>
        <h2 ref={listRef} id={TITLE} tabIndex={-1} className={styles.subtitle}>
          Your recovery codes
        </h2>
        <p className={styles.text}>Print these codes or write them down, and keep them in a safe place. They will not be shown again. Each code can be used once.</p>
        <ul className={styles.codes} translate="no">
          {state.codes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ul>
        <Button variant="secondary" fullWidth onClick={copy}>
          Copy codes
        </Button>
      </section>
    )
  }

  const error = state?.fieldErrors?.current
  return (
    <section className={styles.recovery} aria-labelledby={TITLE}>
      <h2 id={TITLE} className={styles.subtitle}>
        Recovery codes
      </h2>
      <p className={styles.text}>
        {left
          ? `You have ${left} unused ${left === 1 ? 'code' : 'codes'}. New codes replace them.`
          : 'You have no recovery codes. Create them to be able to sign in if you forget your password and no other owner can reset it.'}
      </p>
      <form {...form} className={styles.form} noValidate>
        <Field id={`${id}-current`} label="Password" hint="Your current password, to confirm it is you." error={error}>
          {(field) => <TextInput {...field} ref={inputRef} name="current" type="password" autoComplete="current-password" autoCapitalize="none" spellCheck={false} required />}
        </Field>
        {state && !error ? (
          <p role="alert" className={styles.alert}>
            <Icon name="alert" size={16} />
            <span>{state.message}</span>
          </p>
        ) : null}
        <Button type="submit" variant="secondary" fullWidth loading={pending} loadingLabel="Creating codes">
          {left ? 'Create new recovery codes' : 'Create recovery codes'}
        </Button>
      </form>
    </section>
  )
}
