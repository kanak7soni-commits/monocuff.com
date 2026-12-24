'use client'

import Link from 'next/link'
import { useId, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import { subscribeAction } from '@/app/actions/subscriptions'
import { Icon } from '@/ui/Icon'
import { oldPage } from '@/ui/old-page'
import { stillIn } from '@/ui/still-there'
import { Typeset } from '@/ui/Typeset'
import { useSending } from '@/ui/useSending'
import styles from './SiteFooter.module.css'

const subscribeNothing = () => () => {}

/**
 * The newsletter ("Join our newsletter"): a labelled email field and Subscribe. The consent line sits
 * under the field (opt-in, nothing pre-ticked). The result is announced: the thank-you politely, an
 * error at once with the field marked invalid. The thank-you is the same for every address and true for
 * each: one that has unsubscribed joins again only from an account that signs in with it.
 *
 * Subscribe stays disabled until the page is interactive. Sent natively, the form would put the
 * address in the URL (a GET to the page), and a POST to a prerendered page is not answered with
 * the page under Cache Components, so there is no useful way to send it before then.
 */
export function NewsletterForm({ title, text }: { /** "Join our newsletter" (Site, Menus and footer). */ title: string; text: string }) {
  const id = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const interactive = useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  )
  const [pending, startSending] = useSending()
  const [result, setResult] = useState<Awaited<ReturnType<typeof subscribeAction>> | null>(null)

  const fieldId = `${id}-email`
  const errorId = `${id}-error`
  const consentId = `${id}-consent`
  const failed = result !== null && !result.ok

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const email = inputRef.current?.value ?? ''
    const form = event.currentTarget
    startSending(async () => {
      try {
        const outcome = await subscribeAction(email)
        setResult(outcome)
        if (outcome.ok && inputRef.current) inputRef.current.value = ''
        else if (stillIn(form)) inputRef.current?.focus()
      } catch (error) {
        setResult({ ok: false, message: oldPage(error) ?? 'We could not complete your subscription. Please try again.' })
      }
    })
  }

  return (
    <form className={styles.newsletter} onSubmit={submit} noValidate aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className={styles.newsletterTitle}>
        <Typeset text={title} />
      </h2>
      <p className={styles.newsletterText}>
        <Typeset text={text} />
      </p>
      <label htmlFor={fieldId} className={styles.label}>
        Email address
      </label>
      <div className={styles.fieldRow}>
        <input
          ref={inputRef}
          id={fieldId}
          className={styles.input}
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          spellCheck={false}
          aria-invalid={failed || undefined}
          aria-describedby={[failed ? errorId : null, consentId].filter(Boolean).join(' ')}
          onChange={() => {
            if (result) setResult(null)
          }}
        />
        <button type="submit" className={styles.subscribe} disabled={!interactive} aria-disabled={pending || undefined}>
          {pending ? 'Subscribing' : 'Subscribe'}
        </button>
      </div>
      <div role="alert" className={styles.messageSlot}>
        {failed ? (
          <p id={errorId} className={styles.error}>
            <Icon name="alert" size={16} strokeWidth={1.4} />
            {result.message}
          </p>
        ) : null}
      </div>
      <div role="status" className={styles.messageSlot}>
        {result?.ok ? (
          <p className={styles.success}>
            <Icon name="check-circle" size={16} strokeWidth={1.4} />
            <span>
              Thank you for subscribing. We will email you about new arrivals, collections and offers. If you have
              unsubscribed before, please subscribe again in <Link href="/account/details">your account</Link>.
            </span>
          </p>
        ) : null}
      </div>
      <p id={consentId} className={styles.consent}>
        You can unsubscribe at any time. Read our <Link href="/legal/privacy">privacy policy</Link>.
      </p>
    </form>
  )
}
