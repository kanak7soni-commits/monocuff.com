'use client'

import { useRef, useState, useTransition, type FormEvent } from 'react'
import { testPaymentOutcomeAction } from '@/app/actions/payments'
import { formatINR, type Paise } from '@/lib/money'
import styles from '../../../gateway.module.css'

/** Test cards, as a payment partner's sandbox documents them. */
const CARD_APPROVED = '4111111111111111'
const CARD_DECLINED = '4000000000000002'
const TEST_OTP = '123456'

export interface TestGatewayProps {
  paymentId: string
  method: 'card' | 'emi' | 'netbanking'
  amount: Paise
  merchant: string
  emi: { bank: string; months: number; noCost: boolean; monthly: Paise; interest: Paise; total: Paise } | null
  /** The shop's payment page, where the shopper returns with the outcome. */
  returnUrl: string
}

type Step = 'details' | 'otp' | 'returning'

function luhn(digits: string): boolean {
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i])
    if (i % 2 === 1) {
      d *= 2
      if (d > 9) d -= 9
    }
    sum += d
  }
  return digits.length >= 12 && sum % 10 === 0
}

/** "4111111111111111" → "4111 1111 1111 1111" while typing. */
function groupCard(value: string): string {
  return value
    .replace(/\D/g, '')
    .slice(0, 19)
    .replace(/(\d{4})(?=\d)/g, '$1 ')
}

/** "0829" → "08/29" while typing. */
function formatExpiry(value: string): string {
  const d = value.replace(/\D/g, '').slice(0, 4)
  return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d
}

function expiryError(value: string, now: Date): string | null {
  const m = /^(\d{2})\/(\d{2})$/.exec(value)
  if (!m) return 'Enter the expiry date as month and year, for example 08/29.'
  const month = Number(m[1])
  const year = 2000 + Number(m[2])
  if (month < 1 || month > 12) return 'Enter a month from 01 to 12.'
  if (year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth() + 1)) return 'This card has expired.'
  return null
}

/**
 * The test gateway's hosted page: card details (or the EMI plan, then the card), the bank's
 * one-time password, or a net banking approval. The outcome is recorded with
 * testPaymentOutcomeAction and the shopper is sent back to the shop's payment page.
 */
export function TestGateway({ paymentId, method, amount, merchant, emi, returnUrl }: TestGatewayProps) {
  const [step, setStep] = useState<Step>('details')
  const [card, setCard] = useState('')
  const [expiry, setExpiry] = useState('')
  const [cvv, setCvv] = useState('')
  const [otp, setOtp] = useState('')
  const [errors, setErrors] = useState<Partial<Record<'card' | 'expiry' | 'cvv' | 'otp' | 'form', string>>>({})
  const [busy, startBusy] = useTransition()
  const otpRef = useRef<HTMLInputElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)

  function finish(outcome: 'approve' | 'decline', detail?: { cardLast4?: string; reason?: string }) {
    startBusy(async () => {
      const result = await testPaymentOutcomeAction(paymentId, outcome, detail).catch(() => null)
      if (!result?.ok) {
        setErrors({ form: 'The payment could not be updated. It may already be complete. Return to the shop to check.' })
        return
      }
      setStep('returning')
      window.location.assign(returnUrl)
    })
  }

  function submitCard(event: FormEvent) {
    event.preventDefault()
    const digits = card.replace(/\D/g, '')
    const next: typeof errors = {}
    if (!luhn(digits)) next.card = 'Check the card number.'
    else if (digits !== CARD_APPROVED && digits !== CARD_DECLINED) next.card = 'In test mode, use one of the test cards listed below.'
    const exp = expiryError(expiry, new Date())
    if (exp) next.expiry = exp
    if (!/^\d{3,4}$/.test(cvv)) next.cvv = 'Enter the 3-digit CVV from the back of the card, or 4 digits on the front of an American Express card.'
    setErrors(next)
    const first = (['card', 'expiry', 'cvv'] as const).find((k) => next[k])
    if (first) {
      document.getElementById(`gw-${first}`)?.focus()
      return
    }
    if (digits === CARD_DECLINED) {
      finish('decline', { reason: 'Declined by the card issuer' })
      return
    }
    setStep('otp')
    requestAnimationFrame(() => otpRef.current?.focus())
  }

  function submitOtp(event: FormEvent) {
    event.preventDefault()
    if (otp !== TEST_OTP) {
      setErrors({ otp: 'That one-time password is not right. In test mode it is 123456.' })
      otpRef.current?.focus()
      return
    }
    finish('approve', { cardLast4: card.replace(/\D/g, '').slice(-4) })
  }

  const cancel = (
    <button type="button" className={styles.link} onClick={() => finish('decline', { reason: 'Cancelled on the payment page' })} disabled={busy}>
      Cancel payment
    </button>
  )

  return (
    <div className={styles.card}>
      <header className={styles.top}>
        <h1 ref={headingRef} className={styles.brand}>
          Test payment gateway
        </h1>
        <p className={styles.banner} role="note">
          Test mode. No money will be taken.
        </p>
      </header>

      <dl className={styles.summary}>
        <div>
          <dt>Paying</dt>
          <dd>{merchant}</dd>
        </div>
        <div>
          <dt>Amount</dt>
          <dd className={styles.amount}>{formatINR(amount)}</dd>
        </div>
      </dl>

      {errors.form ? (
        <p className={styles.error} role="alert">
          {errors.form}{' '}
          <a href={returnUrl}>Return to the shop</a>
        </p>
      ) : null}

      {step === 'returning' ? (
        <p className={styles.status} role="status">
          Returning you to {merchant}.
        </p>
      ) : method === 'netbanking' ? (
        <section className={styles.section} aria-labelledby="gw-nb">
          <h2 id="gw-nb" className={styles.h2}>
            Net banking
          </h2>
          <p className={styles.text}>In test mode, choose what the bank does with this payment.</p>
          <div className={styles.actions}>
            <button type="button" className={styles.primary} onClick={() => finish('approve')} disabled={busy}>
              Approve payment
            </button>
            {cancel}
          </div>
        </section>
      ) : step === 'details' ? (
        <section className={styles.section} aria-labelledby="gw-card-h">
          {emi ? (
            <div className={styles.plan}>
              {/* "on your", not "with a": "a HDFC Bank", "a ICICI Bank" and "a SBI Card" all read wrongly. */}
              <h2 className={styles.h2}>EMI on your {emi.bank} credit card</h2>
              <p className={styles.text}>
                {emi.months} monthly payments of {formatINR(emi.monthly)}
                {emi.noCost ? ', no-cost' : `, with ${formatINR(emi.interest)} interest`}. Total payable {formatINR(emi.total)}.
              </p>
            </div>
          ) : null}
          <h2 id="gw-card-h" className={styles.h2}>
            {emi ? 'Credit card' : 'Card details'}
          </h2>
          <form className={styles.form} onSubmit={submitCard} noValidate>
            <div className={styles.field}>
              <label htmlFor="gw-card">Card number</label>
              <input
                id="gw-card"
                inputMode="numeric"
                autoComplete="cc-number"
                value={card}
                onChange={(e) => setCard(groupCard(e.target.value))}
                aria-invalid={errors.card ? true : undefined}
                aria-describedby={errors.card ? 'gw-card-error' : undefined}
              />
              {errors.card ? (
                <p id="gw-card-error" className={styles.fieldError}>
                  {errors.card}
                </p>
              ) : null}
            </div>
            <div className={styles.row}>
              <div className={styles.field}>
                <label htmlFor="gw-expiry">Expiry date (MM/YY)</label>
                <input
                  id="gw-expiry"
                  inputMode="numeric"
                  autoComplete="cc-exp"
                  value={expiry}
                  onChange={(e) => setExpiry(formatExpiry(e.target.value))}
                  aria-invalid={errors.expiry ? true : undefined}
                  aria-describedby={errors.expiry ? 'gw-expiry-error' : undefined}
                />
                {errors.expiry ? (
                  <p id="gw-expiry-error" className={styles.fieldError}>
                    {errors.expiry}
                  </p>
                ) : null}
              </div>
              <div className={styles.field}>
                <label htmlFor="gw-cvv">CVV</label>
                <input
                  id="gw-cvv"
                  inputMode="numeric"
                  autoComplete="cc-csc"
                  maxLength={4}
                  value={cvv}
                  onChange={(e) => setCvv(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  aria-invalid={errors.cvv ? true : undefined}
                  aria-describedby={errors.cvv ? 'gw-cvv-error' : undefined}
                />
                {errors.cvv ? (
                  <p id="gw-cvv-error" className={styles.fieldError}>
                    {errors.cvv}
                  </p>
                ) : null}
              </div>
            </div>
            {Object.values(errors).some(Boolean) ? (
              <p className="visually-hidden" role="alert">
                Please correct the card details.
              </p>
            ) : null}
            <div className={styles.actions}>
              <button type="submit" className={styles.primary} disabled={busy}>
                Pay {formatINR(amount)}
              </button>
              {cancel}
            </div>
          </form>
          <div className={styles.help}>
            <h3 className={styles.h3}>Test cards</h3>
            <ul>
              <li>
                <span className={styles.mono}>4111 1111 1111 1111</span> is approved after the one-time password
              </li>
              <li>
                <span className={styles.mono}>4000 0000 0000 0002</span> is declined
              </li>
            </ul>
            <p>Use any future expiry date and any 3-digit CVV.</p>
          </div>
        </section>
      ) : (
        <section className={styles.section} aria-labelledby="gw-otp-h">
          <h2 id="gw-otp-h" className={styles.h2}>
            Confirm with your bank
          </h2>
          <p className={styles.text}>Your bank has sent a one-time password to your registered mobile number.</p>
          <form className={styles.form} onSubmit={submitOtp} noValidate>
            <div className={styles.field}>
              <label htmlFor="gw-otp">One-time password</label>
              <input
                ref={otpRef}
                id="gw-otp"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                aria-invalid={errors.otp ? true : undefined}
                aria-describedby={errors.otp ? 'gw-otp-error gw-otp-hint' : 'gw-otp-hint'}
                className={styles.mono}
              />
              <p id="gw-otp-hint" className={styles.hint}>
                In test mode the one-time password is 123456.
              </p>
              {errors.otp ? (
                <p id="gw-otp-error" className={styles.fieldError} role="alert">
                  {errors.otp}
                </p>
              ) : null}
            </div>
            <div className={styles.actions}>
              <button type="submit" className={styles.primary} disabled={busy}>
                Submit
              </button>
              {cancel}
            </div>
          </form>
        </section>
      )}
    </div>
  )
}
