'use client'

import { useRef, useState } from 'react'
import { checkPinAction, type PinCheckResult } from '@/app/actions/checkout'
import { isPinCode, pinCodeTyped } from '@/lib/pin-code'
import { STATES } from '@/lib/states'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { oldPage } from '@/ui/old-page'
import { Select } from '@/ui/Select'
import { TextInput } from '@/ui/TextInput'
import styles from './checkout-form.module.css'

export interface AddressValue {
  fullName: string
  pin: string
  line1: string
  line2: string
  landmark: string
  city: string
  stateCode: string
}

export const EMPTY_ADDRESS: AddressValue = { fullName: '', pin: '', line1: '', line2: '', landmark: '', city: '', stateCode: '' }

export const PIN_FORMAT_ERROR = 'Enter a 6-digit PIN code, for example 400050.'

export interface PinLookup {
  /** The PIN code the lookup is about. */
  pin: string | null
  info: PinCheckResult | null
  checking: boolean
  error: string | null
}

/**
 * Looks a PIN code up with checkPinAction (city, state, delivery dates). Answers that arrive after
 * the shopper has typed another PIN code are ignored.
 */
export function usePinLookup(initial: PinCheckResult | null) {
  const [state, setState] = useState<PinLookup>({ pin: initial?.pin ?? null, info: initial, checking: false, error: null })
  const latest = useRef(0)

  async function check(pin: string): Promise<PinCheckResult | null> {
    const request = ++latest.current
    if (!isPinCode(pin)) {
      setState({ pin, info: null, checking: false, error: PIN_FORMAT_ERROR })
      return null
    }
    setState({ pin, info: null, checking: true, error: null })
    try {
      const result = await checkPinAction(pin)
      if (request !== latest.current) return null
      if (!result.ok) {
        setState({ pin, info: null, checking: false, error: result.message ?? PIN_FORMAT_ERROR })
        return null
      }
      setState({ pin, info: result, checking: false, error: null })
      return result
    } catch (error) {
      if (request === latest.current) {
        setState({ pin, info: null, checking: false, error: oldPage(error) ?? 'We could not check this PIN code. Please try again.' })
      }
      return null
    }
  }

  function clear() {
    latest.current++
    setState({ pin: null, info: null, checking: false, error: null })
  }

  /** Says the PIN code is incomplete (on leaving the field). */
  function incomplete(pin: string) {
    latest.current++
    setState({ pin, info: null, checking: false, error: PIN_FORMAT_ERROR })
  }

  return { ...state, check, clear, incomplete }
}

export interface AddressFieldsProps {
  /** Prefix for element ids ("co" for delivery, "bill" for billing). */
  idPrefix: string
  /** Prefix of the server's field error keys ("address" or "billingAddress"). */
  errorKey: 'address' | 'billingAddress'
  value: AddressValue
  onChange: (patch: Partial<AddressValue>) => void
  /** Called with the digits typed into the PIN code field. */
  onPinInput: (pin: string) => void
  onPinBlur: () => void
  lookup: PinLookup
  errors: Record<string, string>
  /**
   * Staff fill it in for a customer (New order, Edit details): the browser does not offer their own
   * address, and each control carries its field's name, so a refusal's focus finds it.
   */
  office?: boolean
}

/**
 * An Indian address as on the Checkout boards: full name, PIN code (which fills the city and
 * state), flat and building, street and area, landmark (optional), city and state.
 */
export function AddressFields({ idPrefix, errorKey, value, onChange, onPinInput, onPinBlur, lookup, errors, office = false }: AddressFieldsProps) {
  const err = (field: keyof AddressValue) => errors[`${errorKey}.${field}`]
  const found = lookup.info && lookup.pin === value.pin ? lookup.info : null
  // A billing address may be anywhere in India; a delivery address only where the store delivers.
  const notServed = errorKey === 'address' ? found?.notServed : undefined
  const pinError = err('pin') ?? notServed ?? (lookup.pin === value.pin ? (lookup.error ?? undefined) : undefined)
  const autofill = (token: string) => (office ? 'off' : `${idPrefix === 'bill' ? 'billing' : 'shipping'} ${token}`)
  const named = (field: keyof AddressValue) => (office ? { name: field } : {})

  return (
    <>
      <Field id={`${idPrefix}-name`} label="Full name" error={err('fullName')}>
        {(control) => (
          <TextInput
            {...control}
            {...named('fullName')}
            value={value.fullName}
            onChange={(event) => onChange({ fullName: event.target.value })}
            autoComplete={autofill('name')}
            maxLength={80}
          />
        )}
      </Field>

      <div className={styles.pinRow}>
        <Field id={`${idPrefix}-pin`} label="PIN code" error={pinError} className={styles.pinField}>
          {(control) => (
            <TextInput
              {...control}
              {...named('pin')}
              aria-describedby={[control['aria-describedby'], `${idPrefix}-pin-place`].filter(Boolean).join(' ')}
              value={value.pin}
              onChange={(event) => onPinInput(pinCodeTyped(event.target.value))}
              onBlur={onPinBlur}
              inputMode="numeric"
              autoComplete={autofill('postal-code')}
              className="num"
            />
          )}
        </Field>
        <p id={`${idPrefix}-pin-place`} className={styles.pinPlace} aria-live="polite">
          {found ? (
            <>
              {notServed ? null : <Icon name="check-circle" size={18} className={styles.pinIcon} />}
              <span className={notServed ? styles.muted : undefined}>
                {found.city}, {found.stateName}
              </span>
            </>
          ) : lookup.checking && lookup.pin === value.pin ? (
            <span className={styles.muted}>Checking the PIN code</span>
          ) : null}
        </p>
      </div>

      <Field id={`${idPrefix}-line1`} label="Flat, house no., building" error={err('line1')}>
        {(control) => (
          <TextInput
            {...control}
            {...named('line1')}
            value={value.line1}
            onChange={(event) => onChange({ line1: event.target.value })}
            autoComplete={autofill('address-line1')}
            maxLength={120}
          />
        )}
      </Field>

      <Field id={`${idPrefix}-line2`} label="Street, area, locality" error={err('line2')}>
        {(control) => (
          <TextInput
            {...control}
            {...named('line2')}
            value={value.line2}
            onChange={(event) => onChange({ line2: event.target.value })}
            autoComplete={autofill('address-line2')}
            maxLength={120}
          />
        )}
      </Field>

      <Field id={`${idPrefix}-landmark`} label="Landmark" optional error={err('landmark')}>
        {(control) => (
          <TextInput
            {...control}
            {...named('landmark')}
            value={value.landmark}
            onChange={(event) => onChange({ landmark: event.target.value })}
            autoComplete="off"
            maxLength={120}
          />
        )}
      </Field>

      <div className={styles.pair}>
        <Field id={`${idPrefix}-city`} label="City" error={err('city')}>
          {(control) => (
            <TextInput
              {...control}
              {...named('city')}
              value={value.city}
              onChange={(event) => onChange({ city: event.target.value })}
              autoComplete={autofill('address-level2')}
              maxLength={60}
            />
          )}
        </Field>
        <Field id={`${idPrefix}-state`} label="State" error={err('stateCode')}>
          {(control) => (
            <Select
              {...control}
              {...named('stateCode')}
              value={value.stateCode}
              onChange={(event) => onChange({ stateCode: event.target.value })}
              autoComplete={autofill('address-level1')}
            >
              <option value="" disabled hidden />
              {STATES.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
    </>
  )
}
