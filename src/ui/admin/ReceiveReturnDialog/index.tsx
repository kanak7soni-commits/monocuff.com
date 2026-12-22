'use client'

import { useId } from 'react'
import type { ReturnReason } from '@/lib/refunds'
import type { ConfirmAction } from '@/ui/admin/ConfirmDialog'
import { FormDialog } from '@/ui/admin/FormDialog'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { TextInput } from '@/ui/TextInput'
import styles from './ReceiveReturnDialog.module.css'

/** The customer's reason (src/lib/refunds.ts) that leaves an item out of stock until staff have looked at it. */
const DAMAGED: ReturnReason = 'Arrived damaged'

export interface ReceiveLine {
  id: number
  /** "The Denim Shirt in Indigo, size S" */
  title: string
  quantity: number
  /** Why the customer sent it back. */
  reason: string
  /** "Exchange for size M", when it is one. */
  exchange?: string | null
}

export interface ReceiveReturnDialogProps {
  number: string
  lines: readonly ReceiveLine[]
  action: ConfirmAction
  trigger?: { label: string; variant?: 'primary' | 'secondary' | 'text' }
}

/**
 * Mark as received: for each item, whether it is returned to stock (ticked unless the customer says it arrived damaged) and
 * a note of its condition. The form sends `lines` ("12,13"), `restock-12` and `note-12`.
 */
export function ReceiveReturnDialog({ number, lines, action, trigger = { label: 'Mark as received', variant: 'primary' } }: ReceiveReturnDialogProps) {
  const id = useId()
  const names = lines.flatMap((l) => [`restock-${l.id}`, `note-${l.id}`])
  return (
    <FormDialog
      title="Receive return"
      confirmLabel={`Mark return ${number} as received`}
      pendingLabel="Saving"
      trigger={trigger}
      hidden={{ number, lines: lines.map((l) => l.id).join(',') }}
      action={action}
      fieldNames={names}
      intro={<p>Check the condition of each item and tick only those that can be resold. The customer is notified that the return has been received.</p>}
    >
      {({ errors, pending }) => (
        <ul className={styles.lines}>
          {lines.map((line, index) => (
            <li key={line.id} className={styles.line}>
              <p className={styles.title}>
                {line.title}
                {line.quantity > 1 ? (
                  <>
                    , quantity <span className="num">{line.quantity}</span>
                  </>
                ) : null}
              </p>
              <p className={styles.meta}>
                {line.reason}
                {line.exchange ? `. ${line.exchange}` : ''}
              </p>
              <Checkbox
                name={`restock-${line.id}`}
                label="Return to stock"
                defaultChecked={line.reason !== DAMAGED}
                disabled={pending}
                {...(index === 0 ? { 'data-autofocus': true } : {})}
              />
              <Field
                id={`${id}-note-${line.id}`}
                label="Condition"
                optional
                hint="For example, “As new, tags attached”."
                error={errors[`note-${line.id}`] ?? errors[`lines.${index}.note`]}
              >
                {(p) => <TextInput {...p} name={`note-${line.id}`} maxLength={200} autoComplete="off" disabled={pending} />}
              </Field>
            </li>
          ))}
        </ul>
      )}
    </FormDialog>
  )
}
