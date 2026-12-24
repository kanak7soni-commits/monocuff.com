'use client'

import { useId, useRef, useState, type FormEvent } from 'react'
import { addOrderAction } from '@/app/actions/account'
import { EXAMPLE_ORDER_NUMBER, looksLikeOrderNumber } from '@/lib/ids'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { oldPage } from '@/ui/old-page'
import { ShopForm } from '@/ui/ShopForm'
import { sentFrom } from '@/ui/still-there'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import styles from './add-order.module.css'

const NUMBER_ERROR = `Enter the order number from your confirmation email, for example ${EXAMPLE_ORDER_NUMBER}.`

/**
 * Add an order: one placed without signing in, in another browser say, joins the account by its number.
 * Open while the account has no orders; below a list of orders (`quiet`) a button opens it.
 */
export function AddOrder({ quiet = false }: { quiet?: boolean }) {
  const id = useId()
  const [open, setOpen] = useState(!quiet)
  const [number, setNumber] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const there = sentFrom(event.currentTarget)
    const problem = (message: string) => {
      setError(message)
      if (there()) input.current?.focus()
    }
    if (!looksLikeOrderNumber(number)) return problem(NUMBER_ERROR)
    setError(null)
    setPending(true)
    try {
      const result = await addOrderAction(number)
      if (!result.ok) return problem(result.message)
      setNumber('')
      if (quiet) setOpen(false)
      toast({ message: `Order ${result.number} has been added to your account.` })
    } catch (error) {
      problem(oldPage(error) ?? 'We could not add this order. Please check your connection and try again.')
    } finally {
      setPending(false)
    }
  }

  return (
    <section aria-labelledby={`${id}-title`} className={quiet ? `${styles.section} ${styles.quiet}` : styles.section}>
      <h2 id={`${id}-title`} className={styles.title}>
        {quiet ? 'Is an order missing?' : 'Add an order'}
      </h2>
      <p className={styles.text}>If you placed an order without signing in, add it to your account with its order number. The order must have been placed with the mobile number or email address you use to sign in.</p>
      {open ? (
        <ShopForm onSubmit={submit} noValidate className={styles.form} aria-busy={pending || undefined}>
          <Field id={`${id}-number`} label="Order number" error={error ?? undefined} className={styles.field}>
            {(p) => (
              <TextInput
                {...p}
                ref={input}
                name="order"
                value={number}
                onChange={(event) => {
                  setNumber(event.currentTarget.value)
                  setError(null)
                }}
                placeholder={EXAMPLE_ORDER_NUMBER}
                maxLength={12}
                autoComplete="off"
                autoCapitalize="characters"
                autoFocus={quiet}
                readOnly={pending}
              />
            )}
          </Field>
          <Button type="submit" variant="secondary" loading={pending} loadingLabel="Adding order">
            Add order
          </Button>
        </ShopForm>
      ) : (
        <Button variant="secondary" onClick={() => setOpen(true)}>
          Add an order
        </Button>
      )}
    </section>
  )
}
