'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { removeReviewAction, submitReviewAction } from '@/app/actions/reviews'
import { nameAndCity } from '@/lib/address'
import { BODY_MAX, FIT_LABELS, FITS, RATING_WORDS, RATINGS, TITLE_MAX, type Fit, type Rating } from '@/lib/review-words'
import type { ReviewInput } from '@/lib/reviews'
import { sizeAfterColour } from '@/lib/sizes'
import type { ReviewForm } from '@/server/reviews'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Notice } from '@/ui/Notice'
import { oldPage } from '@/ui/old-page'
import { Radio } from '@/ui/RadioCard'
import { ShopForm } from '@/ui/ShopForm'
import { Star } from '@/ui/Stars'
import { Textarea } from '@/ui/Textarea'
import { TextInput } from '@/ui/TextInput'
import { confirmedInPlace } from '@/ui/Toast'
import { Typeset } from '@/ui/Typeset'
import { useFocusOnceDrawn } from '@/ui/useFocusOnceDrawn'
import { useFreshVisit, useWhenHidden } from '@/ui/useWhenHidden'
import styles from './review.module.css'

type Errors = Partial<Record<keyof ReviewInput, string>>

const FAILED = 'Something went wrong. Please try again.'

/** The review's fields. Sent, the page thanks the customer in place and leads back to the order; the next visit opens the review as it now is. */
export function ReviewEditor({ form }: { form: ReviewForm }) {
  const { visit, finish } = useFreshVisit()
  return <Editor key={visit} form={form} onSent={finish} />
}

function Editor({ form, onSent }: { form: ReviewForm; onSent: () => void }) {
  const { existing } = form
  const [rating, setRating] = useState<Rating | null>((existing?.rating as Rating | undefined) ?? null)
  const [title, setTitle] = useState(existing?.title ?? '')
  const [body, setBody] = useState(existing?.body ?? '')
  const [fit, setFit] = useState<Fit | null>(existing?.fit ?? null)
  const [errors, setErrors] = useState<Errors>({})
  const [message, setMessage] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  /** "Remove review" asks first: the words cannot be brought back. */
  const [asking, setAsking] = useState(false)
  const [sent, setSent] = useState<{ title: string; text: string } | null>(null)
  const element = useRef<HTMLFormElement>(null)
  const thanks = useRef<HTMLHeadingElement>(null)
  const removeRef = useRef<HTMLButtonElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const focus = useFocusOnceDrawn()
  useWhenHidden(() => setAsking(false))

  useEffect(() => {
    if (sent) thanks.current?.focus()
  }, [sent])

  /** Said in place of the form, and in a message should the page be loaded again. */
  function confirm(title: string, text: string) {
    setSent({ title, text })
    confirmedInPlace({ message: title, detail: text })
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (pending) return
    setPending(true)
    setAsking(false)
    setMessage(null)
    setErrors({})
    try {
      const result = await submitReviewAction(form.orderNumber, form.orderLineId, { rating, title, body, fit })
      if (result.ok) {
        confirm('Your review has been received', result.message)
        onSent()
        return
      }
      setErrors(result.fieldErrors ?? {})
      if (!result.fieldErrors) setMessage(result.message)
      const first = (['rating', 'title', 'body'] as const).find((field) => result.fieldErrors?.[field])
      if (first) focus(() => element.current?.querySelector<HTMLElement>(first === 'rating' ? 'input[name="rating"]' : `#review-${first}`))
    } catch (error) {
      setMessage(oldPage(error) ?? FAILED)
    } finally {
      setPending(false)
    }
  }

  async function remove() {
    if (pending) return
    setPending(true)
    setMessage(null)
    try {
      const result = await removeReviewAction(form.orderNumber, form.orderLineId)
      if (result.ok) {
        confirm('Your review has been removed', result.message)
        onSent()
      } else setMessage(result.message)
    } catch (error) {
      setMessage(oldPage(error) ?? FAILED)
    } finally {
      setPending(false)
    }
  }

  if (sent) {
    return (
      <div className={styles.sent}>
        <h2 ref={thanks} tabIndex={-1} className={styles.sentTitle}>
          {sent.title}
        </h2>
        <p>{sent.text}</p>
        <Button href={`/account/orders/${form.orderNumber}`} variant="secondary">
          Return to your order
        </Button>
      </div>
    )
  }

  return (
    <>
      <div className={styles.item}>
        <Image src={form.image.src} alt={form.image.alt} width={72} height={90} sizes="72px" quality={75} className={styles.itemImage} />
        <p className={styles.itemText}>
          <span className={styles.itemName}>
            <Typeset text={form.name} />
          </span>
          <span className={styles.itemFabric}>
            <Typeset text={form.fabricLine} />
          </span>
          <span className={styles.small}>
            <Typeset text={`${form.colourName}, ${sizeAfterColour(form.sizeLabel)}`} />
          </span>
        </p>
      </div>
      {existing ? (
        <Notice tone="info" title={existing.status === 'rejected' ? 'Your review was not published.' : undefined}>
          {existing.status === 'rejected'
            ? `${existing.told ?? ''} You can change it and submit it again.`.trim()
            : existing.status === 'pending'
              ? 'Your review is being checked. You can still change it.'
              : 'Your review is published. If you change it, we will check it again before publishing it.'}
        </Notice>
      ) : null}

      <ShopForm ref={element} onSubmit={submit} noValidate className={styles.form}>
        <fieldset className={styles.rating} aria-describedby={errors.rating ? 'review-rating-error' : undefined}>
          <legend className={styles.legend}>Your rating</legend>
          <div className={styles.stars}>
            {[...RATINGS].reverse().map((value) => (
              <label key={value} className={styles.starLabel}>
                <input type="radio" name="rating" value={value} checked={rating === value} onChange={() => setRating(value)} className={styles.starInput} />
                <Star filled={rating !== null && value <= rating ? 1 : 0} size={28} />
                <span className="visually-hidden">
                  {value} out of 5, {RATING_WORDS[value]}
                </span>
              </label>
            ))}
            <span aria-hidden="true" className={styles.ratingWord}>
              {rating ? RATING_WORDS[rating] : null}
            </span>
          </div>
          {errors.rating ? (
            <p id="review-rating-error" role="alert" className={styles.error}>
              <Icon name="alert" size={16} />
              {errors.rating}
            </p>
          ) : null}
        </fieldset>

        <Field id="review-title" label="Title" optional error={errors.title}>
          {(control) => <TextInput {...control} name="title" value={title} maxLength={TITLE_MAX} autoComplete="off" onChange={(event) => setTitle(event.target.value)} />}
        </Field>

        <Field
          id="review-body"
          label="Your review"
          error={errors.body}
          hint="Tell other customers about the fabric, the fit and the finish. Please do not include personal information, such as a telephone number."
        >
          {(control) => <Textarea {...control} name="body" rows={6} value={body} maxLength={BODY_MAX} onChange={(event) => setBody(event.target.value)} />}
        </Field>

        {form.sized ? (
          <fieldset className={styles.fits}>
            <legend className={styles.legend}>
              How does it fit? <span className={styles.optional}>(optional)</span>
            </legend>
            {FITS.map((value) => (
              <Radio key={value} name="fit" value={value} checked={fit === value} onChange={() => setFit(value)} label={FIT_LABELS[value]} />
            ))}
          </fieldset>
        ) : null}

        <p className={styles.small}>
          Your review will be published under the name “{nameAndCity(form.signed, form.city)}”, with the colour and size you bought. Please read our{' '}
          <Link href="/legal/terms#reviews">review guidelines</Link>.
        </p>
        {message ? (
          <p role="alert" className={styles.error}>
            <Icon name="alert" size={16} />
            {message}
          </p>
        ) : null}
        {asking ? (
          <div role="group" aria-labelledby="review-remove" className={styles.confirm}>
            <p>
              <span id="review-remove" className={styles.question}>
                Remove this review?
              </span>{' '}
              Your rating and your words will be deleted.
            </p>
            <div className={styles.actions}>
              <Button ref={confirmRef} variant="secondary" loading={pending} loadingLabel="Removing" onClick={remove}>
                Remove
              </Button>
              <Button
                variant="text"
                aria-disabled={pending || undefined}
                onClick={() => {
                  if (pending) return
                  setAsking(false)
                  setMessage(null)
                  focus(() => removeRef.current)
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div className={styles.actions}>
            <Button type="submit" loading={pending} loadingLabel="Submitting">
              Submit review
            </Button>
            {existing ? (
              <Button
                ref={removeRef}
                variant="text"
                aria-disabled={pending || undefined}
                onClick={() => {
                  if (pending) return
                  setAsking(true)
                  setMessage(null)
                  focus(() => confirmRef.current)
                }}
              >
                Remove review
              </Button>
            ) : null}
          </div>
        )}
      </ShopForm>
    </>
  )
}
