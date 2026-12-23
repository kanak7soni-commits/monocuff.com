'use client'

import { Fragment, type ReactNode } from 'react'
import { formatINR } from '@/lib/money'
import { COD_CHECK_NOTE, type PayMethod } from '@/lib/pay-methods'
import type { Totals } from '@/lib/pricing'
import type { ShopRules } from '@/lib/shop-rules'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Price } from '@/ui/Price'
import { RadioCard, RadioCardGroup } from '@/ui/RadioCard'
import { Select } from '@/ui/Select'
import { TextInput } from '@/ui/TextInput'
import { Typeset } from '@/ui/Typeset'
import styles from './payment-options.module.css'

/** The payment methods the shop can accept; the owner chooses which it does (Settings, Policies). EMI is not one of them (STITCHFORD.md §5). */
export type PaymentMethodKey = PayMethod

/** Everything the shopper has chosen about paying, kept together so switching methods loses nothing. */
export interface PaymentState {
  method: PaymentMethodKey
  upiFlow: 'collect' | 'qr'
  upiId: string
  bank: string
}

/** The ways to pay, their limits and the cash on delivery fee (Settings, Policies), as the server gives them (`shopRules`). */
export type PaymentRules = Pick<ShopRules, 'payMethods' | 'upiMaxPerTransaction' | 'codMaxOrder' | 'codMinOrder' | 'codFee' | 'codCheck'>

/**
 * The methods this order can use, in the owner's order: those offered, UPI and cash on delivery within
 * their limits (`totals()`: UPI up to ₹1,00,000 a payment, cash on delivery up to ₹3,000, to start
 * with), and cash on delivery at the PIN codes that have it. Order placement checks the same.
 */
export function usableMethods(rules: PaymentRules, totals: Pick<Totals, 'upiAvailable' | 'codAvailable'>, codAtPin: boolean): PaymentMethodKey[] {
  return rules.payMethods.filter((m) => (m === 'upi' ? totals.upiAvailable : m === 'cod' ? codAtPin && totals.codAvailable : true))
}

/** The chosen method, or the first the order can use when it cannot use that one; null when it can use none. */
export function effectiveMethod(state: Pick<PaymentState, 'method'>, usable: readonly PaymentMethodKey[]): PaymentMethodKey | null {
  return usable.includes(state.method) ? state.method : (usable[0] ?? null)
}

/** Said in place of the button when the order can use none of the methods offered. */
export const NO_METHOD = 'None of our payment methods is available for this order. Please change the items in your bag or contact customer care.'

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
    default:
      return { method }
  }
}

export interface PaymentOptionsProps {
  value: PaymentState
  onChange: (next: PaymentState) => void
  /** The order paid online (UPI, card or net banking): what it allows, and the amount a QR code asks for. */
  totals: Totals
  /** The order paid in cash on delivery, with its fee and without a discount for paying online: the amount to keep ready. */
  codTotals: Totals
  /** Said once cash on delivery is chosen: the discount that is only for paying online leaves the order; null when none does. */
  codLeavesOut: string | null
  /** Whether cash on delivery is available at the order's PIN code (`codAtPin`). */
  codAtPin: boolean
  /** The cards accepted, as the owner lists them ("RuPay, Visa and Mastercard"); null when the list names none. */
  cardNames: string | null
  netbankingBanks: readonly string[]
  errors?: Record<string, string>
  /** Distinguishes ids when a page has two sets of options. */
  idPrefix: string
  /** Names the group for assistive technology; the page heading says "Payment". */
  legend: ReactNode
  /** The store's payment limits and cash on delivery fee now, from the server parent. */
  rules: PaymentRules
}

/**
 * The payment choices from the Checkout boards: UPI (a UPI ID, or a QR code to scan from 768 px),
 * credit or debit card, net banking and cash on delivery, those the owner offers in the owner's order.
 * Methods the amount or the PIN code does not allow stay in the list, shown unavailable with the reason. Card and net banking details are entered on the
 * payment partner's secure page, never here.
 */
export function PaymentOptions({
  value,
  onChange,
  totals,
  codTotals,
  codLeavesOut,
  codAtPin,
  cardNames,
  netbankingBanks,
  errors = {},
  idPrefix,
  legend,
  rules,
}: PaymentOptionsProps) {
  const usable = usableMethods(rules, { upiAvailable: totals.upiAvailable, codAvailable: codTotals.codAvailable }, codAtPin)
  const method = effectiveMethod(value, usable)
  const set = (patch: Partial<PaymentState>) => onChange({ ...value, ...patch })
  const radio = (key: PaymentMethodKey) => ({
    id: `${idPrefix}-pm-${key}`,
    name: `${idPrefix}-payment`,
    value: key,
    checked: method === key,
    disabled: !usable.includes(key),
    onChange: () => set({ method: key }),
  })

  const cards: Record<PaymentMethodKey, ReactNode> = {
    upi: (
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
              Once you place your order, scan the QR code with any UPI app to pay{' '}
              <Price amount={totals.total} size="sm" className={styles.inlinePrice} />.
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
    ),
    card: (
      <RadioCard
        {...radio('card')}
        title={<span className={styles.method}>Credit or debit card</span>}
        description={cardNames}
      >
        <p className={styles.secure}>
          <Icon name="lock" size={16} className={styles.lock} />
          <span>
            You will be taken to our payment partner’s secure page to enter your card details. Your bank will confirm the payment
            with a one-time password.
          </span>
        </p>
      </RadioCard>
    ),
    netbanking: (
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
            hint="You will be taken to our payment partner’s secure page to sign in to your bank and approve the payment."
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
    ),
    cod: (
      <RadioCard
        {...radio('cod')}
        title={<span className={styles.method}>Cash on delivery</span>}
        description={
          rules.codFee > 0 ? (
            <>
              Pay in cash when your order arrives. A fee of <span className="price">{formatINR(rules.codFee)}</span> applies.
            </>
          ) : (
            'Pay in cash when your order arrives'
          )
        }
        disabledReason={
          !codAtPin
            ? 'Not available for this PIN code'
            : codTotals.total - codTotals.codFee < rules.codMinOrder
              ? `Available on orders of ${formatINR(rules.codMinOrder)} or more`
              : `Not available on orders above ${formatINR(rules.codMaxOrder)}`
        }
      >
        <p className={styles.note}>
          Please keep <Price amount={codTotals.total} size="sm" className={styles.inlinePrice} /> ready for the courier.{' '}
          {rules.codCheck === 'none' ? 'Your order will be confirmed as soon as you place it.' : COD_CHECK_NOTE}
        </p>
      </RadioCard>
    ),
  }

  return (
    <>
      <RadioCardGroup legend={legend} error={errors.payment} className={styles.group}>
        {rules.payMethods.map((key) => (
          <Fragment key={key}>{cards[key]}</Fragment>
        ))}
      </RadioCardGroup>
      {/* Always in the page, so that it is read out when cash on delivery is chosen. */}
      <p className={styles.leftOut} aria-live="polite">
        {method === 'cod' && codLeavesOut ? <Typeset text={codLeavesOut} /> : null}
      </p>
    </>
  )
}
