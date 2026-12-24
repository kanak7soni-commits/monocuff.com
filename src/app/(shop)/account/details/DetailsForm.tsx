'use client'

import Link from 'next/link'
import { useRef, useState, type FormEvent } from 'react'
import { updateDetailsAction } from '@/app/actions/account'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { oldPage } from '@/ui/old-page'
import { ShopForm } from '@/ui/ShopForm'
import { sentFrom } from '@/ui/still-there'
import { Switch } from '@/ui/Switch'
import { TextInput } from '@/ui/TextInput'
import { Typeset } from '@/ui/Typeset'
import { useWhenHidden } from '@/ui/useWhenHidden'
import styles from '../forms.module.css'

export interface DetailsValue {
  name: string
  email: string
  /** The customer signs in with this email address: it is shown, not edited. */
  emailSignsIn: boolean
  whatsappUpdates: boolean
  newsletter: boolean
}

/**
 * The customer's name and email address (saved together), and the two communication choices,
 * each saved as soon as it is switched. Consent is never on until the customer turns it on. The
 * number or address they sign in with is changed by customer care, who checks who is asking.
 */
/** What the form states from the store's settings: customer care's number and the newsletter. */
export interface DetailsWords {
  phone: string
  phoneHref: string
  /** "Join our newsletter" and its line (Site, Menus and footer). */
  newsletter: { on: boolean; title: string; text: string }
  /** Whether order updates on WhatsApp are offered: WhatsApp is (Settings, Contact and legal), and messages are sent there. */
  whatsapp: boolean
  /** Whether they go by SMS otherwise. */
  sms: boolean
  /** A delivery code is sent by mobile (Settings, Delivery). */
  codeUsed: boolean
}

export function DetailsForm({ initial, mobile, words }: { initial: DetailsValue; mobile: string | null; words: DetailsWords }) {
  const [saved, setSaved] = useState(initial)
  const [name, setName] = useState(initial.name)
  const [email, setEmail] = useState(initial.email)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [status, setStatus] = useState<{ text: string; notice?: string } | null>(null)
  const [pending, setPending] = useState(false)
  // Read aloud alone, unless it says more than the switch shows.
  const [consentStatus, setConsentStatus] = useState<{ text: string; shown: boolean } | null>(null)
  const [consentError, setConsentError] = useState<string | null>(null)
  // Each choice saves on its own, so the second can be switched while the first is still saving.
  const [busy, setBusy] = useState<{ whatsappUpdates: boolean; newsletter: boolean }>({ whatsappUpdates: false, newsletter: false })
  const nameRef = useRef<HTMLInputElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)

  // The page is kept between visits: it takes up what was changed elsewhere since (the newsletter in
  // the footer, a name given at checkout), and leaves words typed here and not saved yet.
  const [fromServer, setFromServer] = useState(initial)
  if (initial !== fromServer) {
    setFromServer(initial)
    setSaved(initial)
    if (name === saved.name) setName(initial.name)
    if (email === saved.email) setEmail(initial.email)
  }
  useWhenHidden(() => {
    setStatus(null)
    setConsentStatus(null)
    setConsentError(null)
  })

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setStatus(null)
    setConsentStatus(null)
    setConsentError(null)
    const local: Record<string, string> = {}
    if (name.trim().length < 2) local.name = 'Enter your full name.'
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) local.email = 'Enter an email address, for example name@example.in.'
    if (Object.keys(local).length) {
      setErrors(local)
      ;(local.name ? nameRef : emailRef).current?.focus()
      return
    }
    const there = sentFrom(event.currentTarget)
    setPending(true)
    try {
      const result = await updateDetailsAction(initial.emailSignsIn ? { name } : { name, email })
      if (result.ok) {
        setSaved({ ...result.details })
        setName(result.details.name)
        setEmail(result.details.email)
        setErrors({})
        setStatus({ text: 'Your details have been saved.', notice: result.notice })
      } else {
        setErrors(result.fieldErrors ?? {})
        if (there()) (result.fieldErrors?.name ? nameRef : result.fieldErrors?.email ? emailRef : null)?.current?.focus()
        if (!result.fieldErrors) setErrors({ form: result.message })
      }
    } catch (error) {
      setErrors({ form: oldPage(error) ?? 'We could not save your details. Please try again.' })
    } finally {
      setPending(false)
    }
  }

  async function setConsent(key: 'whatsappUpdates' | 'newsletter', on: boolean) {
    if (busy[key]) return
    setBusy((current) => ({ ...current, [key]: true }))
    setConsentStatus(null)
    setConsentError(null)
    const before = saved[key]
    setSaved((current) => ({ ...current, [key]: on }))
    try {
      const result = await updateDetailsAction({ [key]: on })
      if (result.ok) {
        // Only this choice: the other may be saving too, and its own answer settles it.
        setSaved((current) => ({ ...current, [key]: result.details[key] }))
        const text =
          key === 'whatsappUpdates'
            ? on
              ? 'You will now receive order updates on WhatsApp.'
              : words.sms
                ? 'You will now receive order updates by SMS.'
                : 'You will no longer receive order updates on WhatsApp.'
            : on
              ? 'You are now subscribed to our newsletter.'
              : 'You have unsubscribed from our newsletter.'
        setConsentStatus({ text: result.notice ?? text, shown: result.notice !== undefined })
      } else {
        setSaved((current) => ({ ...current, [key]: before }))
        setConsentError(result.fieldErrors?.email ?? result.message)
      }
    } catch (error) {
      setSaved((current) => ({ ...current, [key]: before }))
      setConsentError(oldPage(error) ?? 'We could not update your preference. Please try again.')
    } finally {
      setBusy((current) => ({ ...current, [key]: false }))
    }
  }

  // While the shop offers no newsletter, only a subscriber sees the choice, to leave it.
  const newsletterShown = words.newsletter.on || saved.newsletter

  return (
    <div className={styles.stack}>
      <section aria-labelledby="h-details" className={styles.section}>
        <h2 id="h-details" className={styles.h2}>
          Your details
        </h2>
        <ShopForm className={styles.form} onSubmit={save} noValidate>
          <Field id="ad-name" label="Full name" error={errors.name}>
            {(p) => (
              <TextInput
                {...p}
                ref={nameRef}
                value={name}
                onChange={(e) => {
                  setName(e.currentTarget.value)
                  setStatus(null)
                }}
                autoComplete="name"
                maxLength={80}
              />
            )}
          </Field>
          {initial.emailSignsIn ? (
            <SignInDetail label="Email address" value={initial.email} hint="You sign in with this email address, and we send your order confirmations to it." words={words} />
          ) : (
            <Field id="ad-email" label="Email address" error={errors.email} hint="Used for order confirmations and GST invoices.">
              {(p) => (
                <TextInput
                  {...p}
                  ref={emailRef}
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  spellCheck={false}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.currentTarget.value)
                    setStatus(null)
                  }}
                  maxLength={254}
                />
              )}
            </Field>
          )}
          {mobile ? <SignInDetail label="Mobile number" value={mobile} number hint="You sign in with this number." words={words} /> : null}
          <div className={styles.formActions}>
            <Button type="submit" loading={pending} loadingLabel="Saving">
              Save changes
            </Button>
            <p className={styles.status} role="status">
              {status ? (
                <>
                  <Icon name="check-circle" size={18} />
                  {status.text}
                </>
              ) : null}
            </p>
          </div>
          <p className={styles.notice} role="status">
            {status?.notice}
          </p>
          {errors.form ? (
            <p role="alert" className={styles.error}>
              <Icon name="alert" size={16} />
              {errors.form}
            </p>
          ) : null}
        </ShopForm>
      </section>

      <section aria-labelledby="h-prefs" className={styles.section}>
        <h2 id="h-prefs" className={styles.h2}>
          Message preferences
        </h2>
        <p className={styles.intro}>
          We will always send your order confirmations and delivery updates.{words.whatsapp || newsletterShown ? ' You can change your other preferences at any time.' : null}
        </p>
        <div className={styles.switches}>
          {words.whatsapp ? (
            <Switch
              checked={saved.whatsappUpdates}
              onChange={(on) => setConsent('whatsappUpdates', on)}
              label="Order updates on WhatsApp"
              description={`Receive delivery updates${words.codeUsed ? ' and your delivery code' : ''} on WhatsApp ${words.sms ? 'instead of by SMS' : 'as well as by email'}.`}
            />
          ) : null}
          {newsletterShown ? (
            <Switch
              checked={saved.newsletter}
              onChange={(on) => setConsent('newsletter', on)}
              label={words.newsletter.title || 'Newsletter'}
              description={[words.newsletter.text, `Sent to ${saved.email || 'your email address'}.`].filter(Boolean).join(' ')}
            />
          ) : null}
        </div>
        <p className={consentStatus?.shown ? styles.notice : 'visually-hidden'} role="status">
          {consentStatus?.text}
        </p>
        {consentError ? (
          <p role="alert" className={styles.error}>
            <Icon name="alert" size={16} />
            {consentError}
          </p>
        ) : null}
        <p className={styles.small}>
          Our <Link href="/legal/privacy">privacy policy</Link> explains how we use and protect your personal data.
        </p>
      </section>
    </div>
  )
}

/** The number or address the customer signs in with, and how to have it changed. */
function SignInDetail({ label, value, hint, number = false, words }: { label: string; value: string; hint: string; number?: boolean; words: DetailsWords }) {
  return (
    <div className={styles.readOnly}>
      <span className={styles.readOnlyLabel}>{label}</span>
      <span className={number ? `${styles.readOnlyValue} num` : styles.readOnlyValue}>{value}</span>
      <span className={styles.hint}>
        {hint} To change it, please call customer care on <a href={words.phoneHref}><Typeset text={words.phone} /></a>.
      </span>
    </div>
  )
}
