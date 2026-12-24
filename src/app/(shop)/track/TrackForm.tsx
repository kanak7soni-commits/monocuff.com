'use client'

import Image from 'next/image'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { cancelTrackedOrderAction, trackOrderAction, type TrackedOrder } from '@/app/actions/track'
import { EXAMPLE_ORDER_NUMBER, looksLikeOrderNumber, ORDER_PREFIX } from '@/lib/ids'
import { DELIVERY_DELAYED, NOT_DELIVERED, notDeliveredNote } from '@/lib/order-status'
import { mobileDigits } from '@/lib/sign-in'
import { Button } from '@/ui/Button'
import { CancelOnline } from '@/ui/CancelOnline'
import { InlineText } from '@/ui/ContentPage/InlineText'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { exceptClause, limitedOrderSentence, pickupClause, returnsPhrase, sendingSentences, sentenceCase } from '@/lib/return-terms'
import { oldPage } from '@/ui/old-page'
import { lineDetail } from '@/ui/OrderSummary'
import { CourierLine, deliveryCodeWords } from '@/ui/ParcelWords'
import { Selvedge } from '@/ui/Selvedge'
import { ShopForm } from '@/ui/ShopForm'
import { TextInput } from '@/ui/TextInput'
import { TrackingTimeline } from '@/ui/TrackingTimeline'
import { Typeset } from '@/ui/Typeset'
import { useFreshVisit } from '@/ui/useWhenHidden'
import styles from './track.module.css'

const NUMBER_ERROR = `Enter the order number from your confirmation email, for example ${EXAMPLE_ORDER_NUMBER}.`
const MOBILE_ERROR = 'Enter the 10-digit mobile number used at checkout, for example 98200 41873.'

function swatch(src: string) {
  return src.startsWith('/images/fabrics/') || src.endsWith('.svg')
}

/**
 * The order number and mobile number, then the order's progress in place: the delivery headline,
 * carrier and AWB, the tracking steps and the items. "Track another order" goes back to the form, and so
 * does leaving the page: an order's progress is looked up again, never shown as it once was.
 */
export function TrackForm(props: TrackFormProps) {
  const { visit, finish } = useFreshVisit()
  return <Form key={visit} {...props} onFound={finish} />
}

interface TrackFormProps {
  /** The line above the form: the owner's (Site, Standard wording), or nothing. */
  intro: string
  phone: string
  phoneHref: string
  whatsappHref: string | null
}

function Form({ intro, phone, phoneHref, whatsappHref, onFound }: TrackFormProps & { onFound: () => void }) {
  const [number, setNumber] = useState('')
  const [mobile, setMobile] = useState('')
  const [errors, setErrors] = useState<{ number?: string; mobile?: string }>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [order, setOrder] = useState<TrackedOrder | null>(null)
  const numberRef = useRef<HTMLInputElement>(null)
  const mobileRef = useRef<HTMLInputElement>(null)
  const resultRef = useRef<HTMLHeadingElement>(null)
  const shown = useRef(false)

  // Focus follows the view once it is on screen: the order's headline when it appears, the order
  // number field when the visitor goes back to track another.
  useEffect(() => {
    if (order) resultRef.current?.focus()
    else if (shown.current) numberRef.current?.focus()
    shown.current = Boolean(order)
  }, [order])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setFormError(null)
    const local: typeof errors = {}
    if (!looksLikeOrderNumber(number)) local.number = NUMBER_ERROR
    if (!mobileDigits(mobile)) local.mobile = MOBILE_ERROR
    setErrors(local)
    if (local.number || local.mobile) {
      ;(local.number ? numberRef : mobileRef).current?.focus()
      return
    }
    setPending(true)
    try {
      const result = await trackOrderAction(number, mobile)
      if (result.ok) {
        setOrder(result.order)
        onFound()
      } else {
        setErrors(result.fieldErrors ?? {})
        setFormError(result.fieldErrors ? null : result.message)
        if (result.fieldErrors?.number) numberRef.current?.focus()
        else if (result.fieldErrors?.mobile) mobileRef.current?.focus()
      }
    } catch (error) {
      setFormError(oldPage(error) ?? 'We could not look up your order. Please try again.')
    } finally {
      setPending(false)
    }
  }

  if (order) {
    const inTransit = order.status === 'shipped' || order.status === 'out_for_delivery'
    const codeWords = deliveryCodeWords({ kind: order.codeKind, code: null, reach: order.reach, mobile: order.mobileEnding, ending: true, again: false })
    return (
      <section aria-labelledby="track-result" className={styles.result}>
        <Selvedge />
        <div className={styles.resultBody}>
          <div className={styles.resultHead}>
            <p className={styles.kicker}>
              Order <span className="unbroken" translate="no">{order.number}</span>, placed {order.placedOn}
            </p>
            <h2 id="track-result" ref={resultRef} tabIndex={-1} className={styles.headline}>
              {order.headline}
            </h2>
            {order.parcel.carrier ? (
              <CourierLine parcel={order.parcel} status={order.status} />
            ) : order.status === 'cancelled' || order.status === 'delivered' || order.status === 'pending_payment' || order.headline === NOT_DELIVERED ? null : (
              // The headline already gives the date, so this line says what comes next (as in the account).
              <p>
                {order.statusName}. {order.trackingNote}
              </p>
            )}
            {order.cancelNote ? <p className={styles.muted}>{order.cancelNote}</p> : null}
            {order.headline === NOT_DELIVERED ? <p>{notDeliveredNote(order.parcel.carrier !== null)}</p> : null}
            {order.headline === DELIVERY_DELAYED ? (
              <p className={styles.muted}>We are sorry for the delay. Your order was expected on {order.estimated}.</p>
            ) : null}
            {order.status === 'cancelled' ? (
              <p>This order has been cancelled. {order.refund}</p>
            ) : (
              <p className={styles.muted}>{order.deliverTo ? `${order.status === 'delivered' ? 'Delivered' : 'Delivering'} to ${order.deliverTo}` : 'Handed over at our stall'}</p>
            )}
          </div>

          {order.events.length ? (
            <TrackingTimeline
              events={order.events}
              upcoming={order.upcoming ?? undefined}
              className={styles.timeline}
            />
          ) : null}

          <div className={styles.resultMain}>
            <ul className={styles.lines} aria-label={`Items in order ${order.number}`}>
              {order.lines.map((line) => (
                <li key={line.id} className={styles.line}>
                  <Image
                    src={line.image.src}
                    alt={line.image.alt}
                    width={64}
                    height={80}
                    sizes="64px"
                    quality={75}
                    className={swatch(line.image.src) ? `${styles.lineImage} ${styles.pinked}` : styles.lineImage}
                  />
                  <span className={styles.lineText}>
                    <span className={styles.lineName}>
                      <Typeset text={line.name} />
                    </span>
                    <span className={styles.lineFabric}>
                      <Typeset text={line.fabricLine} />
                    </span>
                    <span className={styles.muted}>
                      <Typeset text={lineDetail(line)} />
                    </span>
                    <span className={styles.muted}>
                      Qty <span className="num">{line.quantity}</span>
                    </span>
                  </span>
                </li>
              ))}
            </ul>

            {inTransit && order.headline !== NOT_DELIVERED && codeWords ? (
              <p className={styles.code}>
                <Icon name="mobile" className={styles.codeIcon} />
                <span>{codeWords}</span>
              </p>
            ) : null}
            {order.noMoreReturns ? (
              <p className={styles.muted}>{order.noMoreReturns}</p>
            ) : order.status === 'delivered' ? (
              <p className={styles.muted}>
                <Typeset text={order.limitedReturns?.all ? limitedOrderSentence(order.limitedReturns) : `${sentenceCase(returnsPhrase(order.returnTerms, `within ${order.returnTerms.days} days of delivery`))}${pickupClause(order.returnTerms)}${exceptClause(order.limitedReturns)}. ${sendingSentences(order.returnTerms)}`.trim()} /> To arrange a return, {order.returnsByCare ? 'please' : 'sign in to your account or'}{' '}
                {whatsappHref ? <a href={whatsappHref}>chat with us on WhatsApp</a> : <a href={phoneHref}><Typeset text={`call ${phone}`} /></a>}.
              </p>
            ) : null}

            <div className={styles.resultActions}>
              {order.cancel ? (
                <CancelOnline
                  number={order.number}
                  money={order.cancel}
                  cancel={async () => {
                    const result = await cancelTrackedOrderAction(order.number, mobile)
                    if (!result.ok) return result.message
                    setOrder(result.order)
                    return null
                  }}
                />
              ) : null}
              <Button
                variant="secondary"
                onClick={() => {
                  setOrder(null)
                  setNumber('')
                }}
              >
                Track another order
              </Button>
              <a href={whatsappHref ?? phoneHref} className={styles.textLink}>
                Get help with this order
              </a>
            </div>
          </div>
        </div>
      </section>
    )
  }

  return (
    <ShopForm className={styles.form} onSubmit={submit} noValidate data-track-form aria-describedby={intro ? 'track-intro' : undefined}>
      {intro ? (
        <p id="track-intro" className={styles.intro}>
          <InlineText text={intro} />
        </p>
      ) : null}
      <Field id="track-number" label="Order number" error={errors.number} hint={`It begins with ${ORDER_PREFIX}, for example ${EXAMPLE_ORDER_NUMBER}`}>
        {(p) => (
          <TextInput
            {...p}
            ref={numberRef}
            value={number}
            onChange={(e) => {
              setNumber(e.currentTarget.value)
              setErrors((x) => ({ ...x, number: undefined }))
              setFormError(null)
            }}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={12}
            className="num"
          />
        )}
      </Field>
      <Field id="track-mobile" label="Mobile number" error={errors.mobile} hint="The number used at checkout">
        {(p) => (
          <TextInput
            {...p}
            ref={mobileRef}
            prefix="+91"
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            value={mobile}
            onChange={(e) => {
              setMobile(e.currentTarget.value)
              setErrors((x) => ({ ...x, mobile: undefined }))
              setFormError(null)
            }}
            className="num"
          />
        )}
      </Field>
      {formError ? (
        <p role="alert" className={styles.error}>
          <Icon name="alert" size={16} />
          <span>
            {formError}
            {formError.startsWith('We could not find') ? (
              <>
                {' '}
                If you need help, call <a href={phoneHref}><Typeset text={phone} /></a>.
              </>
            ) : null}
          </span>
        </p>
      ) : null}
      <Button type="submit" fullWidth loading={pending} loadingLabel="Finding your order">
        Track order
      </Button>
    </ShopForm>
  )
}
