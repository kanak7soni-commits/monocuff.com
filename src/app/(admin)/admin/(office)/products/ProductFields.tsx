'use client'

import { useState } from 'react'
import { CARE_SYMBOLS, careContradictions, type CareSymbolKey } from '@/lib/admin-products'
import type { SizeSystem } from '@/lib/sizes'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Notice } from '@/ui/Notice'
import { Select } from '@/ui/Select'
import { TextInput } from '@/ui/TextInput'
import styles from './details.module.css'

/*
 * Fields shared by a product's details, a new product and a category's settings for new products
 * (Catalogue, Categories). Each is named as `detailsFromForm` reads it.
 */

export interface SizeSystemOption {
  value: SizeSystem
  label: string
}

/** The size system: the shop's own, and each size chart the owner has added (`sizeSystemOptions`). One since removed is kept until another is chosen. */
export function SizeSystemField({ id, value, options, error, onChange, hint }: { id: string; value: SizeSystem; options: readonly SizeSystemOption[]; error?: string; onChange: (next: SizeSystem) => void; hint?: string }) {
  return (
    <Field id={`${id}-sizeSystem`} label="Size system" hint={hint} error={error}>
      {(f) => (
        <Select {...f} name="sizeSystem" value={value} onChange={(event) => onChange(event.currentTarget.value as SizeSystem)}>
          {options.some((s) => s.value === value) ? null : <option value={value}>A size chart that has been removed</option>}
          {options.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </Select>
      )}
    </Field>
  )
}

/** GST: the clothing rate, or a fixed one with its percentage. */
export function GstFields({ id, kind, rate, errors }: { id: string; kind: 'apparel' | 'fixed'; rate: string; errors: Record<string, string> }) {
  const [gstKind, setGstKind] = useState(kind)
  return (
    <>
      <Field
        id={`${id}-gstKind`}
        label="GST"
        hint={gstKind === 'apparel' ? 'By the price of the item before tax. The rates are set in Settings, Contact and legal.' : undefined}
        error={errors.gstKind}
      >
        {(f) => (
          <Select {...f} name="gstKind" value={gstKind} onChange={(event) => setGstKind(event.currentTarget.value as 'apparel' | 'fixed')}>
            <option value="apparel">Clothing rate</option>
            <option value="fixed">Fixed rate</option>
          </Select>
        )}
      </Field>
      {gstKind === 'fixed' ? (
        <Field id={`${id}-gstRate`} label="GST rate (%)" hint="For example 18." error={errors.gstRate}>
          {(f) => <TextInput {...f} name="gstRate" defaultValue={rate} inputMode="numeric" maxLength={2} autoComplete="off" className={styles.short} />}
        </Field>
      ) : null}
    </>
  )
}

/** The care symbols, each with its wording once it is chosen, and a note on those that contradict each other. */
export function CareFields({ id, initial, errors }: { id: string; initial: readonly { symbol: CareSymbolKey; label: string }[]; errors: Record<string, string> }) {
  const [care, setCare] = useState<Record<string, boolean>>(() => Object.fromEntries(initial.map((c) => [c.symbol, true])))
  const contradictions = careContradictions(CARE_SYMBOLS.map((c) => c.symbol).filter((symbol) => care[symbol]))
  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>Care instructions</legend>
      <p className={styles.hint}>Choose the care symbols that apply and edit the wording if needed.</p>
      <ul className={styles.careList}>
        {CARE_SYMBOLS.map((symbol) => {
          const saved = initial.find((c) => c.symbol === symbol.symbol)
          const error = errors[`careLabel.${symbol.symbol}`]
          return (
            <li key={symbol.symbol} className={styles.careRow}>
              <Checkbox
                name={`care.${symbol.symbol}`}
                label={symbol.label}
                checked={Boolean(care[symbol.symbol])}
                onChange={(event) => {
                  const on = event.target.checked
                  setCare((now) => ({ ...now, [symbol.symbol]: on }))
                }}
              />
              {care[symbol.symbol] ? (
                <Field id={`${id}-care-${symbol.symbol}`} label={<span className="visually-hidden">Instruction for {symbol.label}</span>} error={error}>
                  {(f) => <TextInput {...f} name={`careLabel.${symbol.symbol}`} defaultValue={saved?.label ?? symbol.label} maxLength={80} autoComplete="off" />}
                </Field>
              ) : null}
            </li>
          )
        })}
      </ul>
      {/* Always there, so that a note is announced as it appears. */}
      <div aria-live="polite">
        {contradictions.length ? (
          <Notice tone="info" className={styles.careNote}>
            {contradictions.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </Notice>
        ) : null}
      </div>
    </fieldset>
  )
}
