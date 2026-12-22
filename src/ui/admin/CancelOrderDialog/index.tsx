'use client'

import { useId, useState, type ReactNode } from 'react'
import type { CancelReason } from '@/lib/admin-orders'
import type { ConfirmAction } from '@/ui/admin/ConfirmDialog'
import { FormDialog } from '@/ui/admin/FormDialog'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { Textarea } from '@/ui/Textarea'
import styles from './CancelOrderDialog.module.css'

export interface CancelOrderDialogProps {
  number: string
  /** The order's items: "The Oxford Shirt in White, size M". */
  lines: readonly { id: number; title: string; quantity: number }[]
  /** The items as the page shows them (itemsSeen): one added since would be left out of stock. */
  seen: string
  /** The reasons offered, the likeliest first (cancelReasonsFor). */
  reasons: readonly { value: CancelReason; label: string }[]
  action: ConfirmAction
  /** What will happen: the refund and the message to the customer. */
  children: ReactNode
}

/**
 * Cancel an order: the reason, which of its items return to stock, and a note for staff. Every item
 * is ticked until the reason is that an item is unavailable: then none is, so that a missing or
 * damaged item is not sold again, and staff tick those that are on the shelf. The form sends
 * `lines` ("12,13") and `restock-12` for each one ticked.
 */
export function CancelOrderDialog({ number, lines, seen, reasons, action, children }: CancelOrderDialogProps) {
  const id = useId()
  return (
    <FormDialog
      title={`Cancel order ${number}?`}
      confirmLabel={`Cancel order ${number}`}
      pendingLabel="Cancelling order"
      cancelLabel="Keep order"
      trigger={{ label: 'Cancel order', variant: 'secondary' }}
      hidden={{ number, seen, lines: lines.map((l) => l.id).join(',') }}
      action={action}
      fieldNames={['reason', 'note']}
      intro={children}
    >
      {({ errors, pending }) => <Fields id={id} lines={lines} reasons={reasons} errors={errors} pending={pending} />}
    </FormDialog>
  )
}

function Fields({ id, lines, reasons, errors, pending }: { id: string; lines: CancelOrderDialogProps['lines']; reasons: CancelOrderDialogProps['reasons']; errors: Record<string, string>; pending: boolean }) {
  const [reason, setReason] = useState<string>(reasons[0]!.value)
  const [ticked, setTicked] = useState<ReadonlySet<number>>(() => new Set(lines.map((l) => l.id)))
  return (
    <>
      <Field id={`${id}-reason`} label="Reason" error={errors.reason}>
        {(p) => (
          <Select
            {...p}
            name="reason"
            data-autofocus
            value={reason}
            disabled={pending}
            onChange={(event) => {
              const next = event.currentTarget.value
              if ((next === 'unavailable') !== (reason === 'unavailable')) setTicked(new Set(next === 'unavailable' ? [] : lines.map((l) => l.id)))
              setReason(next)
            }}
          >
            {reasons.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <fieldset className={styles.stock}>
        <legend className={styles.legend}>Return to stock</legend>
        <p className={styles.hint}>Tick only the items that are on the shelf and can be sold.</p>
        {lines.map((line) => (
          <Checkbox
            key={line.id}
            name={`restock-${line.id}`}
            label={line.quantity > 1 ? `${line.title}, quantity ${line.quantity}` : line.title}
            checked={ticked.has(line.id)}
            disabled={pending}
            onChange={(event) => {
              const next = new Set(ticked)
              if (event.currentTarget.checked) next.add(line.id)
              else next.delete(line.id)
              setTicked(next)
            }}
          />
        ))}
      </fieldset>
      <Field id={`${id}-note`} label="Note" optional hint="Visible to staff only." error={errors.note}>
        {(p) => <Textarea {...p} name="note" maxLength={500} rows={3} disabled={pending} />}
      </Field>
    </>
  )
}
