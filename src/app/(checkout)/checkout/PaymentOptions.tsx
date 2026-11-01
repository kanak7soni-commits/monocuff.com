'use client'

import { type ReactNode } from 'react'
import { emiPlans } from '@/lib/emi'
import { formatINR, type Paise } from '@/lib/money'
import type { ShopRules } from '@/lib/shop-rules'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Price } from '@/ui/Price'
import { RadioCard, RadioCardGroup } from '@/ui/RadioCard'
import { Select } from '@/ui/Select'
import { TextInput } from '@/ui/TextInput'
import { WovenLabel } from '@/ui/WovenLabel'
import styles from './payment-options.module.css'

export type PaymentMethodKey = 'upi' | 'card' | 'netbanking' | 'emi' | 'cod'

/** Everything the shopper has chosen about paying, kept together so switching methods loses nothing. */
export interface PaymentState {
  method: PaymentMethodKey
  upiFlow: 'collect' | 'qr'
  upiId: string
  bank: string
  emiBank: string
  emiMonths: number
}

/** The store's payment limits and EMI terms (Settings, Policies), as the server gives them (`shopRules`). */
export type PaymentRules = Pick<ShopRules, 'upiMaxPerTransaction' | 'codMaxOrder' | 'emiMinOrder' | 'emiNoCostMonths' | 'emiInterestMonths' | 'emiAnnualInterestRate'>

/**
 * Which methods this amount allows under the store's limits (to start with: UPI up to ₹1,00,000, EMI
 * from ₹15,000, cash on delivery up to ₹50,000). Order placement checks the same limits.
 */
export function methodAvailability(total: Paise, allowCod: boolean, rules: Pick<PaymentRules, 'upiMaxPerTransaction' | 'codMaxOrder' | 'emiMinOrder'>): Record<PaymentMethodKey, boolean> {
  return {
    upi: total <= rules.upiMaxPerTransaction,
    card: true,
    netbanking: true,
    emi: total >= rules.emiMinOrder,
    cod: allowCod && total <= rules.codMaxOrder,
  }
}

/** The chosen method, or the first one this amount allows when it no longer allows the chosen one. */
export function effectiveMethod(state: PaymentState, available: Record<PaymentMethodKey, boolean>): PaymentMethodKey {
  if (available[state.method]) return state.method
  return (['upi', 'card'] as const).find((m) => available[m]) ?? 'card'
}

/** A UPI ID such as name@okicici (mirrors the server's own check, so the field can say so at once). */
export function looksLikeUpiId(value: string): boolean {
  return /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,64}$/.test(value.trim())
}

export const UPI_ID_ERROR = 'Enter a UPI ID, for example name@okicici.'

/** The `payment` object placeOrderAction and retryPaymentAction expect. */
export function paymentInput(state: PaymentState, method: PaymentMethodKey) {
  switch (method) {
    case 'upi':
      return state.upiFlow === 'qr' ? { method, flow: 'qr' as const } : { method, flow: 'collect' as const, upiId: state.upiId.trim() }
    case 'netbanking':
      return { method, bank: state.bank }
    case 'emi':
      return { method, bank: state.emiBank, months: state.emiMonths }
    default:
      return { method }
  }
}

export interface PaymentOptionsProps {
  value: PaymentState
  onChange: (next: PaymentState) => void
  /** The amount to pay, which decides what is offered. */
  total: Paise
  /** Cash on delivery is offered at checkout, not once an order has been placed. */
  allowCod: boolean
  netbankingBanks: readonly string[]
  emiBanks: readonly string[]
  errors?: Record<string, string>
  /** Distinguishes ids when a page has two sets of options. */
  idPrefix: string
  /** Names the group for assistive technology; the page heading says "Payment". */
  legend: ReactNode
  /** The store's payment limits and EMI terms now, from the server parent. */
  rules: PaymentRules
}

/**
 * The payment choices from the Checkout boards: UPI (a UPI ID, or a QR code to scan from 768 px),
 * credit or debit card, net banking, EMI with the bank and plan, and cash on delivery. Methods the
 * amount does not allow stay in the list, shown unavailable with the reason. Card, EMI and net
 * banking details are entered on the payment partner's secure page, never here.
 */
export function PaymentOptions({
  value,
  onChange,
  total,
  allowCod,
  netbankingBanks,
  emiBanks,
  errors = {},
  idPrefix,
  legend,
  rules,
}: PaymentOptionsProps) {
  const available = methodAvailability(total, allowCod, rules)
  const method = effectiveMethod(value, available)
  const set = (patch: Partial<PaymentState>) => onChange({ ...value, ...patch })
  const radio = (key: PaymentMethodKey) => ({
    id: `${idPrefix}-pm-${key}`,
    name: `${idPrefix}-payment`,
    value: key,
    checked: method === key,
    disabled: !available[key],
    onChange: () => set({ method: key }),
  })
  const plans = emiPlans(total, rules)
  const noCostFrom = plans.filter((p) => p.noCost).reduce<Paise | null>((low, p) => (low === null || p.monthly < low ? p.monthly : low), null)

  return (
    <RadioCardGroup legend={legend} error={errors.payment} className={styles.group}>
      <RadioCard
        {...radio('upi')}
        title={<span className={styles.method}>UPI</span>}
        description="Pay with any UPI app, such as Google Pay, PhonePe or Paytm"
        disabledReason={`Not available on orders above ${formatINR(rules.upiMaxPerTransaction)}`}
      >
        <div className={styles.panel}>
          {value.upiFlow === 'collect' ? (
            <Field
              id={`${idPrefix}-upi`}
              label="UPI ID"
              error={errors['payment.upiId']}
              hint={
                <>
                  You will approve the payment in your UPI app. UPI is available on orders up to{' '}
                  <span className="price">{formatINR(rules.upiMaxPerTransaction)}</span>.
                </>
              }
            >
              {(control) => (
                <TextInput
                  {...control}
                  value={value.upiId}
                  onChange={(event) => set({ upiId: event.target.value })}
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  inputMode="email"
                  maxLength={100}
                />
              )}
            </Field>
          ) : (
            <p className={styles.note}>
              Once you place your order, we will show a QR code for <Price amount={total} size="sm" className={styles.inlinePrice} /> to
              scan with any UPI app.
            </p>
          )}
          <div className={styles.qrSwitch}>
            <div className={styles.or} aria-hidden="true">
              or
            </div>
            <Button
              variant="secondary"
              fullWidth
              icon={<Icon name={value.upiFlow === 'collect' ? 'qr' : 'upi'} size={18} />}
              onClick={() => set({ upiFlow: value.upiFlow === 'collect' ? 'qr' : 'collect' })}
            >
              {value.upiFlow === 'collect' ? 'Scan a QR code instead' : 'Use a UPI ID instead'}
            </Button>
          </div>
        </div>
      </RadioCard>

      <RadioCard
        {...radio('card')}
        title={<span className={styles.method}>Credit or debit card</span>}
        description="RuPay, Visa, Mastercard and American Express"
      >
        <p className={styles.secure}>
          <Icon name="lock" size={16} className={styles.lock} />
          <span>
            You will enter your card details on our payment partner’s secure page next. Your bank confirms each payment with a
            one-time password.
          </span>
        </p>
      </RadioCard>

      <RadioCard
        {...radio('netbanking')}
        title={<span className={styles.method}>Net banking</span>}
        description="All major Indian banks"
      >
        <div className={styles.panel}>
          <Field
            id={`${idPrefix}-bank`}
            label="Bank"
            error={errors['payment.bank']}
            hint="You will sign in to your bank on our payment partner’s secure page next to approve the payment."
            className={styles.bankField}
          >
            {(control) => (
              <Select {...control} value={value.bank} onChange={(event) => set({ bank: event.target.value })}>
                {netbankingBanks.map((bank) => (
                  <option key={bank} value={bank}>
                    {bank}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
      </RadioCard>

      <RadioCard
        {...radio('emi')}
        title={<span className={styles.method}>EMI</span>}
        description={
          noCostFrom !== null ? (
            <>
              No-cost EMI from <span className="price">{formatINR(noCostFrom)}</span> a month on select credit cards
            </>
          ) : undefined
        }
        disabledReason={`Available on orders from ${formatINR(rules.emiMinOrder)}`}
      >
        {available.emi ? (
          <EmiChooser value={value} onChange={set} total={total} banks={emiBanks} idPrefix={idPrefix} error={errors['payment.months']} rules={rules} />
        ) : null}
      </RadioCard>

      {allowCod ? (
        <RadioCard
          {...radio('cod')}
          title={<span className={styles.method}>Cash on delivery</span>}
          description="Pay in cash when your order arrives"
          disabledReason={`Not available on orders above ${formatINR(rules.codMaxOrder)}`}
        >
          <p className={styles.note}>
            Please keep <Price amount={total} size="sm" className={styles.inlinePrice} /> ready for the courier. We confirm your
            order at once.
          </p>
        </RadioCard>
      ) : null}
    </RadioCardGroup>
  )
}

/** The bank and plan for EMI (PaymentStates board, "Choose an EMI plan"), inside the EMI option. */
function EmiChooser({
  value,
  onChange,
  total,
  banks,
  idPrefix,
  error,
  rules,
}: {
  value: PaymentState
  onChange: (patch: Partial<PaymentState>) => void
  total: Paise
  banks: readonly string[]
  idPrefix: string
  error?: string
  rules: PaymentRules
}) {
  const plans = emiPlans(total, rules)
  const chosen = plans.find((p) => p.months === value.emiMonths) ?? plans.find((p) => p.noCost) ?? plans[0]!
  const rate = `${Math.round(rules.emiAnnualInterestRate * 1000) / 10}% interest a year`

  return (
    <div className={`${styles.panel} ${styles.emi}`}>
      <Field id={`${idPrefix}-emi-bank`} label="Credit card issued by" className={styles.bankField}>
        {(control) => (
          <Select {...control} value={value.emiBank} onChange={(event) => onChange({ emiBank: event.target.value })}>
            {banks.map((bank) => (
              <option key={bank} value={bank}>
                {bank}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <fieldset className={styles.plans}>
        <legend className={styles.plansLegend}>Plan</legend>
        {error ? (
          <p className={styles.error} role="alert">
            <Icon name="alert" size={16} />
            {error}
          </p>
        ) : null}
        <div className={styles.planHead} aria-hidden="true">
          <span>Duration</span>
          <span>Per month</span>
          <span>Interest</span>
        </div>
        {plans.map((plan) => (
          <label key={plan.months} className={styles.plan} data-chosen={plan.months === chosen.months || undefined}>
            <span className={styles.ring}>
              <input
                type="radio"
                name={`${idPrefix}-emi-months`}
                value={plan.months}
                checked={plan.months === chosen.months}
                onChange={() => onChange({ emiMonths: plan.months })}
                aria-label={`${plan.months} months, ${formatINR(plan.monthly)} a month, ${plan.noCost ? 'no-cost' : `${formatINR(plan.interest)} interest`}`}
                className={styles.radio}
              />
              <span className={styles.dot} aria-hidden="true" />
            </span>
            <span className={styles.months}>
              <span>
                <span className="num">{plan.months}</span> months
              </span>
              {plan.noCost ? <WovenLabel size="sm">No-cost</WovenLabel> : null}
            </span>
            <span className={`price ${styles.amount} ${styles.monthly}`}>{formatINR(plan.monthly)}</span>
            <span className={`price ${styles.amount} ${styles.interest}`}>{formatINR(plan.interest)}</span>
            {/* Under the duration; on phones it runs on under the amounts rather than wrapping in a narrow column. */}
            {plan.noCost ? null : <span className={styles.rate}>{rate}</span>}
          </label>
        ))}
      </fieldset>

      <div className={styles.planSummary}>
        {/* "No-cost EMI for 6 months" over "Credit card issued by HDFC Bank" (PaymentStates board). */}
        <p className={styles.planHeading}>
          <span className={styles.planTitle}>
            {chosen.noCost ? 'No-cost EMI' : 'EMI'} for <span className="num">{chosen.months}</span> months
          </span>
          <span className={styles.planBank}>Credit card issued by {value.emiBank}</span>
        </p>
        <dl className={styles.kv}>
          <div>
            <dt>Per month</dt>
            <dd className="price">{formatINR(chosen.monthly)}</dd>
          </div>
          <div>
            <dt>Interest</dt>
            <dd className="price">{formatINR(chosen.interest)}</dd>
          </div>
          <div>
            <dt>Total payable</dt>
            <dd className="price">{formatINR(chosen.total)}</dd>
          </div>
        </dl>
        <p className={styles.small}>
          {chosen.noCost
            ? 'The interest is taken off the price as an upfront discount. Your bank may charge GST on the interest and a processing fee.'
            : `Interest at ${rate}. Your bank may charge GST on the interest and a processing fee.`}
        </p>
        <p className={styles.secure}>
          <Icon name="lock" size={16} className={styles.lock} />
          <span>You will enter your card details on our payment partner’s secure page next.</span>
        </p>
      </div>
    </div>
  )
}
