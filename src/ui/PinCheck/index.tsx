'use client'

import { useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import { checkPinAction, type PinCheckResult } from '@/app/actions/checkout'
import { addDays, formatWeekdayDate, hourLabel } from '@/lib/dates'
import { expressChargePhrase, expressDeliveryLine, freeDeliveryLine, remoteDeliveryLine, standardDeliveryLine, type PinCheckDelivery } from '@/lib/product-display'
import { store } from '@/theme/store'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Skeleton } from '@/ui/Skeleton'
import { TextInput } from '@/ui/TextInput'
import { Typeset } from '@/ui/Typeset'
import styles from './PinCheck.module.css'

/** Where the shopper's PIN code is remembered, so checkout can fill it in. */
export const PIN_STORAGE_KEY = store.storageKeys.pin

const PIN_PATTERN = /^[1-9]\d{5}$/
const FORMAT_ERROR = 'Enter a 6-digit PIN code, for example 400050.'

/** The remembered PIN code, or null (also when storage is blocked). */
export function readRememberedPin(): string | null {
  try {
    const value = window.localStorage.getItem(PIN_STORAGE_KEY)
    return value && PIN_PATTERN.test(value) ? value : null
  } catch {
    return null
  }
}

function rememberPin(pin: string) {
  try {
    window.localStorage.setItem(PIN_STORAGE_KEY, pin)
  } catch {
    // Private browsing or blocked storage: the check still works for this page.
  }
}

/** The express sentence for a result, with the store's cut-off hour while it has not passed. */
function expressText(result: PinCheckResult, now: Date, cutoffHour: number, freeFrom: number | null): string {
  const { express } = result
  return expressDeliveryLine(express ? { arrives: express.arrives, fee: expressChargePhrase({ expressFee: express.fee, expressFreeFrom: freeFrom }) } : null, {
    tomorrow: formatWeekdayDate(addDays(now, 1)),
    beforeCutoff: Boolean(express?.sameDay),
    cutoff: hourLabel(cutoffHour),
  })
}

export type { PinCheckDelivery }

export interface PinCheckProps {
  /** A PIN code known for this shopper (a saved address). Otherwise the remembered one is used. */
  initialPin?: string | null
  /** The store's delivery now, from its server parent (`getSettings()`). */
  delivery: PinCheckDelivery
  className?: string
}

type Phase = 'starting' | 'showing' | 'editing'

function subscribeStorage(onChange: () => void) {
  window.addEventListener('storage', onChange)
  return () => window.removeEventListener('storage', onChange)
}

/**
 * The delivery check on the product page: "Delivering to 400050, Mumbai" with Change, the dated
 * promise, and then whether express is offered (while it is switched on) or the free-delivery
 * rule. The PIN code is checked with `checkPinAction` and remembered in this browser (localStorage,
 * under store.storageKeys.pin) so checkout can fill it in.
 */
export function PinCheck({ initialPin, delivery, className }: PinCheckProps) {
  const id = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const changeRef = useRef<HTMLButtonElement>(null)
  // undefined until the browser has been asked (the server cannot know), then the PIN or null.
  const remembered = useSyncExternalStore(subscribeStorage, readRememberedPin, () => undefined)
  const startPin = initialPin && PIN_PATTERN.test(initialPin) ? initialPin : remembered
  const [result, setResult] = useState<PinCheckResult | null>(null)
  const [lookupFailed, setLookupFailed] = useState(false)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const [spoken, setSpoken] = useState('')
  /** Where focus goes after the next render, when the control that had it has gone. */
  const focusNext = useRef<'input' | 'change' | null>(null)
  /**
   * The promise's last line: the fee at a remote PIN code that has its own; else express while it is
   * switched on; otherwise, and while the shop gives no dates, what makes delivery free.
   */
  const lastLine = (found: PinCheckResult) => {
    if (found.remote && delivery.remoteFee !== null) return remoteDeliveryLine({ ...delivery, remoteFee: delivery.remoteFee })
    return delivery.express && found.standardArrives ? expressText(found, new Date(), delivery.express.cutoffHour, delivery.express.freeFrom) : freeDeliveryLine(delivery)
  }

  const phase: Phase =
    editing || (!result && (startPin === null || lookupFailed)) ? 'editing' : result ? 'showing' : 'starting'

  useEffect(() => {
    if (!startPin || result) return
    let cancelled = false
    checkPinAction(startPin)
      .then((found) => {
        if (cancelled) return
        if (found.ok) setResult(found)
        else setLookupFailed(true)
      })
      .catch(() => {
        if (!cancelled) setLookupFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [startPin, result])

  useEffect(() => {
    if (focusNext.current === 'input') inputRef.current?.focus()
    if (focusNext.current === 'change') changeRef.current?.focus()
    focusNext.current = null
  })

  async function check() {
    if (busy) return
    const pin = draft
    if (!PIN_PATTERN.test(pin)) {
      setError(FORMAT_ERROR)
      inputRef.current?.focus()
      return
    }
    setBusy(true)
    setError(undefined)
    try {
      const found = await checkPinAction(pin)
      if (!found.ok) {
        setError(found.message ?? FORMAT_ERROR)
        inputRef.current?.focus()
        return
      }
      rememberPin(found.pin)
      setResult(found)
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
    } catch {
      setError('We could not check this PIN code. Please try again.')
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
    <div className={className ? `${styles.check} ${className}` : styles.check}>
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
                  // Digits only, the first six: a pasted "400 050" still reads as 400050.
                  value={draft}
                  onChange={(event) => setDraft(event.target.value.replace(/\D/g, '').slice(0, 6))}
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
