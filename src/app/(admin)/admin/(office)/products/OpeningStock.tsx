'use client'

import { MAX_STOCK } from '@/lib/admin-products'
import { Field } from '@/ui/Field'
import { TextInput } from '@/ui/TextInput'
import styles from './details.module.css'

/**
 * What is in stock as sizes are added: one small box for each (`stock.<key>`: the size for a new
 * colour, the colour's id for a new size). Blank is none. Saved with them, as received.
 */
export function OpeningStock({ id, items, errors, disabled }: { id: string; items: readonly { key: string; label: string }[]; errors: Record<string, string>; disabled?: boolean }) {
  if (!items.length) return null
  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>In stock now</legend>
      <p className={styles.hint}>Optional. Leave blank for none.</p>
      <div className={styles.openingStock}>
        {items.map(({ key, label }) => (
          <Field key={key} id={`${id}-stock-${key}`} label={label} error={errors[`stock.${key}`]}>
            {(f) => <TextInput {...f} name={`stock.${key}`} inputMode="numeric" autoComplete="off" maxLength={String(MAX_STOCK).length} disabled={disabled} className="num" />}
          </Field>
        ))}
      </div>
    </fieldset>
  )
}
