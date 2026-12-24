'use client'

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { notifyMeAction } from '@/app/actions/subscriptions'
import { sizeSoldOut } from '@/lib/product-display'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { oldPage } from '@/ui/old-page'
import { stillIn } from '@/ui/still-there'
import { useShopChoices } from '@/ui/ShopChoices'
import { TextInput } from '@/ui/TextInput'
import styles from './NotifyMe.module.css'

export interface NotifyMeProps {
  /** The sold-out variant (colour and size). */
  variantId: number
  /** "L", "44" */
  size: string
  /** Move focus to the field when the form appears, after the shopper chose the sold-out size. */
  autoFocus?: boolean
  className?: string
}

/**
 * "Notify me" for a sold-out size, inline under the size buttons as on the Product boards. It
 * takes an email address or an Indian mobile number, each while the shop's messages reach it, needs no
 * account, and confirms in place.
 * It is a group rather than a form, so it can sit inside the buy box's own form.
 */
export function NotifyMe({ variantId, size, autoFocus = false, className }: NotifyMeProps) {
  const id = useId()
  const item = size === 'One size' ? 'this item' : `size ${size}`
  const soldOut = sizeSoldOut(size)
  const root = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const doneRef = useRef<HTMLParagraphElement>(null)
  const [contact, setContact] = useState('')
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const { sends } = useShopChoices()
  const asked = !sends.sms ? 'email address' : sends.email ? 'email address or mobile number' : 'mobile number'

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus()
  }, [autoFocus])

  useEffect(() => {
    // The field and button have gone; keep the shopper's place on the confirmation, unless they are elsewhere by then.
    if (done && stillIn(root.current)) doneRef.current?.focus()
  }, [done])

  async function submit() {
    if (busy) return
    const value = contact.trim()
    if (!value) {
      setError(`Enter your ${asked}.`)
      inputRef.current?.focus()
      return
    }
    setBusy(true)
    setError(undefined)
    try {
      const result = await notifyMeAction(variantId, value)
      if (!result.ok) {
        setError(result.message)
        if (stillIn(root.current)) inputRef.current?.focus()
        return
      }
      setDone(
        value.includes('@')
          ? `Thank you. We will email you when ${item} is back in stock.`
          : `Thank you. We will send you an SMS when ${item} is back in stock.`,
      )
    } catch (error) {
      setError(oldPage(error) ?? 'We could not save your request. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault()
      void submit()
    }
  }

  const introId = `${id}-intro`
  return (
    <div ref={root} role="group" aria-labelledby={introId} className={className ? `${styles.notify} ${className}` : styles.notify}>
      <p id={introId} className={styles.intro}>
        {done
          ? soldOut
          : `${soldOut} Enter your ${asked} and we will notify you when it is back in stock.`}
      </p>
      {done ? null : (
        <Field
          id={`${id}-contact`}
          label={asked.replace(/^./, (c) => c.toUpperCase())}
          hint="We will notify you once. No account is required."
          error={error}
        >
          {(control) => (
            <div className={styles.row}>
              <TextInput
                {...control}
                ref={inputRef}
                type="text"
                inputMode={sends.email ? 'email' : 'tel'}
                autoComplete={sends.email ? 'email' : 'tel'}
                autoCapitalize="none"
                spellCheck={false}
                value={contact}
                onChange={(event) => setContact(event.target.value)}
                onKeyDown={onKeyDown}
                className={styles.input}
              />
              <Button variant="secondary" loading={busy} loadingLabel="Saving" onClick={() => void submit()} className={styles.button}>
                Notify me
              </Button>
            </div>
          )}
        </Field>
      )}
      <p ref={doneRef} tabIndex={-1} role="status" className={done ? styles.done : 'visually-hidden'}>
        {done ? (
          <>
            <Icon name="check-circle" size={18} strokeWidth={1.4} className={styles.doneIcon} />
            <span>{done}</span>
          </>
        ) : null}
      </p>
    </div>
  )
}
