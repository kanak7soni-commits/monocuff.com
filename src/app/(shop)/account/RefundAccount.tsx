'use client'

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { giveRefundAccountAction } from '@/app/actions/returns'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { oldPage } from '@/ui/old-page'
import { RadioCard, RadioCardGroup } from '@/ui/RadioCard'
import { sentFrom, stillIn } from '@/ui/still-there'
import { TextInput } from '@/ui/TextInput'
import { useFocusOnceDrawn } from '@/ui/useFocusOnceDrawn'
import forms from './forms.module.css'
import styles from './RefundAccount.module.css'

/** Where the refund of an order paid in cash goes, as it is typed. `phone`: the customer gives the details when we call. */
export interface AccountChoice {
  method: 'upi' | 'bank' | 'phone'
  upiId: string
  accountName: string
  accountNumber: string
  ifsc: string
}

export const NO_ACCOUNT: AccountChoice = { method: 'phone', upiId: '', accountName: '', accountNumber: '', ifsc: '' }

/** What the server takes: the way chosen and its own details, and nothing typed under the other. Null for a call. */
export function accountToSend({ method, upiId, ...bank }: AccountChoice): Record<string, string> | null {
  return method === 'phone' ? null : method === 'upi' ? { method, upiId } : { method, ...bank }
}

const FIELDS = { upi: ['upiId'], bank: ['accountName', 'accountNumber', 'ifsc'], phone: [] } as const

/** The id of the first field with a problem, to focus. */
export function firstAccountProblem(id: string, method: AccountChoice['method'], errors: Record<string, string>): string | null {
  const name = FIELDS[method].find((field) => errors[field])
  return name ? `${id}-${name}` : null
}

interface AccountFieldsProps {
  id: string
  legend: string
  value: AccountChoice
  onChange: (change: Partial<AccountChoice>) => void
  errors: Record<string, string>
  /** How soon a refund reaches each of the two: "Within 3 working days after we receive the item." */
  times?: { upi: string; bank: string }
  /** "We will call you on +91 98200 41873 for your account details." Left out where an account is being entered. */
  call?: string
}

/** A UPI ID, a bank account in the customer's name, or neither for now. */
export function RefundAccountFields({ id, legend, value, onChange, errors, times, call }: AccountFieldsProps) {
  const input = (name: 'upiId' | 'accountName' | 'accountNumber' | 'ifsc') => ({
    value: value[name],
    onChange: (event: { currentTarget: { value: string } }) => onChange({ [name]: event.currentTarget.value }),
    maxLength: name === 'upiId' ? 320 : name === 'accountName' ? 120 : 24,
  })
  const card = (method: AccountChoice['method']) => ({ name: `${id}-way`, value: method, checked: value.method === method, onChange: () => onChange({ method }) })
  return (
    <RadioCardGroup legend={legend} hint="The account must be in your name." error={errors.method}>
      <RadioCard {...card('upi')} title="UPI ID" description={times?.upi}>
        {value.method === 'upi' ? (
          <Field id={`${id}-upiId`} label="Your UPI ID" hint="For example name@okicici" error={errors.upiId}>
            {(p) => <TextInput {...p} {...input('upiId')} autoComplete="off" autoCapitalize="none" spellCheck={false} inputMode="email" />}
          </Field>
        ) : null}
      </RadioCard>
      <RadioCard {...card('bank')} title="Bank account" description={times?.bank}>
        {value.method === 'bank' ? (
          <div className={styles.bank}>
            <Field id={`${id}-accountName`} label="Account holder’s name" error={errors.accountName}>
              {(p) => <TextInput {...p} {...input('accountName')} autoComplete="off" />}
            </Field>
            <Field id={`${id}-accountNumber`} label="Account number" error={errors.accountNumber}>
              {(p) => <TextInput {...p} {...input('accountNumber')} autoComplete="off" inputMode="numeric" />}
            </Field>
            <Field id={`${id}-ifsc`} label="IFSC" hint="The 11-character code in your cheque book or banking app" error={errors.ifsc}>
              {(p) => <TextInput {...p} {...input('ifsc')} autoComplete="off" autoCapitalize="characters" spellCheck={false} className={styles.ifsc} />}
            </Field>
          </div>
        ) : null}
      </RadioCard>
      {call ? <RadioCard {...card('phone')} title="By phone" description={call} /> : null}
    </RadioCardGroup>
  )
}

/** On a return in the customer's account: the account its refund goes to, given or changed until the refund is paid. */
export function RefundAccount({ returnNumber, given, call }: { returnNumber: string; given: boolean; call: string }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState<AccountChoice>({ ...NO_ACCOUNT, method: 'upi' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [problem, setProblem] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const status = useRef<HTMLParagraphElement>(null)
  const change = useRef<HTMLButtonElement>(null)
  /** Cancel was chosen: the keyboard goes back to the button that opened the form. */
  const cancelled = useRef(false)
  const focus = useFocusOnceDrawn()

  // The button gives way to the form and the form to the button, so the keyboard is moved each time.
  useEffect(() => {
    if (open) document.getElementById(`${id}-upiId`)?.focus()
    else if (cancelled.current) change.current?.focus()
    cancelled.current = false
  }, [open, id])
  useEffect(() => {
    if (saved && stillIn()) status.current?.focus()
  }, [saved])

  async function save(event: FormEvent) {
    event.preventDefault()
    if (pending) return
    const there = sentFrom(event.currentTarget as HTMLFormElement)
    setPending(true)
    setProblem(null)
    try {
      const result = await giveRefundAccountAction({ returnNumber, ...accountToSend(value) })
      if (result.ok) {
        setSaved(result.message)
        setOpen(false)
        setValue({ ...NO_ACCOUNT, method: 'upi' })
        setErrors({})
        return
      }
      const found = result.fieldErrors ?? {}
      setErrors(found)
      const first = firstAccountProblem(id, value.method, found)
      if (first) focus(() => (there() ? document.getElementById(first) : null))
      else setProblem(result.message)
    } catch (error) {
      setProblem(oldPage(error) ?? 'We could not save the account. Please try again.')
    } finally {
      setPending(false)
    }
  }

  /** What was typed and its problems go with the form: opened again, it starts empty. */
  function cancel() {
    cancelled.current = true
    setOpen(false)
    setValue({ ...NO_ACCOUNT, method: 'upi' })
    setErrors({})
    setProblem(null)
  }

  if (!open) {
    return (
      <div className={styles.account}>
        {given ? null : <p className={styles.call}>{call} You can also enter them here.</p>}
        <p ref={status} tabIndex={-1} role="status" className={forms.status}>
          {saved ? (
            <>
              <Icon name="check" size={16} />
              {saved}
            </>
          ) : null}
        </p>
        <button
          ref={change}
          type="button"
          className={forms.textButton}
          onClick={() => {
            setSaved(null)
            setOpen(true)
          }}
        >
          {given ? 'Change refund account' : 'Add refund account'}
        </button>
      </div>
    )
  }
  return (
    <form className={styles.form} onSubmit={save} noValidate>
      <RefundAccountFields
        id={id}
        legend="Where should we send your refund?"
        value={value}
        onChange={(change) => {
          setValue((current) => ({ ...current, ...change }))
          setErrors((current) => Object.fromEntries(Object.entries(current).filter(([name]) => !(name in change))))
        }}
        errors={errors}
      />
      {problem ? (
        <p role="alert" className={forms.error}>
          <Icon name="alert" size={16} />
          {problem}
        </p>
      ) : null}
      <div className={forms.formActions}>
        <Button type="submit" variant="secondary" loading={pending} loadingLabel="Saving">
          Save refund account
        </Button>
        <button type="button" className={forms.textButton} onClick={cancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
