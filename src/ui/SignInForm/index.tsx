'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import { sendCodeAction, verifyCodeAction } from '@/app/actions/auth'
import { displayMobile, formatCountdown, formatMobileInput, mobileDigits, safeReturnPath } from '@/lib/sign-in'
import { useBrand } from '@/ui/Brand'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { oldPage } from '@/ui/old-page'
import { useShopChoices } from '@/ui/ShopChoices'
import { TextInput } from '@/ui/TextInput'
import { useFreshVisit } from '@/ui/useWhenHidden'
import { withoutCookies } from '@/ui/without-cookies'
import { takeSignInStart } from './start'
import styles from './SignInForm.module.css'

/** The number or address is asked for first, then the code sent to it. */
export type SignInStep = 'address' | 'code'

/** What a successful sign-in reports: the first sign-in with a number or address creates the account. */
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
  /** Told when the form moves between the number or address and the code. */
  onStepChange?: (step: SignInStep) => void
  className?: string
}

/** How the code reaches the customer: by SMS to a mobile number, or by email. */
type Way = 'mobile' | 'email'
type Busy = 'send' | 'resend' | 'verify' | null
type FocusTarget = 'address' | 'code'
type Message = { tone: 'status' | 'alert'; text: string }

/** When the shop cannot be reached, with the store's name now. */
const offline = (storeName: string) => `We could not connect to ${storeName}. Please check your internet connection and try again.`

/** As the server compares it, so that a code sent moments ago is recognised however the address is typed. */
const addressKey = (way: Way, typed: string) => (way === 'mobile' ? mobileDigits(typed) : typed.trim().toLowerCase() || null)
/** "+91 98200 41873", or the email address as typed. */
const shown = (way: Way, typed: string) => (way === 'mobile' ? displayMobile(typed) : typed.trim()) ?? typed

/**
 * Sign in or create an account (the SignIn board): a mobile number and a 6-digit code sent by SMS,
 * or an email address and a code sent there (STITCHFORD.md §4.7). The email address comes first
 * while the shop sends no SMS. Each step is its own form, so Enter submits it; errors from the
 * server sit by the field they concern and are announced; focus moves to the field that needs
 * attention. The first sign-in creates the account. Once signed in, nothing typed stays in the page
 * it was typed in.
 */
export function SignInForm(props: SignInFormProps) {
  const { visit, finish } = useFreshVisit()
  return <Steps key={visit} {...props} onSignedIn={finish} />
}

function Steps({ next, onSuccess, variant = 'page', onStepChange, className, onSignedIn }: SignInFormProps & { onSignedIn: () => void }) {
  const router = useRouter()
  const id = useId()
  const brand = useBrand()
  const { sends } = useShopChoices()
  const [isPending, startTransition] = useTransition()
  const [busy, setBusy] = useState<Busy>(null)

  const [step, setStep] = useState<SignInStep>('address')
  const [way, setWay] = useState<Way>(sends.sms ? 'mobile' : 'email')
  const [typed, setTyped] = useState<Record<Way, string>>({ mobile: '', email: '' })
  const [addressError, setAddressError] = useState<string | null>(null)
  const [sentTo, setSentTo] = useState<{ way: Way; address: string } | null>(null)
  const [code, setCode] = useState('')
  const [codeError, setCodeError] = useState<string | null>(null)
  const [codeMessage, setCodeMessage] = useState<Message | null>(null)
  const [resendAt, setResendAt] = useState<number | null>(null)
  const [secondsLeft, setSecondsLeft] = useState(0)

  const addressRef = useRef<HTMLInputElement>(null)
  const codeRef = useRef<HTMLInputElement>(null)
  const focusNext = useRef<{ target: FocusTarget; select?: boolean; way?: Way } | null>(null)

  const loading = (kind: Busy) => isPending && busy === kind
  const working = isPending && busy !== null
  const other: Way = way === 'mobile' ? 'email' : 'mobile'
  const otherOffered = other === 'mobile' ? sends.sms : sends.email

  // Move focus once the step or error it belongs to is on screen. A render that commits before
  // the new step or field does (effects left over from hydrating the page, say) leaves the request in place.
  useEffect(() => {
    const request = focusNext.current
    if (!request) return
    const element = (request.target === 'address' ? addressRef : codeRef).current
    if (!element || (request.way && element.name !== request.way)) return
    focusNext.current = null
    element.focus()
    if (request.select) element.select()
  })

  useEffect(() => {
    onStepChange?.(step)
  }, [step, onStepChange])

  // On the sign-in page the field is drawn before the page is interactive. A number or address typed
  // (or filled in by the browser) by then is in the field but not yet in state: take it up, so the
  // next render does not clear it.
  useEffect(() => {
    const field = addressRef.current
    if (field?.value) setTyped((current) => ({ ...current, [field.name as Way]: current[field.name as Way] || field.value }))
  }, [])

  // From "Create an account" on the order confirmation, the page opens with the order's own number or address.
  useEffect(() => {
    const start = variant === 'page' ? takeSignInStart() : null
    if (!start || !(start.way === 'mobile' ? sends.sms : sends.email)) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- known only in the browser, once this page is shown
    setWay(start.way)
    setTyped((current) => ({ ...current, [start.way]: start.way === 'mobile' ? formatMobileInput(start.address) : start.address }))
    setAddressError(null)
    setStep('address')
  }, [variant, sends])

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

  function startCountdown(seconds: number) {
    setSecondsLeft(Math.max(0, Math.ceil(seconds)))
    setResendAt(Date.now() + seconds * 1000)
  }

  function run(kind: Exclude<Busy, null>, task: () => Promise<void>, onFailure: (message: string) => void) {
    setBusy(kind)
    startTransition(async () => {
      try {
        await task()
      } catch (error) {
        onFailure(oldPage(error) ?? offline(brand.name))
      }
      // The form is ready again, though the page may still be drawing itself for the session that the first
      // request gives a browser. Once signed in, it stays busy until the page has moved on.
      if (kind !== 'verify') setBusy(null)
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

  /* ───────── Step 1: the mobile number or email address ───────── */

  function goToCode() {
    focusNext.current = { target: 'code' }
    setStep('code')
  }

  function sendCode(kind: 'send' | 'resend', by: Way, address: string) {
    const key = addressKey(by, address)
    const refuse = (message: string) => (kind === 'resend' ? setCodeMessage({ tone: 'alert', text: message }) : setAddressError(message))
    setCodeMessage(null)
    const blocked = withoutCookies('sign in')
    if (blocked) return refuse(blocked)

    run(
      kind,
      async () => {
        const result = await sendCodeAction(by, address)
        if (result.ok) {
          setSentTo({ way: by, address })
          if (by === 'mobile') setTyped((current) => ({ ...current, mobile: formatMobileInput(address) }))
          startCountdown(result.resendInSeconds)
          setCode('')
          setCodeError(null)
          if (kind === 'resend') {
            setCodeMessage({ tone: 'status', text: `We have sent a new code to ${shown(by, address)}.` })
            focusNext.current = { target: 'code' }
          } else {
            goToCode()
          }
          return
        }
        // A code was sent there moments ago and still works: return to it rather than refuse.
        if (kind === 'send' && result.retryInSeconds && key && sentTo?.way === by && key === addressKey(by, sentTo.address)) {
          startCountdown(result.retryInSeconds)
          goToCode()
          return
        }
        if (result.retryInSeconds) startCountdown(result.retryInSeconds)
        if (kind === 'resend') {
          setCodeMessage({ tone: result.retryInSeconds ? 'status' : 'alert', text: result.message })
        } else {
          setAddressError(result.message)
          focusNext.current = { target: 'address', select: true }
        }
      },
      refuse,
    )
  }

  /**
   * The first step is a form action rather than a submit handler: pressed before the page is
   * interactive, the form is not sent the browser's way (which would put the number in the
   * address and lose `?next=`); React keeps the press and replays it once the page is ready.
   */
  function onAddressAction(formData: FormData) {
    if (working) return
    const address = String(formData.get(way) ?? typed[way])
    // What a form action sets, React draws only once the action has ended, here with the answer: the wait is drawn now.
    flushSync(() => {
      setTyped((current) => ({ ...current, [way]: address }))
      setAddressError(null)
      setBusy('send')
    })
    sendCode('send', way, address)
  }

  /** The other way to receive a code, from either step. */
  function changeWay() {
    setAddressError(null)
    setCode('')
    setCodeError(null)
    setCodeMessage(null)
    setWay(other)
    focusNext.current = { target: 'address', way: other }
    setStep('address')
  }

  /* ───────── Step 2: the code ───────── */

  function onCodeSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    // Enter in the field submits the form even while the button is busy: send only once.
    if (!sentTo || working) return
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
        const result = await verifyCodeAction(sentTo.way, sentTo.address, code)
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

  function changeAddress() {
    setCode('')
    setCodeError(null)
    setCodeMessage(null)
    focusNext.current = { target: 'address', select: true }
    setStep('address')
  }

  const autofocus = variant === 'drawer' ? { 'data-autofocus': true } : {}
  // The drawer's title is an h2; on the page the h1 is the title and sections are h2.
  const Heading = variant === 'drawer' ? 'h3' : 'h2'
  const rootClass = className ? `${styles.root} ${className}` : styles.root
  const useOther = otherOffered ? (
    <button type="button" className={styles.textButton} onClick={changeWay}>
      {other === 'email' ? 'Use your email address instead' : 'Use your mobile number instead'}
    </button>
  ) : null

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
                Sent to <span className={sentTo.way === 'mobile' ? styles.number : styles.email}>{shown(sentTo.way, sentTo.address)}</span>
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
                onClick={() => sendCode('resend', sentTo.way, sentTo.address)}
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
              <button type="button" className={styles.textButton} onClick={changeAddress}>
                {sentTo.way === 'mobile' ? 'Change number' : 'Change email address'}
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
            {sentTo.way === 'mobile'
              ? `Codes usually arrive within a minute. Check the number above${otherOffered ? ', or sign in with your email address' : ''}.`
              : `Codes usually arrive within a minute. Check the address above and your spam folder${otherOffered ? ', or sign in with your mobile number' : ''}.`}
          </p>
          {useOther}
        </section>
      </div>
    )
  }

  const byMobile = way === 'mobile'
  return (
    <div className={rootClass} data-sign-in-form="">
      <form className={styles.form} action={onAddressAction} noValidate>
        <Field
          key={way}
          id={`${id}-${way}`}
          label={byMobile ? 'Mobile number' : 'Email address'}
          hint={byMobile ? 'We will send a 6-digit code by SMS.' : 'We will send a 6-digit code to this address.'}
          error={addressError ?? undefined}
        >
          {(field) => (
            <TextInput
              {...field}
              {...autofocus}
              {...(byMobile
                ? { prefix: '+91', type: 'tel', inputMode: 'numeric' as const, autoComplete: 'tel-national' }
                : { type: 'email', inputMode: 'email' as const, autoComplete: 'email', autoCapitalize: 'none', spellCheck: false, maxLength: 254 })}
              ref={addressRef}
              name={way}
              className={styles.input}
              enterKeyHint="send"
              value={typed[way]}
              onChange={(event) => {
                const { value } = event.target
                setTyped((current) => ({ ...current, [way]: value }))
                if (addressError) setAddressError(null)
              }}
              onBlur={byMobile ? () => setTyped((current) => ({ ...current, mobile: formatMobileInput(current.mobile) })) : undefined}
            />
          )}
        </Field>
        <Button type="submit" size="lg" fullWidth loading={loading('send')} loadingLabel="Sending your code">
          Send code
        </Button>
        {useOther}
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
