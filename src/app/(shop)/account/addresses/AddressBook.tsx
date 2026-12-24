'use client'

import { useId, useRef, useState, type FormEvent } from 'react'
import { deleteAddressAction, saveAddressAction, setDefaultAddressAction } from '@/app/actions/account'
import { checkPinAction } from '@/app/actions/checkout'
import { isPinCode, pinCodeTyped } from '@/lib/pin-code'
import { STATES } from '@/lib/states'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { oldPage } from '@/ui/old-page'
import { Select } from '@/ui/Select'
import { ShopForm } from '@/ui/ShopForm'
import { sentFrom, stillIn } from '@/ui/still-there'
import { TextInput } from '@/ui/TextInput'
import { useFocusOnceDrawn } from '@/ui/useFocusOnceDrawn'
import { useWhenHidden } from '@/ui/useWhenHidden'
import styles from '../forms.module.css'

export interface SavedAddressView {
  id: string
  fullName: string
  mobile: string
  pin: string
  line1: string
  line2: string
  landmark: string | null
  city: string
  stateCode: string
  stateName: string
  isDefault: boolean
}

interface FormValue {
  fullName: string
  mobile: string
  pin: string
  line1: string
  line2: string
  landmark: string
  city: string
  stateCode: string
  makeDefault: boolean
}

/** "+919820041873" → "98200 41873", as it is typed after the +91. */
function typed(e164: string): string {
  const d = e164.replace(/^\+91/, '')
  return /^\d{10}$/.test(d) ? `${d.slice(0, 5)} ${d.slice(5)}` : d
}

/** What the ids of a form's fields begin with; null for a new address. */
const fieldsOf = (id: string | null) => (id ? `addr-${id.slice(0, 8)}` : 'addr-new')

const FIELD_ORDER: (keyof FormValue)[] = ['fullName', 'mobile', 'pin', 'line1', 'line2', 'landmark', 'city', 'stateCode']

/**
 * Saved addresses: each with Edit, Delete (asked once more in place) and Set as default; "Add an
 * address" opens the form under the list. The PIN code fills in the city and state.
 */
export function AddressBook({
  initial,
  defaults,
  max,
  mobileHint,
  collected,
}: {
  initial: SavedAddressView[]
  defaults: { fullName: string; mobile: string }
  max: number
  /** What the mobile number is for (src/server/senders/updates.ts). */
  mobileHint: string
  /** The courier collects returns (Settings, Policies); otherwise the customer sends them. */
  collected: boolean
}) {
  const [addresses, setAddresses] = useState(initial)
  /** "new", an address id being edited, or null. */
  const [editing, setEditing] = useState<string | null>(initial.length === 0 ? 'new' : null)
  const [confirming, setConfirming] = useState<string | null>(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const addRef = useRef<HTMLButtonElement>(null)
  const focus = useFocusOnceDrawn()

  // The page is kept between visits: it takes up addresses saved elsewhere since (at checkout, say).
  const [fromServer, setFromServer] = useState(initial)
  if (initial !== fromServer) {
    setFromServer(initial)
    setAddresses(initial)
    if (fromServer.length === 0 && initial.length > 0 && editing === 'new') setEditing(null)
  }
  useWhenHidden(() => {
    setStatus('')
    setError(null)
    setConfirming(null)
  })

  /** `there`: for the answer to something sent, whether the customer is still where they sent it from (src/ui/still-there.ts). */
  function focusLater(selector: string, there: () => boolean = () => true) {
    focus(() => (there() ? document.querySelector<HTMLElement>(selector) : null))
  }

  async function run(id: string, kind: 'delete' | 'default') {
    if (busy) return
    const there = sentFrom()
    setBusy(id)
    setError(null)
    try {
      const result = kind === 'delete' ? await deleteAddressAction(id) : await setDefaultAddressAction(id)
      if (result.ok) {
        setAddresses(result.addresses)
        setConfirming(null)
        setStatus(kind === 'delete' ? 'The address has been deleted.' : 'Your default address has been updated.')
        if (kind === 'delete') focusLater('[data-address-heading]', there)
        else focusLater(`[data-address="${id}"] [data-address-name]`, there)
      } else {
        setError(result.message)
      }
    } catch (error) {
      setError(oldPage(error) ?? 'We could not update your addresses. Please try again.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className={styles.stack}>
      <section aria-labelledby="h-addresses" className={styles.section}>
        <h2 id="h-addresses" className={styles.h2} tabIndex={-1} data-address-heading>
          Saved addresses
        </h2>
        <p className={styles.intro}>
          Your default address is filled in automatically at checkout.{collected ? ' Returns are collected from the address your order was delivered to.' : ''}
        </p>

        {addresses.length ? (
          <ul className={styles.addressList}>
            {addresses.map((a) =>
              editing === a.id ? (
                <li key={a.id} className={styles.addressItem}>
                  <AddressForm
                    mobileHint={mobileHint}
                    heading={`Edit the address for ${a.fullName}`}
                    initial={{
                      fullName: a.fullName,
                      mobile: typed(a.mobile),
                      pin: a.pin,
                      line1: a.line1,
                      line2: a.line2,
                      landmark: a.landmark ?? '',
                      city: a.city,
                      stateCode: a.stateCode,
                      makeDefault: a.isDefault,
                    }}
                    id={a.id}
                    canChooseDefault={!a.isDefault && addresses.length > 1}
                    onCancel={() => {
                      setEditing(null)
                      focusLater(`[data-address="${a.id}"] [data-edit]`)
                    }}
                    onSaved={(list) => {
                      setAddresses(list)
                      setEditing(null)
                      setStatus('The address has been saved.')
                      focusLater(`[data-address="${a.id}"] [data-address-name]`, stillIn)
                    }}
                  />
                </li>
              ) : (
                <li key={a.id} className={styles.addressItem} data-address={a.id}>
                  <div className={styles.addressText}>
                    <p className={styles.addressName} tabIndex={-1} data-address-name>
                      {a.fullName}
                      {a.isDefault ? (
                        <span className={styles.defaultMark}>
                          <Icon name="check" size={16} />
                          Default address
                        </span>
                      ) : null}
                    </p>
                    <p>
                      {a.line1}
                      <br />
                      {a.line2}
                      <br />
                      {a.city}, {a.stateName} <span className="num">{a.pin}</span>
                    </p>
                    <p className={styles.muted}>
                      {a.landmark ? `Landmark: ${a.landmark}. ` : ''}Mobile <span className={`num ${styles.phone}`}>+91 {typed(a.mobile)}</span>
                    </p>
                  </div>
                  {confirming === a.id ? (
                    <div className={styles.confirm} role="group" aria-labelledby={`del-${a.id}`}>
                      <p id={`del-${a.id}`} className={styles.confirmText}>
                        Delete this address?
                      </p>
                      <div className={styles.addressActions}>
                        <Button
                          variant="secondary"
                          onClick={() => run(a.id, 'delete')}
                          loading={busy === a.id}
                          loadingLabel="Deleting"
                          data-confirm-delete
                        >
                          Delete
                        </Button>
                        <button
                          type="button"
                          className={styles.textButton}
                          onClick={() => {
                            setConfirming(null)
                            focusLater(`[data-address="${a.id}"] [data-delete]`)
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className={styles.addressActions}>
                      <button
                        type="button"
                        className={styles.textButton}
                        data-edit
                        onClick={() => {
                          setEditing(a.id)
                          setStatus('')
                          focusLater(`#${fieldsOf(a.id)}-name`)
                        }}
                        aria-label={`Edit the address for ${a.fullName}, ${a.line1}`}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className={styles.textButton}
                        data-delete
                        onClick={() => {
                          setConfirming(a.id)
                          setStatus('')
                          focusLater(`[data-address="${a.id}"] [data-confirm-delete]`)
                        }}
                        aria-label={`Delete the address for ${a.fullName}, ${a.line1}`}
                      >
                        Delete
                      </button>
                      {a.isDefault ? null : (
                        <button
                          type="button"
                          className={styles.textButton}
                          onClick={() => run(a.id, 'default')}
                          aria-disabled={busy === a.id || undefined}
                          aria-label={`Set as default: the address for ${a.fullName}, ${a.line1}`}
                        >
                          Set as default
                        </button>
                      )}
                    </div>
                  )}
                </li>
              ),
            )}
          </ul>
        ) : editing !== 'new' ? (
          <p className={styles.empty}>You have no saved addresses. Add an address for faster checkout.</p>
        ) : null}

        <p className="visually-hidden" role="status">
          {status}
        </p>
        {error ? (
          <p role="alert" className={styles.error}>
            <Icon name="alert" size={16} />
            {error}
          </p>
        ) : null}

        {editing === 'new' ? (
          <div className={styles.newAddress}>
            <AddressForm
              mobileHint={mobileHint}
              heading="Add an address"
              initial={{ ...defaults, pin: '', line1: '', line2: '', landmark: '', city: '', stateCode: '', makeDefault: false }}
              id={null}
              canChooseDefault={addresses.length > 0}
              onCancel={
                addresses.length
                  ? () => {
                      setEditing(null)
                      focusLater('[data-add-address]')
                    }
                  : null
              }
              onSaved={(list, savedId) => {
                setAddresses(list)
                setEditing(null)
                setStatus('The address has been saved.')
                focusLater(`[data-address="${savedId}"] [data-address-name]`, stillIn)
              }}
            />
          </div>
        ) : addresses.length < max ? (
          <Button
            ref={addRef}
            variant="secondary"
            icon={<Icon name="plus" size={16} />}
            onClick={() => {
              setEditing('new')
              setStatus('')
              focusLater(`#${fieldsOf(null)}-name`)
            }}
            data-add-address
            className={styles.addButton}
          >
            Add an address
          </Button>
        ) : (
          <p className={styles.muted}>You can save up to {max} addresses. To add another, please delete one you no longer use.</p>
        )}
      </section>
    </div>
  )
}

function AddressForm({
  mobileHint,
  heading,
  initial,
  id,
  canChooseDefault,
  onCancel,
  onSaved,
}: {
  mobileHint: string
  heading: string
  initial: FormValue
  id: string | null
  canChooseDefault: boolean
  onCancel: (() => void) | null
  onSaved: (addresses: SavedAddressView[], savedId: string) => void
}) {
  const uid = useId()
  const prefix = fieldsOf(id)
  const [value, setValue] = useState(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [place, setPlace] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const latest = useRef(0)
  const focus = useFocusOnceDrawn()

  function patch(change: Partial<FormValue>) {
    setValue((v) => ({ ...v, ...change }))
    setErrors((e) => {
      const copy = { ...e }
      for (const key of Object.keys(change)) delete copy[key]
      return copy
    })
  }

  async function lookUp(pin: string) {
    const request = ++latest.current
    if (!isPinCode(pin)) {
      setPlace(null)
      return
    }
    setChecking(true)
    try {
      const result = await checkPinAction(pin)
      if (request !== latest.current) return
      if (result.ok) {
        setPlace(result.notServed ? null : `${result.city}, ${result.stateName}`)
        setValue((v) => ({ ...v, city: result.city ?? v.city, stateCode: result.stateCode ?? v.stateCode }))
        setErrors((e) => {
          const copy = { ...e }
          delete copy.pin
          if (result.notServed) copy.pin = result.notServed
          delete copy.city
          delete copy.stateCode
          return copy
        })
      } else {
        setPlace(null)
        setErrors((e) => ({ ...e, pin: result.message ?? 'We could not find this PIN code. Please check it and try again.' }))
      }
    } catch {
      if (request === latest.current) setPlace(null)
    } finally {
      if (request === latest.current) setChecking(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const there = sentFrom(event.currentTarget)
    setFormError(null)
    setPending(true)
    try {
      const result = await saveAddressAction({ ...value, id })
      if (result.ok) {
        onSaved(result.addresses, result.savedId ?? id ?? '')
        return
      }
      const fieldErrors = result.fieldErrors ?? {}
      setErrors(fieldErrors)
      const first = FIELD_ORDER.find((k) => fieldErrors[k])
      if (first) focus(() => (there() ? document.getElementById(`${prefix}-${first === 'fullName' ? 'name' : first === 'stateCode' ? 'state' : first}`) : null))
      else setFormError(result.message)
    } catch (error) {
      setFormError(oldPage(error) ?? 'We could not save your address. Please try again.')
    } finally {
      setPending(false)
    }
  }

  return (
    <ShopForm className={styles.addressForm} onSubmit={submit} noValidate aria-labelledby={`${uid}-h`}>
      <h3 id={`${uid}-h`} className={styles.h3}>
        {heading}
      </h3>
      <Field id={`${prefix}-name`} label="Full name" error={errors.fullName}>
        {(p) => <TextInput {...p} value={value.fullName} onChange={(e) => patch({ fullName: e.currentTarget.value })} autoComplete="shipping name" maxLength={80} />}
      </Field>
      <Field id={`${prefix}-mobile`} label="Mobile number" error={errors.mobile} hint={mobileHint}>
        {(p) => (
          <TextInput
            {...p}
            prefix="+91"
            type="tel"
            inputMode="numeric"
            autoComplete="shipping tel-national"
            value={value.mobile}
            onChange={(e) => patch({ mobile: e.currentTarget.value })}
            className="num"
          />
        )}
      </Field>
      <div className={styles.pinRow}>
        <Field id={`${prefix}-pin`} label="PIN code" error={errors.pin}>
          {(p) => (
            <TextInput
              {...p}
              aria-describedby={[p['aria-describedby'], `${prefix}-place`].filter(Boolean).join(' ')}
              value={value.pin}
              onChange={(e) => {
                const pin = pinCodeTyped(e.currentTarget.value)
                patch({ pin })
                if (pin.length === 6) void lookUp(pin)
                else setPlace(null)
              }}
              onBlur={() => {
                if (value.pin && value.pin.length !== 6) setErrors((er) => ({ ...er, pin: 'Enter a 6-digit PIN code, for example 400050.' }))
              }}
              inputMode="numeric"
              autoComplete="shipping postal-code"
              className="num"
            />
          )}
        </Field>
        <p id={`${prefix}-place`} className={styles.place} aria-live="polite">
          {place ? (
            <>
              <Icon name="check-circle" size={18} />
              {place}
            </>
          ) : checking ? (
            <span className={styles.muted}>Checking the PIN code</span>
          ) : null}
        </p>
      </div>
      <Field id={`${prefix}-line1`} label="Flat, house no., building" error={errors.line1}>
        {(p) => <TextInput {...p} value={value.line1} onChange={(e) => patch({ line1: e.currentTarget.value })} autoComplete="shipping address-line1" maxLength={120} />}
      </Field>
      <Field id={`${prefix}-line2`} label="Street, area, locality" error={errors.line2}>
        {(p) => <TextInput {...p} value={value.line2} onChange={(e) => patch({ line2: e.currentTarget.value })} autoComplete="shipping address-line2" maxLength={120} />}
      </Field>
      <Field id={`${prefix}-landmark`} label="Landmark" optional error={errors.landmark}>
        {(p) => <TextInput {...p} value={value.landmark} onChange={(e) => patch({ landmark: e.currentTarget.value })} autoComplete="off" maxLength={120} />}
      </Field>
      <div className={styles.pair}>
        <Field id={`${prefix}-city`} label="City" error={errors.city}>
          {(p) => <TextInput {...p} value={value.city} onChange={(e) => patch({ city: e.currentTarget.value })} autoComplete="shipping address-level2" maxLength={60} />}
        </Field>
        <Field id={`${prefix}-state`} label="State" error={errors.stateCode}>
          {(p) => (
            <Select {...p} value={value.stateCode} onChange={(e) => patch({ stateCode: e.currentTarget.value })} autoComplete="shipping address-level1">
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
      {canChooseDefault ? (
        <Checkbox
          id={`${prefix}-default`}
          label="Use as my default address"
          checked={value.makeDefault}
          onChange={(e) => patch({ makeDefault: e.currentTarget.checked })}
        />
      ) : null}
      {formError ? (
        <p role="alert" className={styles.error}>
          <Icon name="alert" size={16} />
          {formError}
        </p>
      ) : null}
      <div className={styles.formActions}>
        <Button type="submit" loading={pending} loadingLabel="Saving">
          Save address
        </Button>
        {onCancel ? (
          <button type="button" className={styles.textButton} onClick={onCancel}>
            Cancel
          </button>
        ) : null}
      </div>
    </ShopForm>
  )
}
