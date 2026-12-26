'use client'

import { useId, useState } from 'react'
import { adjustProductStockAction } from '@/app/actions/admin/stock'
import { ADJUST_REASONS, MAX_STOCK, stockDelta, type AdjustReason } from '@/lib/admin-products'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { LeaveGuard } from '@/ui/admin/DraftBar'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { Chip } from '@/ui/admin/StatusChip'
import { useCountedAt } from '@/ui/admin/StockAdjust/useCountedAt'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import styles from './stock.module.css'

interface StockSize {
  variantId: number
  size: string
  stock: number
  /** Pieces sold and still on the shelf: a count finds them, and they are not for sale. */
  toPack: number
  hidden: boolean
}

export interface ProductStockFormProps {
  slug: string
  colours: { id: number; name: string; hidden: boolean; sizes: StockSize[] }[]
}

const number = (n: number) => n.toLocaleString('en-IN')
/** The size a field of quantities is about: "quantity.31" → 31. */
const sizeOf = (field: string) => Number(/^quantity\.(\d+)$/.exec(field)?.[1]) || null

/**
 * The stock of a whole product: a row of sizes for each colour, one reason, one note, one save.
 * Under each box is the stock now and, once a quantity is typed, what it becomes.
 */
export function ProductStockForm({ slug, colours }: ProductStockFormProps) {
  const id = useId()
  const [reason, setReason] = useState<AdjustReason>('received')
  const [typed, setTyped] = useState<Record<number, string>>({})
  const [note, setNote] = useState('')
  const counted = useCountedAt()
  const form = useAdminForm(counted.judged(adjustProductStockAction, sizeOf), {
    onSuccess: (result) => {
      setTyped({})
      setNote('')
      if (result.message) toast({ message: result.message })
    },
  })
  const chosen = ADJUST_REASONS.find((r) => r.value === reason) ?? ADJUST_REASONS[0]
  const changed = Object.values(typed).filter((v) => v.trim()).length

  function under({ variantId, stock, toPack }: StockSize): string {
    const now = `${number(stock)} in stock`
    const quantity = typed[variantId]?.trim() ?? ''
    const sold = reason === 'count' && toPack ? `, ${number(toPack)} sold and not yet packed` : ''
    if (!/^\d{1,4}$/.test(quantity)) return now + sold
    const after = stock + stockDelta(reason, Number(quantity), stock, toPack)
    return after < 0 ? `Only ${now}` : `${number(stock)} to ${number(after)}${sold}`
  }

  return (
    <>
      <OfficeForm onSubmit={form.onSubmit} noValidate aria-label="Update stock" className={styles.form}>
        <input type="hidden" name="product" value={slug} />
        <div className={styles.why}>
          <Field id={`${id}-reason`} label="Reason" hint={chosen.hint} error={form.errors.reason}>
            {(f) => (
              <Select {...f} name="reason" value={reason} onChange={(event) => setReason(event.currentTarget.value as AdjustReason)} disabled={form.pending}>
                {ADJUST_REASONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field id={`${id}-note`} label="Note" optional hint="For example a delivery note number. Saved with the change to each size." error={form.errors.note}>
            {(f) => <TextInput {...f} name="note" value={note} onChange={(event) => setNote(event.currentTarget.value)} maxLength={300} autoComplete="off" disabled={form.pending} />}
          </Field>
        </div>
        {colours.map((colour) => (
          <fieldset key={colour.id} className={styles.colour}>
            <legend>
              {colour.name}
              {colour.hidden ? <Chip tone="neutral">Hidden</Chip> : null}
            </legend>
            <div className={styles.sizes}>
              {colour.sizes.map((size) => (
                <div key={size.variantId}>
                  <input type="hidden" name={`expected.${size.variantId}`} value={counted.at(size.variantId, size).stock} />
                  <input type="hidden" name={`toPack.${size.variantId}`} value={counted.at(size.variantId, size).toPack} />
                  <Field
                    id={`${id}-${size.variantId}`}
                    label={size.hidden ? `${size.size} (hidden)` : size.size}
                    hint={form.errors[`quantity.${size.variantId}`] ? undefined : under(size)}
                    error={form.errors[`quantity.${size.variantId}`]}
                  >
                    {(f) => (
                      <TextInput
                        {...f}
                        name={`quantity.${size.variantId}`}
                        aria-label={`${chosen.quantityLabel}: ${colour.name}, size ${size.size}`}
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={String(MAX_STOCK).length}
                        value={typed[size.variantId] ?? ''}
                        onChange={(event) => {
                          const { value } = event.currentTarget
                          setTyped((all) => ({ ...all, [size.variantId]: value }))
                          counted.type(size.variantId, size)
                        }}
                        disabled={form.pending}
                        className="num"
                      />
                    )}
                  </Field>
                </div>
              ))}
            </div>
          </fieldset>
        ))}
        <div className={styles.save}>
          <FormAlert form={form} />
          <Button type="submit" size="lg" loading={form.pending} loadingLabel="Saving stock">
            {changed ? `Save ${changed === 1 ? '1 size' : `${changed} sizes`}` : 'Save stock'}
          </Button>
        </div>
      </OfficeForm>
      <LeaveGuard active={changed > 0} />
    </>
  )
}
