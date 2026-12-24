'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { enterCodeAction, removeCodeAction } from '@/app/actions/bag'
import type { CodeOutcome, ShownCode } from '@/lib/discounts'
import type { CartView } from '@/server/cart'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { oldPage } from '@/ui/old-page'
import { ShopForm } from '@/ui/ShopForm'
import { sayAloud } from '@/ui/say-aloud'
import { sentFrom } from '@/ui/still-there'
import { TextInput } from '@/ui/TextInput'
import { Typeset } from '@/ui/Typeset'
import { useSending } from '@/ui/useSending'
import { useWhenHidden } from '@/ui/useWhenHidden'
import styles from './DiscountCode.module.css'

const FAILED = 'Something went wrong. Please try again.'

/**
 * The discount code in the bag, its drawer and checkout (STITCHFORD.md §6): "Add a discount code"
 * opens a field; a code the bag holds is shown with what became of it (applied, with its conditions, or
 * why it takes nothing off yet) and Remove. Under it, the codes the shop shows that suit the bag
 * (`codes`), each with its conditions and Apply. `onCart` takes the bag an action returns; where the
 * page draws the bag itself (checkout), the action's refresh is enough. Focus follows what changed, unless
 * the customer has gone on meanwhile, to their address say: they hear what became of the code instead.
 */
export function DiscountCode({ id, code, codes = [], onCart }: { id: string; code: CodeOutcome | null; codes?: readonly ShownCode[]; onCart?: (cart: CartView) => void }) {
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, startSending] = useSending()
  const [focus, setFocus] = useState<'input' | 'code' | 'add' | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const there = useRef<() => boolean>(() => true)

  useEffect(() => {
    if (!focus) return
    const target = root.current?.querySelector<HTMLElement>(`[data-focus="${focus}"]`)
    if (!target) return
    if (there.current()) target.focus()
    else if (focus === 'code') sayAloud(target.textContent)
    // Unless a press has asked for another place since.
    setFocus((wanted) => (wanted === focus ? null : wanted))
  }, [focus, code, open])

  // A code tried and refused is forgotten with the visit.
  useWhenHidden(() => {
    setOpen(false)
    setTyped('')
    setError(null)
  })

  function apply(event: FormEvent) {
    event.preventDefault()
    enter(typed, true)
  }

  /** Keeps a code with the bag: one typed, or one of those listed. */
  function enter(entered: string, fromField: boolean) {
    if (pending) return
    setError(null)
    there.current = sentFrom(root.current)
    startSending(async () => {
      try {
        const result = await enterCodeAction(entered)
        if (!result.ok) {
          setError(result.message)
          if (fromField) setFocus('input')
          return
        }
        setTyped('')
        setOpen(false)
        setFocus('code')
        onCart?.(result.cart)
      } catch (error) {
        setError(oldPage(error) ?? FAILED)
      }
    })
  }

  function remove() {
    if (pending) return
    setError(null)
    there.current = sentFrom(root.current)
    startSending(async () => {
      try {
        const result = await removeCodeAction()
        if (!result.ok) {
          setError(result.message)
          return
        }
        setFocus('add')
        onCart?.(result.cart)
      } catch (error) {
        setError(oldPage(error) ?? FAILED)
      }
    })
  }

  return (
    <div ref={root} className={styles.discount} aria-busy={pending || undefined}>
      {code ? (
        <div className={styles.entered}>
          <p tabIndex={-1} data-focus="code" className={styles.code}>
            <Icon name={code.applied ? 'check-circle' : 'info'} size={16} strokeWidth={1.4} className={code.applied ? styles.applied : undefined} />
            <span>
              <span className={styles.name} translate="no">
                {code.code}
              </span>
              {code.applied ? ' applied' : null}
              {code.message ? (
                <span className={styles.message}>
                  <Typeset text={code.message} />
                </span>
              ) : null}
            </span>
          </p>
          <button type="button" className={styles.textButton} aria-label={`Remove code ${code.code}`} aria-disabled={pending || undefined} onClick={remove}>
            Remove
          </button>
        </div>
      ) : open ? (
        <ShopForm noValidate onSubmit={apply}>
          <Field id={`${id}-code`} label="Discount code" error={error ?? undefined}>
            {(control) => (
              <span className={styles.row}>
                <TextInput
                  {...control}
                  data-focus="input"
                  value={typed}
                  maxLength={40}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  enterKeyHint="done"
                  className={styles.input}
                  onChange={(event) => {
                    setTyped(event.target.value)
                    setError(null)
                  }}
                />
                <Button type="submit" variant="secondary" loading={pending} loadingLabel="Applying" className={styles.apply}>
                  Apply
                </Button>
              </span>
            )}
          </Field>
        </ShopForm>
      ) : (
        <button
          type="button"
          data-focus="add"
          className={styles.textButton}
          onClick={() => {
            setOpen(true)
            there.current = sentFrom(root.current)
            setFocus('input')
          }}
        >
          Add a discount code
        </button>
      )}
      {codes.length ? (
        <ul className={styles.codes} aria-label="Discount codes for this order">
          {codes.map((shown) => (
            <li key={shown.code} className={styles.entered}>
              <p className={styles.code}>
                <span>
                  <span className={styles.name} translate="no">
                    {shown.code}
                  </span>
                  <span className={styles.message}>
                    <Typeset text={shown.label} />
                  </span>
                  {shown.conditions ? <span className={styles.message}>{shown.conditions}</span> : null}
                </span>
              </p>
              <button type="button" className={styles.textButton} aria-label={`Apply code ${shown.code}`} aria-disabled={pending || undefined} onClick={() => enter(shown.code, false)}>
                Apply
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {error && !(open && !code) ? (
        <p role="alert" className={styles.error}>
          <Icon name="alert" size={16} strokeWidth={1.4} />
          {error}
        </p>
      ) : null}
    </div>
  )
}
