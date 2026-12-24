'use client'

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { checkPinAction, type PinCheckResult } from '@/app/actions/checkout'
import { addDays, formatWeekdayDate, hourLabel } from '@/lib/dates'
import { isPinCode, pinCodeTyped } from '@/lib/pin-code'
import { expressChargePhrase, expressDeliveryLine, freeDeliveryLine, remoteDeliveryLine, standardDeliveryLine, type PinCheckDelivery } from '@/lib/product-display'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { oldPage } from '@/ui/old-page'
import { useTypedEarly } from '@/ui/ShopForm/useTypedEarly'
import { stillIn } from '@/ui/still-there'
import { Skeleton } from '@/ui/Skeleton'
import { TextInput } from '@/ui/TextInput'
import { Typeset } from '@/ui/Typeset'
import { rememberPin, useDeliveryPin } from './remembered'
import styles from './PinCheck.module.css'

const FORMAT_ERROR = 'Enter a 6-digit PIN code, for example 400050.'

/** The express sentence for a result, with the store's cut-off hour while it has not passed. */
function expressText(result: PinCheckResult, now: Date, cutoffHour: number, freeFrom: number | null): string {
  const { express } = result
  return expressDeliveryLine(express ? { arrives: express.arrives, fee: express.fee === 0 ? null : expressChargePhrase({ expressFee: express.fee, expressFreeFrom: freeFrom }) } : null, {
    tomorrow: formatWeekdayDate(addDays(now, 1)),
    beforeCutoff: Boolean(express?.sameDay),
    cutoff: hourLabel(cutoffHour),
  })
}

export type { PinCheckDelivery }

export interface PinCheckProps {
  /** The PIN code of a signed-in customer's saved address, used until one is checked in this browser. */
  savedPin?: string | null
  /** The store's delivery now, from its server parent (`getSettings()`). */
  delivery: PinCheckDelivery
  className?: string
}

type Phase = 'starting' | 'showing' | 'editing'

/**
 * The delivery check on the product page: "Delivering to 400050, Mumbai" with Change, the dated
 * promise, and then whether express is offered (while it is switched on) or the free-delivery
 * rule. The PIN code is checked with `checkPinAction` and remembered in this browser (./remembered.ts),
 * so every product page, the bag and checkout go by it.
 */
export function PinCheck({ savedPin, delivery, className }: PinCheckProps) {
  const id = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const changeRef = useRef<HTMLButtonElement>(null)
  const pin = useDeliveryPin(savedPin)
  /** What the last PIN code looked up gave: null when it could not be. */
  const [lookup, setLookup] = useState<{ pin: string; result: PinCheckResult | null } | null>(null)
  // Shown only while it is of the PIN code in use: another may have been checked since, in another tab.
  const current = lookup?.pin === pin ? lookup : null
  const result = current?.result ?? null
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const [spoken, setSpoken] = useState('')
  const root = useRef<HTMLDivElement>(null)
  useTypedEarly(id)
  /** Where focus goes after the next render, when the control that had it has gone; not from a size or a quantity the customer is choosing by then. */
  const focusNext = useRef<'input' | 'change' | null>(null)
  /**
   * The promise's last line: the fee at a remote PIN code that has its own; else express while it is
   * switched on; otherwise, and while the shop gives no dates, what makes delivery free.
   */
  const lastLine = (found: PinCheckResult) => {
    if (found.remote && delivery.remoteFee !== null) return remoteDeliveryLine({ ...delivery, remoteFee: delivery.remoteFee })
    return delivery.express && found.standardArrives ? expressText(found, new Date(), delivery.express.cutoffHour, delivery.express.freeFrom) : freeDeliveryLine(delivery)
  }

  const phase: Phase = editing || pin === null || current?.result === null ? 'editing' : result ? 'showing' : 'starting'

  useEffect(() => {
    if (!pin || lookup?.pin === pin) return
    let cancelled = false
    checkPinAction(pin).then(
      (found) => {
        if (!cancelled) setLookup({ pin, result: found.ok ? found : null })
      },
      () => {
        if (!cancelled) setLookup({ pin, result: null })
      },
    )
    return () => {
      cancelled = true
    }
  }, [pin, lookup])

  useEffect(() => {
    const next = focusNext.current
    focusNext.current = null
    if (next && stillIn(root.current)) (next === 'input' ? inputRef : changeRef).current?.focus()
  })

  async function check() {
    if (busy) return
    if (!isPinCode(draft)) {
      setError(FORMAT_ERROR)
      inputRef.current?.focus()
      return
    }
    setBusy(true)
    setError(undefined)
    try {
      const found = await checkPinAction(draft)
      if (!found.ok) {
        setError(found.message ?? FORMAT_ERROR)
        if (stillIn(root.current)) inputRef.current?.focus()
        return
      }
      rememberPin(found.pin)
      setLookup({ pin: found.pin, result: found })
      setEditing(false)
      focusNext.current = 'change'
      setSpoken(
        found.notServed ? `${place(found)}. ${found.notServed}` : [
          `Delivering to ${place(found)}.`,
          found.standardArrives ? standardDeliveryLine(found.standardArrives) : '',
          lastLine(found),
        ]
          .filter(Boolean)
          .join(' '),
      )
    } catch (error) {
      setError(oldPage(error) ?? 'We could not check this PIN code. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  function edit() {
    setDraft('')
    setError(undefined)
    setEditing(true)
    focusNext.current = 'input'
  }

  function cancel() {
    setError(undefined)
    setEditing(false)
    focusNext.current = 'change'
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault()
      void check()
    }
    if (event.key === 'Escape' && result) {
      event.preventDefault()
      cancel()
    }
  }

  return (
    <div ref={root} id={id} className={className ? `${styles.check} ${className}` : styles.check}>
      <Icon name="parcel" size={20} className={styles.icon} />
      <div className={styles.body} aria-busy={phase === 'starting' || undefined}>
        {phase === 'starting' ? (
          // The three lines of the promise it becomes ("Delivering to…", "Arrives…", express or free delivery), at
          // their height, so nothing below moves when a remembered or saved PIN code is checked.
          <span className={styles.loading}>
            <Skeleton width="62%" height={14} />
            <Skeleton width="78%" height={14} />
            <Skeleton width="86%" height={14} />
          </span>
        ) : null}

        {phase === 'showing' && result ? (
          <div className={styles.head}>
            <span>
              {result.notServed ? 'PIN code' : 'Delivering to'} <b className={styles.place}>{place(result)}</b>
            </span>
            <button ref={changeRef} type="button" className={styles.change} onClick={edit}>
              Change<span className="visually-hidden"> the PIN code</span>
            </button>
          </div>
        ) : null}

        {phase === 'editing' ? (
          <Field id={`${id}-pin`} label="PIN code" error={error} className={styles.field}>
            {(control) => (
              <div className={styles.inline}>
                <TextInput
                  {...control}
                  ref={inputRef}
                  inputMode="numeric"
                  autoComplete="postal-code"
                  value={draft}
                  onChange={(event) => setDraft(pinCodeTyped(event.target.value))}
                  onKeyDown={onKeyDown}
                  className={`${styles.input} num`}
                />
                <Button variant="secondary" loading={busy} loadingLabel="Checking" onClick={() => void check()} className={styles.button}>
                  Check
                </Button>
                {result ? (
                  <button type="button" className={styles.cancel} onClick={cancel}>
                    Cancel
                  </button>
                ) : null}
              </div>
            )}
          </Field>
        ) : null}

        {result?.notServed && phase !== 'starting' ? (
          <span>
            <Typeset text={result.notServed} />
          </span>
        ) : result && phase !== 'starting' ? (
          <>
            {result.standardArrives ? <span>{standardDeliveryLine(result.standardArrives)}</span> : null}
            <span className={styles.muted}>{lastLine(result)}</span>
          </>
        ) : null}

        {!result && phase === 'editing' ? (
          <span className={styles.muted}>
            {freeDeliveryLine(delivery)}
            {delivery.express ? ` Next-day express delivery is available in ${delivery.express.cities}.` : null}
          </span>
        ) : null}
      </div>
      <span role="status" className="visually-hidden">
        {spoken}
      </span>
    </div>
  )
}

function place(result: PinCheckResult): string {
  return result.city ? `${result.pin}, ${result.city}` : result.pin
}
