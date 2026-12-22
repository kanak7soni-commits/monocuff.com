'use client'

import { useState } from 'react'
import { CARE_SYMBOLS, SIZE_SYSTEMS, type CareSymbolKey } from '@/lib/admin-products'
import type { SizeSystem } from '@/lib/sizes'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { TextInput } from '@/ui/TextInput'
import styles from './details.module.css'

/*
 * Fields shared by a product's details, a new product and a category's settings for new products
 * (Catalogue, Categories). Each is named as `detailsFromForm` reads it.
 */

export function SizeSystemField({ id, value, error, onChange, hint }: { id: string; value: SizeSystem; error?: string; onChange: (next: SizeSystem) => void; hint?: string }) {
  return (
    <Field id={`${id}-sizeSystem`} label="Size system" hint={hint} error={error}>
      {(f) => (
        <Select {...f} name="sizeSystem" value={value} onChange={(event) => onChange(event.currentTarget.value as SizeSystem)}>
          {SIZE_SYSTEMS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </Select>
      )}
    </Field>
  )
}

/** The care symbols, each with its wording once it is chosen. */
export function CareFields({ id, initial, errors }: { id: string; initial: readonly { symbol: CareSymbolKey; label: string }[]; errors: Record<string, string> }) {
  const [care, setCare] = useState<Record<string, boolean>>(() => Object.fromEntries(initial.map((c) => [c.symbol, true])))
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
                onChange={(event) => setCare((now) => ({ ...now, [symbol.symbol]: event.currentTarget.checked }))}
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
    </fieldset>
  )
}
