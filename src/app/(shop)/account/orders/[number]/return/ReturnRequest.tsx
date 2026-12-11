'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { requestReturnAction } from '@/app/actions/returns'
import { formatINR } from '@/lib/money'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { lineDetail } from '@/ui/OrderSummary'
import { QuantityStepper } from '@/ui/QuantityStepper'
import { RadioCard, RadioCardGroup } from '@/ui/RadioCard'
import { Select } from '@/ui/Select'
import { Textarea } from '@/ui/Textarea'
import styles from './return.module.css'

export interface ReturnLineOption {
  orderLineId: number
  name: string
  /** "Pinafore", for "Pack the Pinafore…" */
  shortName: string
  fabricLine: string
  colourName: string
  size: string
  sizeLabel: string
  unitPrice: number
  /** How many can still be returned. */
  available: number
  /** How many were ordered. */
  ordered: number
  image: { src: string; alt: string; swatch: boolean }
  /** Sizes in stock in the same colour, in size order. */
  exchangeSizes: { size: string; label: string }[]
  /** Why there is no exchange, when there is none. */
  exchangeNote: string | null
  /** Why the line cannot be chosen (already in a return), with a link to follow it. */
  note: { text: string; link: { label: string; href: string } | null } | null
}

export interface RefundRoute {
  /** "your card ending 4417", for "₹18,500 to your card ending 4417" */
  destination: string
  /** "Card ending 4417. Arrives within 5 to 7 working days of the item reaching us." */
  detail: string
  /** "within 5 to 7 working days of the item reaching us" */
  timing: string
}

export interface ReturnRequestProps {
  orderNumber: string
  lines: ReturnLineOption[]
  reasons: string[]
  /** The next three working days: "2026-10-28" with "Wednesday 28 October". */
  pickupDates: { value: string; label: string }[]
  address: { fullName: string; lines: string[]; landmark: string | null; mobile: string }
  refund: RefundRoute
  contact: { mobile: string; email: string | null }
  /** "between 10 am and 6 pm" */
  pickupHours: string
  checkDays: number
  returnDays: number
  carrier: string
  helpHref: string
  /** The fees the order was charged (paise): a return refunds the items, not these (MONOCUFF.md §5). */
  fees: { delivery: number; cod: number }
}

interface Choice {
  quantity: number
  reason: string
  comment: string
  resolution: 'refund' | 'exchange'
  exchangeSize: string | null
}

interface Done {
  returnNumber: string
  pickup: string
  rows: { line: ReturnLineOption; choice: Choice }[]
}

const LETTER_ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL']

/** Sizes in order: letters by the usual run, numbers by value. */
function sizeRank(size: string): number {
  const letter = LETTER_ORDER.indexOf(size.toUpperCase())
  if (letter >= 0) return letter
  const n = Number.parseFloat(size)
  return Number.isFinite(n) ? n : 0
}

/** The size to offer first for an exchange: smaller for "Too big", larger for "Too small". */
function suggestedSize(line: ReturnLineOption, reason: string): string | null {
  const sizes = line.exchangeSizes
  if (!sizes.length) return null
  const own = sizeRank(line.size)
  if (reason === 'Too big') return [...sizes].reverse().find((s) => sizeRank(s.size) < own)?.size ?? sizes[0]!.size
  if (reason === 'Too small') return sizes.find((s) => sizeRank(s.size) > own)?.size ?? sizes.at(-1)!.size
  return sizes.length === 1 ? sizes[0]!.size : null
}

function sizeName(line: ReturnLineOption, size: string | null): string {
  return line.exchangeSizes.find((s) => s.size === size)?.label.replace(/^Size /, '') ?? size ?? ''
}

/** "XS (UK 6), M (UK 12) and XL (UK 16)" */
function sizeList(line: ReturnLineOption): string {
  const labels = line.exchangeSizes.map((s) => s.label.replace(/^Size /, ''))
  return labels.length <= 1 ? (labels[0] ?? '') : `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`
}

/** "the Pinafore", "the Pinafore and the Atelier Shirt" */
function names(list: string[]): string {
  const lowered = list.map((n) => `the ${n}`)
  return lowered.length <= 1 ? (lowered[0] ?? '') : `${lowered.slice(0, -1).join(', ')} and ${lowered.at(-1)}`
}

function itemCount(n: number): string {
  return n === 0 ? 'No items' : n === 1 ? '1 item' : `${n} items`
}

export function ReturnRequest(props: ReturnRequestProps) {
  const { lines, refund, pickupDates } = props
  const uid = useId()
  // With one item left to return (the customer followed "Return the Pinafore"), it starts chosen.
  const [chosen, setChosen] = useState<Record<number, Choice>>(() => {
    const returnable = lines.filter((l) => l.available > 0)
    const only = returnable.length === 1 ? returnable[0]! : null
    return only ? { [only.orderLineId]: { quantity: only.available, reason: '', comment: '', resolution: 'refund', exchangeSize: null } } : {}
  })
  const [pickup, setPickup] = useState(pickupDates[0]?.value ?? '')
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({})
  const [noneChosen, setNoneChosen] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [done, setDone] = useState<Done | null>(null)
  const doneRef = useRef<HTMLDivElement>(null)

  // The confirmation takes the focus once it is on screen (and keeps it while the page refreshes).
  const doneNumber = done?.returnNumber
  useEffect(() => {
    if (doneNumber) doneRef.current?.focus()
  }, [doneNumber])

  const open = lines.filter((l) => l.available > 0)
  const rows = done?.rows ?? open.filter((l) => chosen[l.orderLineId]).map((line) => ({ line, choice: chosen[line.orderLineId]! }))
  const refunds = rows.filter((r) => r.choice.resolution === 'refund')
  // What the refund leaves out: the order's delivery and cash on delivery fees (not refunded on a return).
  const kept = [
    props.fees.delivery ? `the ${formatINR(props.fees.delivery)} delivery charge` : null,
    props.fees.cod ? `the ${formatINR(props.fees.cod)} cash on delivery fee` : null,
  ].filter(Boolean)
  const feesKept = kept.length ? `${kept.join(' and ').replace(/^t/, 'T')} ${kept.length > 1 ? 'are' : 'is'} not refunded on a return.` : null
  const exchanges = rows.filter((r) => r.choice.resolution === 'exchange')
  const refundTotal = refunds.reduce((t, r) => t + r.line.unitPrice * r.choice.quantity, 0)
  const pickupLabel = done?.pickup ?? pickupDates.find((d) => d.value === pickup)?.label ?? ''
  const allExchange = rows.length > 0 && exchanges.length === rows.length
  const count = rows.reduce((n, r) => n + r.choice.quantity, 0)
  const pieces = names(rows.map((r) => r.line.shortName))
  const firstCheckbox = `${uid}-line-${open[0]?.orderLineId ?? 0}`

  // Nothing left to return (everything is on its way back or refunded): no form, just where each
  // item has got to. After the last item's pickup is booked the confirmation stays instead.
  if (open.length === 0 && !done) {
    return (
      <div className={styles.nothing}>
        <p className={styles.lead}>Every item in this order has been returned or is already on its way back to us.</p>
        <ul className={styles.items}>
          {lines.map((line) => (
            <li key={line.orderLineId} className={`${styles.item} ${styles.itemDisabled}`}>
              <div className={`${styles.itemRow} ${styles.itemRowPlain}`}>
                <Image
                  src={line.image.src}
                  alt={line.image.alt}
                  width={64}
                  height={80}
                  sizes="64px"
                  quality={75}
                  className={line.image.swatch ? `${styles.itemImage} ${styles.pinked}` : styles.itemImage}
                />
                <div className={styles.itemText}>
                  <span className={styles.itemName}>{line.name}</span>
                  <span className={styles.itemFabric}>{line.fabricLine}</span>
                  <span className={styles.itemMeta}>{lineDetail(line)}</span>
                  {line.note ? (
                    <span className={styles.itemNote}>
                      {line.note.text} {line.note.link ? <Link href={line.note.link.href}>{line.note.link.label}</Link> : null}
                    </span>
                  ) : null}
                </div>
                <span className={`price ${styles.itemPrice}`}>{formatINR(line.unitPrice * line.ordered)}</span>
              </div>
            </li>
          ))}
        </ul>
        <div className={styles.closedActions}>
          <Button href={`/account/orders/${props.orderNumber}`}>Back to order {props.orderNumber}</Button>
          <a href={props.helpHref} className={styles.textLink}>
            Chat with a client advisor on WhatsApp
          </a>
        </div>
      </div>
    )
  }

  function update(id: number, change: Partial<Choice>) {
    setChosen((current) => {
      const before = current[id]
      if (!before) return current
      const next = { ...before, ...change }
      // A new reason suggests the size to exchange for, unless one was picked already.
      if (change.reason !== undefined && next.resolution === 'exchange' && !before.exchangeSize) {
        const line = lines.find((l) => l.orderLineId === id)
        if (line) next.exchangeSize = suggestedSize(line, next.reason)
      }
      return { ...current, [id]: next }
    })
    setLineErrors((errors) => {
      const copy = { ...errors }
      if (change.reason) delete copy[`${id}-reason`]
      if (change.exchangeSize || change.resolution === 'refund') delete copy[`${id}-size`]
      return copy
    })
    setFormError(null)
  }

  function toggle(line: ReturnLineOption, on: boolean) {
    setChosen((current) => {
      const copy = { ...current }
      if (on) copy[line.orderLineId] = { quantity: line.available, reason: '', comment: '', resolution: 'refund', exchangeSize: null }
      else delete copy[line.orderLineId]
      return copy
    })
    if (on) setNoneChosen(false)
    setFormError(null)
  }

  function focusSoon(id: string) {
    requestAnimationFrame(() => {
      const el = document.getElementById(id)
      el?.focus()
      el?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    })
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || done) return
    setFormError(null)
    if (rows.length === 0) {
      setNoneChosen(true)
      focusSoon(firstCheckbox)
      return
    }
    const errors: Record<string, string> = {}
    let first: string | null = null
    for (const { line, choice } of rows) {
      if (!choice.reason) {
        errors[`${line.orderLineId}-reason`] = `Choose a reason for returning the ${line.shortName}.`
        first ??= `${uid}-reason-${line.orderLineId}`
      }
      if (choice.resolution === 'exchange' && !choice.exchangeSize) {
        errors[`${line.orderLineId}-size`] = 'Choose the size you would like instead.'
        first ??= `${uid}-size-${line.orderLineId}`
      }
    }
    setLineErrors(errors)
    if (first) {
      focusSoon(first)
      return
    }

    setPending(true)
    try {
      const result = await requestReturnAction({
        orderNumber: props.orderNumber,
        lines: rows.map(({ line, choice }) => ({
          orderLineId: line.orderLineId,
          quantity: choice.quantity,
          reason: choice.reason,
          comment: choice.comment.trim() || null,
          resolution: choice.resolution,
          exchangeSize: choice.resolution === 'exchange' ? choice.exchangeSize : null,
        })),
        pickupDate: pickup,
        refundTo: 'original',
      })
      if (result.ok) {
        setDone({ returnNumber: result.returnNumber, pickup: result.pickup, rows })
      } else {
        setFormError(result.message)
      }
    } catch {
      setFormError('We could not book the pickup just now. Please try again.')
    } finally {
      setPending(false)
    }
  }

  return (
    <form className={styles.layout} onSubmit={submit} noValidate>
      <fieldset className={styles.main} disabled={Boolean(done)}>
        <legend className="visually-hidden">Your return</legend>

        <section aria-labelledby={`${uid}-h-items`} className={styles.section}>
          <h2 id={`${uid}-h-items`} className={styles.h2}>
            <span className={`${styles.step} num`} aria-hidden="true">
              1
            </span>
            Choose items
          </h2>
          <ul className={styles.items}>
            {lines.map((line) => {
              const choice = chosen[line.orderLineId]
              const nameId = `${uid}-name-${line.orderLineId}`
              const noteId = `${uid}-note-${line.orderLineId}`
              const disabled = line.available === 0
              return (
                <li key={line.orderLineId} className={disabled ? `${styles.item} ${styles.itemDisabled}` : styles.item}>
                  <div className={styles.itemRow}>
                    <span className={styles.check}>
                      <input
                        type="checkbox"
                        id={`${uid}-line-${line.orderLineId}`}
                        className={styles.checkInput}
                        checked={Boolean(choice)}
                        disabled={disabled}
                        onChange={(e) => toggle(line, e.currentTarget.checked)}
                        aria-labelledby={nameId}
                        aria-describedby={disabled ? noteId : noneChosen ? `${uid}-none` : undefined}
                        aria-invalid={noneChosen && !disabled ? true : undefined}
                      />
                      <span className={styles.checkBox} aria-hidden="true">
                        <svg width="14" height="14" viewBox="0 0 14 14">
                          <path d="M2.5 7.2 5.6 10.2 11.5 4" fill="none" stroke="currentColor" strokeWidth="1.8" />
                        </svg>
                      </span>
                    </span>
                    <Image
                      src={line.image.src}
                      alt={line.image.alt}
                      width={64}
                      height={80}
                      sizes="64px"
                      quality={75}
                      className={line.image.swatch ? `${styles.itemImage} ${styles.pinked}` : styles.itemImage}
                    />
                    <div className={styles.itemText}>
                      <label htmlFor={`${uid}-line-${line.orderLineId}`} id={nameId} className={styles.itemName}>
                        {line.name}
                      </label>
                      <span className={styles.itemFabric}>{line.fabricLine}</span>
                      <span className={styles.itemMeta}>{lineDetail(line)}</span>
                      {disabled ? null : (
                        <span className={styles.itemMeta}>
                          Qty <span className="num">{line.available}</span>
                          {line.available < line.ordered ? ` of ${line.ordered} still to return` : null}
                        </span>
                      )}
                      {line.note ? (
                        <span id={noteId} className={styles.itemNote}>
                          {line.note.text} {line.note.link ? <Link href={line.note.link.href}>{line.note.link.label}</Link> : null}
                        </span>
                      ) : null}
                    </div>
                    <span className={`price ${styles.itemPrice}`}>{formatINR(line.unitPrice * Math.max(1, choice?.quantity ?? line.available))}</span>
                  </div>

                  {choice ? (
                    <div className={styles.details}>
                      {line.available > 1 ? (
                        <div className={styles.quantity}>
                          <span className={styles.label} id={`${uid}-qty-${line.orderLineId}`}>
                            How many to return
                          </span>
                          <QuantityStepper
                            value={choice.quantity}
                            min={1}
                            max={line.available}
                            onChange={(quantity) => update(line.orderLineId, { quantity })}
                            label={`Quantity of the ${line.shortName} to return`}
                          />
                        </div>
                      ) : null}
                      <Field id={`${uid}-reason-${line.orderLineId}`} label="Reason for return" error={lineErrors[`${line.orderLineId}-reason`]}>
                        {(p) => (
                          <Select {...p} value={choice.reason} onChange={(e) => update(line.orderLineId, { reason: e.currentTarget.value })}>
                            <option value="" disabled>
                              Choose a reason
                            </option>
                            {props.reasons.map((reason) => (
                              <option key={reason} value={reason}>
                                {reason}
                              </option>
                            ))}
                          </Select>
                        )}
                      </Field>
                      <Field
                        id={`${uid}-comment-${line.orderLineId}`}
                        label="Comments"
                        optional
                        hint="Your notes on fit help our atelier improve the size guide."
                      >
                        {(p) => (
                          <Textarea
                            {...p}
                            rows={3}
                            maxLength={300}
                            value={choice.comment}
                            onChange={(e) => update(line.orderLineId, { comment: e.currentTarget.value })}
                          />
                        )}
                      </Field>
                      <RadioCardGroup legend="Refund or exchange" className={styles.outcome}>
                        <RadioCard
                          name={`${uid}-outcome-${line.orderLineId}`}
                          value="refund"
                          checked={choice.resolution === 'refund'}
                          onChange={() => update(line.orderLineId, { resolution: 'refund' })}
                          title="Refund"
                          description={
                            <>
                              <span className="price">{formatINR(line.unitPrice * choice.quantity)}</span> to {refund.destination}
                            </>
                          }
                        />
                        <RadioCard
                          name={`${uid}-outcome-${line.orderLineId}`}
                          value="exchange"
                          checked={choice.resolution === 'exchange'}
                          onChange={() =>
                            update(line.orderLineId, {
                              resolution: 'exchange',
                              exchangeSize: choice.exchangeSize ?? suggestedSize(line, choice.reason),
                            })
                          }
                          title="Exchange for another size"
                          description={
                            line.exchangeSizes.length === 1
                              ? `Size ${sizeName(line, line.exchangeSizes[0]!.size)} is in stock. We deliver it when we collect the ${line.shortName}.`
                              : `Sizes ${sizeList(line)} are in stock. We deliver the new size when we collect the ${line.shortName}.`
                          }
                          disabled={line.exchangeSizes.length === 0}
                          disabledReason={line.exchangeNote ?? undefined}
                        >
                          {choice.resolution === 'exchange' && line.exchangeSizes.length > 1 ? (
                            <Field id={`${uid}-size-${line.orderLineId}`} label="Size you would like" error={lineErrors[`${line.orderLineId}-size`]}>
                              {(p) => (
                                <Select
                                  {...p}
                                  value={choice.exchangeSize ?? ''}
                                  onChange={(e) => update(line.orderLineId, { exchangeSize: e.currentTarget.value || null })}
                                >
                                  <option value="" disabled>
                                    Choose a size
                                  </option>
                                  {line.exchangeSizes.map((s) => (
                                    <option key={s.size} value={s.size}>
                                      {s.label}
                                    </option>
                                  ))}
                                </Select>
                              )}
                            </Field>
                          ) : null}
                        </RadioCard>
                      </RadioCardGroup>
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        </section>

        <section aria-labelledby={`${uid}-h-pickup`} className={styles.section}>
          <h2 id={`${uid}-h-pickup`} className={styles.h2}>
            <span className={`${styles.step} num`} aria-hidden="true">
              2
            </span>
            Doorstep pickup
          </h2>
          <div className={styles.address}>
            <h3 className={styles.h3}>Pickup address</h3>
            <p className={styles.addressText}>
              {props.address.fullName}
              {props.address.lines.map((line) => (
                <span key={line} className={styles.block}>
                  {line}
                </span>
              ))}
            </p>
            <p className={styles.muted}>
              {props.address.landmark ? `Landmark: ${props.address.landmark}. ` : ''}Mobile <span className="num">{props.address.mobile}</span>.
            </p>
            <p className={styles.muted}>
              To be collected from another address, <a href={props.helpHref}>chat with a client advisor</a>.
            </p>
          </div>

          <fieldset className={styles.dates}>
            <legend className={styles.label}>Pickup date</legend>
            <div className={styles.dateGrid}>
              {pickupDates.map((d) => (
                <label key={d.value} className={styles.date}>
                  <input
                    type="radio"
                    name={`${uid}-pickup`}
                    value={d.value}
                    checked={pickup === d.value}
                    onChange={() => setPickup(d.value)}
                    className={styles.dateInput}
                  />
                  <span className={styles.dateDay}>{d.label}</span>
                  <span className={styles.dateHours}>{props.pickupHours.replace(/^between /, '').replace(' and ', ' to ')}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <p className={styles.packing}>
            <Icon name="parcel" className={styles.packingIcon} />
            <span>
              Pack {rows.length ? pieces : 'each item'} in {rows.length > 1 || count > 1 ? 'their' : 'its'} original bag with the tags attached. The
              courier brings the return label.
            </span>
          </p>
        </section>

        <section aria-labelledby={`${uid}-h-refund`} className={styles.section}>
          <h2 id={`${uid}-h-refund`} className={styles.h2}>
            <span className={`${styles.step} num`} aria-hidden="true">
              3
            </span>
            {allExchange ? 'Your exchange' : 'Refund to'}
          </h2>
          {allExchange ? (
            <p className={styles.panel}>
              The courier hands over{' '}
              {exchanges.map((r, i) => (
                <span key={r.line.orderLineId}>
                  {i > 0 ? ' and ' : ''}size {sizeName(r.line, r.choice.exchangeSize)}
                  {exchanges.length > 1 ? ` of the ${r.line.shortName}` : ''}
                </span>
              ))}{' '}
              when they collect {pieces}, at no charge. If the new size is not right, you can return it within {props.returnDays} days of delivery.
            </p>
          ) : (
            <div className={styles.panel}>
              <p className={styles.panelTitle}>Your original payment method</p>
              <p className={styles.muted}>{refund.detail}</p>
            </div>
          )}
        </section>
      </fieldset>

      <aside aria-label="Your return" className={styles.aside}>
        <section aria-labelledby={`${uid}-h-summary`} className={styles.summary}>
          <div className={styles.summaryHead}>
            <h2 id={`${uid}-h-summary`} className={styles.summaryHeading}>
              Return summary
            </h2>
            <span className={styles.muted}>{itemCount(count)}</span>
          </div>
          {rows.length ? (
            <ul className={styles.summaryLines}>
              {rows.map(({ line, choice }) => (
                <li key={line.orderLineId} className={styles.summaryLine}>
                  <Image
                    src={line.image.src}
                    alt=""
                    width={64}
                    height={80}
                    sizes="64px"
                    quality={75}
                    className={line.image.swatch ? `${styles.itemImage} ${styles.pinked}` : styles.itemImage}
                  />
                  <span className={styles.summaryText}>
                    <span className={styles.summaryName}>{line.name}</span>
                    <span className={styles.summaryFabric}>{line.fabricLine}</span>
                    <span className={styles.small}>{lineDetail(line)}</span>
                    {choice.quantity > 1 ? (
                      <span className={styles.small}>
                        Qty <span className="num">{choice.quantity}</span>
                      </span>
                    ) : null}
                    {choice.reason ? <span className={styles.small}>Reason: {choice.reason}</span> : null}
                    {choice.resolution === 'exchange' && choice.exchangeSize ? (
                      <span className={styles.small}>Exchange for size {sizeName(line, choice.exchangeSize)}</span>
                    ) : null}
                  </span>
                  <span className={`price ${styles.summaryPrice}`}>{formatINR(line.unitPrice * choice.quantity)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.summaryEmpty}>Choose the items you want to return.</p>
          )}
          <div className={styles.perforation} aria-hidden="true" />
          <dl className={styles.totals}>
            <div className={styles.totalRow}>
              <dt>Pickup date</dt>
              <dd>{pickupLabel}</dd>
            </div>
            <div className={styles.totalRow}>
              <dt>Doorstep pickup</dt>
              <dd>Free</dd>
            </div>
            {allExchange ? (
              <div className={`${styles.totalRow} ${styles.grand}`}>
                <dt>Exchange</dt>
                <dd>Free</dd>
              </div>
            ) : (
              <div className={`${styles.totalRow} ${styles.grand}`}>
                <dt>Refund</dt>
                <dd className="price">{formatINR(refundTotal)}</dd>
              </div>
            )}
          </dl>
          {rows.length ? (
            <p className={styles.totalNote}>
              {allExchange
                ? `${exchanges.map((r) => `Size ${sizeName(r.line, r.choice.exchangeSize)}`).join(' and ')}, delivered when we collect ${pieces}`
                : `To ${refund.destination}, ${refund.timing}${exchanges.length ? '. The exchange is free' : ''}`}
            </p>
          ) : null}
          {rows.length && !allExchange && feesKept ? <p className={styles.totalNote}>{feesKept}</p> : null}
        </section>

        {done ? (
          <div ref={doneRef} tabIndex={-1} role="status" className={styles.done}>
            <span className={styles.doneTitle}>Pickup requested</span>
            <span>
              Return {done.returnNumber}. A {props.carrier} courier collects {pieces} on {done.pickup}, {props.pickupHours}. We have sent the details
              by SMS to <span className="num">{props.contact.mobile}</span>
              {props.contact.email ? ` and by email to ${props.contact.email}` : ''}.
            </span>
            <Link href={`/account/orders/${props.orderNumber}`} className={styles.doneLink}>
              Track your return
            </Link>
          </div>
        ) : (
          <>
            <Button type="submit" size="lg" fullWidth loading={pending} loadingLabel="Requesting pickup" className={styles.submit}>
              Request pickup
            </Button>
            {noneChosen ? (
              <p id={`${uid}-none`} role="alert" className={styles.error}>
                <Icon name="alert" size={16} />
                {open.length === 1 ? 'Please select the item you want to return.' : 'Please select the items you want to return.'}
              </p>
            ) : null}
            {formError ? (
              <p role="alert" className={styles.error}>
                <Icon name="alert" size={16} />
                {formError}
              </p>
            ) : null}
          </>
        )}

        <section aria-labelledby={`${uid}-h-next`} className={styles.next}>
          <h2 id={`${uid}-h-next`} className={styles.summaryHeading}>
            What happens next
          </h2>
          <ol className={styles.nextList}>
            <li>
              <span className="num" aria-hidden="true">
                1
              </span>
              <span>We confirm the pickup by SMS and by email.</span>
            </li>
            <li>
              <span className="num" aria-hidden="true">
                2
              </span>
              <span>
                A {props.carrier} courier collects the parcel on {pickupLabel}, {props.pickupHours}, and checks the tags at your door.
              </span>
            </li>
            <li>
              <span className="num" aria-hidden="true">
                3
              </span>
              <span>
                {allExchange
                  ? `The courier hands over the new ${exchanges.length > 1 ? 'sizes' : 'size'} at the same visit.`
                  : `Once the ${count > 1 ? 'items reach' : 'item reaches'} us, we check ${count > 1 ? 'them' : 'it'} within ${props.checkDays} working days and issue your refund.`}
              </span>
            </li>
          </ol>
        </section>
        <p className={styles.policy}>
          Free returns within {props.returnDays} days, with doorstep pickup. <Link href="/help/returns">Read our returns policy</Link> or{' '}
          <a href={props.helpHref}>chat with a client advisor on WhatsApp</a>.
        </p>
      </aside>
    </form>
  )
}
