'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { staffSessionAction, staffSignInAction, type StaffSignInState } from '@/app/actions/admin/auth'
import { safeAdminPath } from '@/lib/admin-paths'
import { OLD_PAGE } from '@/lib/admin-result'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { TextInput } from '@/ui/TextInput'
import { typeAgain, useFormAnswer } from '@/ui/useFormAnswer'
import { withoutCookies } from '@/ui/without-cookies'
import styles from './sign-in.module.css'

/** The form's id: the page puts `next` in a hidden field outside it (`form=`), once it has read the address. */
export const STAFF_SIGN_IN_FORM = 'staff-sign-in'

const lost = (reload: boolean): StaffSignInState => ({
  ok: false,
  message: reload ? OLD_PAGE.message : 'The connection was lost before you were signed in. Please check your connection and try again.',
  email: '',
})

/** The office finds a signed-in member of staff again by a cookie: a browser that keeps none would come back here without a word. */
export function needsCookies(): { ok: false; message: string; email: string } | undefined {
  const message = withoutCookies('sign in')
  return message ? { ok: false, message, email: '' } : undefined
}

/**
 * Email address and password. A form action, so it works as soon as the page arrives, before it
 * is interactive. Problems are announced beside the field they concern and focus moves there; the
 * one message for a wrong address or password never says which it was.
 */
export function StaffSignInForm() {
  const id = useId()
  const { state, posted, pending, form } = useFormAnswer<StaffSignInState>(staffSignInAction, lost, needsCookies)
  const [showPassword, setShowPassword] = useState(false)
  // A refusal goes once something is typed, so that the next one is new on the page and is read out again.
  const [answered, setAnswered] = useState<StaffSignInState | null>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)

  /*
   * The office's cookie is same-site strict, so a link to an office page followed from an email
   * or a chat arrives without it and lands here. Asking the server from this page (a same-site
   * request, which carries the cookie) tells whether this browser is in fact signed in. The office
   * is then loaded afresh, as after signing in (src/app/actions/admin/auth.ts).
   */
  useEffect(() => {
    let cancelled = false
    staffSessionAction()
      .then(({ signedIn }) => {
        if (!signedIn || cancelled) return
        window.location.replace(safeAdminPath(new URLSearchParams(window.location.search).get('next')))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  const failed = state && !state.ok && state !== answered ? state : null
  const emailError = failed?.fieldErrors?.email
  const passwordError = failed?.fieldErrors?.password
  const generalError = failed && !emailError && !passwordError ? failed.message : null

  // After a refusal, focus moves to the field concerned (the password, to type it again).
  useEffect(() => {
    if (emailError) emailRef.current?.focus()
    else if (passwordError) typeAgain(passwordRef.current)
  }, [failed, emailError, passwordError])

  return (
    <form id={STAFF_SIGN_IN_FORM} {...form} onInput={() => setAnswered(state)} className={styles.form} noValidate>
      <Field id={`${id}-email`} label="Email address" error={emailError}>
        {(field) => (
          <TextInput
            {...field}
            ref={emailRef}
            name="email"
            type="email"
            autoComplete="username"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            required
            defaultValue={posted && !posted.ok ? posted.email : ''}
          />
        )}
      </Field>

      <Field id={`${id}-password`} label="Password" error={passwordError}>
        {(field) => (
          <span className={styles.passwordRow}>
            <TextInput
              {...field}
              ref={passwordRef}
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="go"
              required
              className={styles.passwordInput}
            />
            <button type="button" className={styles.show} aria-pressed={showPassword} onClick={() => setShowPassword((shown) => !shown)}>
              Show<span className="visually-hidden"> password</span>
            </button>
          </span>
        )}
      </Field>

      {generalError ? (
        <p role="alert" className={styles.alert}>
          <Icon name="alert" size={16} />
          <span>{generalError}</span>
        </p>
      ) : null}

      <Button type="submit" size="lg" fullWidth loading={pending} loadingLabel="Signing in">
        Sign in
      </Button>
    </form>
  )
}
