'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from 'react'
import { passwordSignInAction, sendCodeAction, verifyCodeAction } from '@/app/actions/auth'
import { displayMobile, formatCountdown, formatMobileInput, mobileDigits, safeReturnPath } from '@/lib/sign-in'
import { useBrand } from '@/ui/Brand'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { TextInput } from '@/ui/TextInput'
import { useFreshVisit } from '@/ui/useWhenHidden'
import styles from './SignInForm.module.css'

export type SignInStep = 'mobile' | 'code' | 'email'

/** What a successful sign-in reports: a first sign-in with a mobile number creates the account. */
export interface SignInSuccess {
  isNewCustomer: boolean
}

export interface SignInFormProps {
  /**
   * Where to go once signed in (a same-site path; anything else is ignored). On the sign-in page
   * without `next`, the page's own `?next=` is used, else /account.
   */
  next?: string
  /** Called once signed in, after the page data has been refreshed (the drawer shows its welcome). */
  onSuccess?: (result: SignInSuccess) => void
  /** `drawer` focuses the first field when the drawer opens; `page` replaces the history entry on success. */
  variant?: 'drawer' | 'page'
  /** Told when the form moves between the mobile number, the code and email and password. */
  onStepChange?: (step: SignInStep) => void
  className?: string
}

type Busy = 'send' | 'resend' | 'verify' | 'password' | null
type FocusTarget = 'mobile' | 'code' | 'email' | 'password'
type Message = { tone: 'status' | 'alert'; text: string }

/** When the shop cannot be reached, with the store's name now. */
const offline = (storeName: string) => `We could not connect to ${storeName}. Please check your internet connection and try again.`

/** Enough of an email address to be worth asking the server about: something@something.something. */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * Sign in or create an account (the SignIn board): a mobile number and a 6-digit code sent by
 * SMS, with email and password as the alternative. Each step is its own form, so Enter submits
 * it; errors from the server sit by the field they concern and are announced; focus moves to the
 * field that needs attention. A first sign-in with a mobile number creates the account. Once signed
 * in, nothing typed (a mobile number, a password) stays in the page it was typed in.
 */
export function SignInForm(props: SignInFormProps) {
  const { visit, finish } = useFreshVisit()
  return <Steps key={visit} {...props} onSignedIn={finish} />
}

function Steps({ next, onSuccess, variant = 'page', onStepChange, className, onSignedIn }: SignInFormProps & { onSignedIn: () => void }) {
  const router = useRouter()
  const id = useId()
  const brand = useBrand()
  const [isPending, startTransition] = useTransition()
  const [busy, setBusy] = useState<Busy>(null)

  const [step, setStep] = useState<SignInStep>('mobile')
  const [mobile, setMobile] = useState('')
  const [mobileError, setMobileError] = useState<string | null>(null)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [codeError, setCodeError] = useState<string | null>(null)
  const [codeMessage, setCodeMessage] = useState<Message | null>(null)
  const [resendAt, setResendAt] = useState<number | null>(null)
  const [secondsLeft, setSecondsLeft] = useState(0)
  const [email, setEmail] = useState('')
  const [emailError, setEmailError] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [passwordError, setPasswordError] = useState<string | null>(null)

  const mobileRef = useRef<HTMLInputElement>(null)
  const codeRef = useRef<HTMLInputElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const focusNext = useRef<{ target: FocusTarget; select?: boolean } | null>(null)

  const loading = (kind: Busy) => isPending && busy === kind

  // Move focus once the step or error it belongs to is on screen. A render that commits before
  // the new step does (effects left over from hydrating the page, say) leaves the request in place.
  useEffect(() => {
    const request = focusNext.current
    if (!request) return
    const refs = { mobile: mobileRef, code: codeRef, email: emailRef, password: passwordRef }
    const element = refs[request.target].current
    if (!element) return
    focusNext.current = null
    element.focus()
    if (request.select) element.select()
  })

  useEffect(() => {
    onStepChange?.(step)
  }, [step, onStepChange])

  // On the sign-in page the field is drawn before the page is interactive. A number typed (or
  // filled in by the browser) by then is in the field but not yet in state: take it up, so the
  // next render does not clear it.
  useEffect(() => {
    const typed = mobileRef.current?.value
    if (typed) setMobile((current) => current || typed)
  }, [])

  // The resend countdown. Only whole-second changes re-render.
  useEffect(() => {
    if (resendAt === null) return
    const tick = () => {
      const left = Math.max(0, Math.ceil((resendAt - Date.now()) / 1000))
      setSecondsLeft(left)
      if (left === 0) window.clearInterval(timer)
    }
    const timer = window.setInterval(tick, 250)
    return () => window.clearInterval(timer)
  }, [resendAt])

  function goTo(nextStep: SignInStep, target: FocusTarget) {
    focusNext.current = { target }
    setStep(nextStep)
  }

  function startCountdown(seconds: number) {
    setSecondsLeft(Math.max(0, Math.ceil(seconds)))
    setResendAt(Date.now() + seconds * 1000)
  }

  function run(kind: Exclude<Busy, null>, task: () => Promise<void>, onFailure: (message: string) => void) {
    setBusy(kind)
    startTransition(async () => {
      try {
        await task()
      } catch {
        onFailure(offline(brand.name))
      }
    })
  }

  function succeed(result: SignInSuccess) {
    onSignedIn()
    startTransition(() => {
      router.refresh()
      const target = next ? safeReturnPath(next) : variant === 'page' ? returnPathFromLocation() : null
      if (target) {
        const here = `${window.location.pathname}${window.location.search}`
        if (variant === 'page' || target === here) router.replace(target)
        else router.push(target)
      }
      onSuccess?.(result)
    })
  }

  /* ───────── Step 1: mobile number ───────── */

  function sendCode(kind: 'send' | 'resend', typed: string = mobile) {
    const number = kind === 'resend' && sentTo ? sentTo : typed
    const digits = mobileDigits(number)
    if (kind === 'send') setMobileError(null)
    setCodeMessage(null)

    run(
      kind,
      async () => {
        const result = await sendCodeAction(number)
        if (result.ok) {
          setSentTo(digits)
          setMobile(formatMobileInput(number))
          startCountdown(result.resendInSeconds)
          setCode('')
          setCodeError(null)
          if (kind === 'resend') {
            setCodeMessage({ tone: 'status', text: `We have sent a new code to ${displayMobile(number)}.` })
            focusNext.current = { target: 'code' }
          } else {
            goTo('code', 'code')
          }
          return
        }
        // A code went to this number moments ago and still works: return to it rather than refuse.
        if (kind === 'send' && result.retryInSeconds && digits && digits === sentTo) {
          startCountdown(result.retryInSeconds)
          goTo('code', 'code')
          return
        }
        if (result.retryInSeconds) startCountdown(result.retryInSeconds)
        if (kind === 'resend') {
          setCodeMessage({ tone: result.retryInSeconds ? 'status' : 'alert', text: result.message })
        } else {
          setMobileError(result.message)
          focusNext.current = { target: 'mobile', select: true }
        }
      },
      (message) => (kind === 'resend' ? setCodeMessage({ tone: 'alert', text: message }) : setMobileError(message)),
    )
  }

  /**
   * The mobile step is a form action rather than a submit handler: pressed before the page is
   * interactive, the form is not sent the browser's way (which would put the number in the
   * address and lose `?next=`); React keeps the press and replays it once the page is ready.
   */
  function onMobileAction(formData: FormData) {
    if (isPending) return
    const typed = String(formData.get('mobile') ?? mobile)
    setMobile(typed)
    sendCode('send', typed)
  }

  /* ───────── Step 2: the code ───────── */

  function onCodeSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    // Enter in the field submits the form even while the button is busy: send only once.
    if (!sentTo || isPending) return
    setCodeMessage(null)
    if (code.length !== 6) {
      setCodeError('Please enter all 6 digits of the code.')
      codeRef.current?.focus()
      return
    }
    setCodeError(null)
    run(
      'verify',
      async () => {
        const result = await verifyCodeAction(sentTo, code)
        if (result.ok) {
          succeed(result)
          return
        }
        setCodeError(result.message)
        focusNext.current = { target: 'code', select: true }
      },
      (message) => setCodeError(message),
    )
  }

  function changeNumber() {
    setCode('')
    setCodeError(null)
    setCodeMessage(null)
    focusNext.current = { target: 'mobile', select: true }
    setStep('mobile')
  }

  /* ───────── Email and password ───────── */

  function onPasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isPending) return
    const trimmed = email.trim()
    const emailProblem = !trimmed
      ? 'Please enter your email address.'
      : EMAIL_SHAPE.test(trimmed)
        ? null
        : 'Enter an email address, for example name@example.in.'
    const passwordProblem = password ? null : 'Please enter your password.'
    setEmailError(emailProblem)
    setPasswordError(passwordProblem)
    if (emailProblem || passwordProblem) {
      ;(emailProblem ? emailRef : passwordRef).current?.focus()
      return
    }
    run(
      'password',
      async () => {
        const result = await passwordSignInAction(email, password)
        if (result.ok) {
          succeed(result)
          return
        }
        setPasswordError(result.message)
        focusNext.current = { target: 'password', select: true }
      },
      (message) => setPasswordError(message),
    )
  }

  function switchToEmail() {
    setMobileError(null)
    goTo('email', 'email')
  }

  function switchToMobile() {
    setEmailError(null)
    setPasswordError(null)
    goTo('mobile', 'mobile')
  }

  const autofocus = variant === 'drawer' ? { 'data-autofocus': true } : {}
  // The drawer's title is an h2; on the page the h1 is the title and sections are h2.
  const Heading = variant === 'drawer' ? 'h3' : 'h2'
  const sentToLabel = sentTo ? displayMobile(sentTo) : null
  const rootClass = className ? `${styles.root} ${className}` : styles.root

  if (step === 'code' && sentTo) {
    return (
      <div className={rootClass} data-sign-in-form="">
        <form className={styles.form} onSubmit={onCodeSubmit} noValidate>
          <Field
            id={`${id}-code`}
            label="6-digit code"
            error={codeError ?? undefined}
            hint={
              <>
                Sent to <span className={styles.number}>{sentToLabel}</span>
              </>
            }
          >
            {(field) => (
              <TextInput
                {...field}
                {...autofocus}
                ref={codeRef}
                name="code"
                className={styles.code}
                inputMode="numeric"
                autoComplete="one-time-code"
                enterKeyHint="go"
                pattern="[0-9]*"
                maxLength={6}
                spellCheck={false}
                value={code}
                onChange={(event) => {
                  setCode(event.target.value.replace(/\D/g, '').slice(0, 6))
                  if (codeError) setCodeError(null)
                }}
              />
            )}
          </Field>

          <div className={styles.codeMeta}>
            <div className={styles.codeActions}>
              <button
                type="button"
                className={styles.textButton}
                disabled={secondsLeft > 0 || loading('resend')}
                onClick={() => sendCode('resend')}
              >
                {secondsLeft > 0 ? (
                  <span>
                    Resend code in <Countdown seconds={secondsLeft} />
                  </span>
                ) : loading('resend') ? (
                  'Sending a new code'
                ) : (
                  'Resend code'
                )}
              </button>
              <button type="button" className={styles.textButton} onClick={changeNumber}>
                Change number
              </button>
            </div>
            <p role="status" className={styles.message}>
              {codeMessage?.tone === 'status' ? codeMessage.text : null}
            </p>
            {codeMessage?.tone === 'alert' ? (
              <p role="alert" className={styles.alert}>
                <Icon name="alert" size={16} />
                <span>{codeMessage.text}</span>
              </p>
            ) : null}
          </div>

          <Button type="submit" size="lg" fullWidth loading={loading('verify')} loadingLabel="Signing you in">
            Verify and sign in
          </Button>
        </form>

        <section className={styles.help} aria-labelledby={`${id}-help`}>
          <Heading id={`${id}-help`} className={styles.helpTitle}>
            Not received your code?
          </Heading>
          <p className={styles.helpText}>
            Codes usually arrive within a minute. Check the number above, or sign in with your email address.
          </p>
          <button type="button" className={styles.textButton} onClick={switchToEmail}>
            Use email and password instead
          </button>
        </section>
      </div>
    )
  }

  if (step === 'email') {
    return (
      <div className={rootClass} data-sign-in-form="">
        <form className={styles.form} onSubmit={onPasswordSubmit} noValidate>
          <Field id={`${id}-email`} label="Email address" error={emailError ?? undefined}>
            {(field) => (
              <TextInput
                {...field}
                {...autofocus}
                ref={emailRef}
                name="email"
                type="email"
                className={styles.input}
                autoComplete="email"
                inputMode="email"
                spellCheck={false}
                autoCapitalize="none"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value)
                  if (emailError) setEmailError(null)
                }}
              />
            )}
          </Field>
          <Field id={`${id}-password`} label="Password" error={passwordError ?? undefined}>
            {(field) => (
              <TextInput
                {...field}
                ref={passwordRef}
                name="password"
                type="password"
                className={styles.input}
                autoComplete="current-password"
                enterKeyHint="go"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value)
                  if (passwordError) setPasswordError(null)
                }}
              />
            )}
          </Field>
          <Button type="submit" size="lg" fullWidth loading={loading('password')} loadingLabel="Signing you in">
            Sign in
          </Button>
          <button type="button" className={styles.textButton} onClick={switchToMobile}>
            Use mobile number instead
          </button>
        </form>
      </div>
    )
  }

  return (
    <div className={rootClass} data-sign-in-form="">
      <form className={styles.form} action={onMobileAction} noValidate>
        <Field id={`${id}-mobile`} label="Mobile number" hint="We will send a 6-digit code by SMS." error={mobileError ?? undefined}>
          {(field) => (
            <TextInput
              {...field}
              {...autofocus}
              ref={mobileRef}
              prefix="+91"
              name="mobile"
              type="tel"
              className={styles.input}
              inputMode="numeric"
              autoComplete="tel-national"
              enterKeyHint="send"
              value={mobile}
              onChange={(event) => {
                setMobile(event.target.value)
                if (mobileError) setMobileError(null)
              }}
              onBlur={() => setMobile((value) => formatMobileInput(value))}
            />
          )}
        </Field>
        <Button type="submit" size="lg" fullWidth loading={loading('send')} loadingLabel="Sending your code">
          Send code
        </Button>
        <button type="button" className={styles.textButton} onClick={switchToEmail}>
          Use email and password instead
        </button>
      </form>
    </div>
  )
}

/** "0:24", with tabular figures for the digits only (a tabular colon is as wide as a digit). */
function Countdown({ seconds }: { seconds: number }) {
  const [minutes, rest] = formatCountdown(seconds).split(':')
  return (
    <>
      <span className="num">{minutes}</span>:<span className="num">{rest}</span>
    </>
  )
}

/** The sign-in page's own `?next=`, checked, for a form on the page that was not given one. */
function returnPathFromLocation(): string {
  return safeReturnPath(new URLSearchParams(window.location.search).get('next'))
}
