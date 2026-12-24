'use client'

import { useId, useState } from 'react'
import { mayBeDamaged } from '@/lib/return-terms'
import type { ConfirmAction } from '@/ui/admin/ConfirmDialog'
import { FormDialog } from '@/ui/admin/FormDialog'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Textarea } from '@/ui/Textarea'
import { TextInput } from '@/ui/TextInput'
import styles from './ReceiveReturnDialog.module.css'

export interface ReceiveLine {
  id: number
  /** "The Denim Shirt in Indigo, size S" */
  title: string
  quantity: number
  /** Why the customer sent it back. */
  reason: string
  /** "Exchange for size M", when it is one. */
  exchange?: string | null
  /** The customer has the new size already, so the item cannot be refused. */
  exchanged?: boolean
}

export interface ReceiveReturnDialogProps {
  number: string
  lines: readonly ReceiveLine[]
  /** Whether the customer is told of it, in a sentence ("A message is queued for the customer."). */
  told: string
  action: ConfirmAction
  trigger?: { label: string; variant?: 'primary' | 'secondary' | 'text' }
}

/**
 * Mark as received: for each item, how many arrived and how many go back into stock (none to start
 * with when the customer says it arrived damaged), whether it is refused, with the reason the
 * customer reads, and a note of its condition. The form sends `lines` ("12,13") and, for each,
 * `received-12`, `restock-12`, `refused-12`, `refusal-12` and `note-12`.
 */
export function ReceiveReturnDialog({ number, lines, told, action, trigger = { label: 'Mark as received', variant: 'primary' } }: ReceiveReturnDialogProps) {
  const names = lines.flatMap((l) => [`received-${l.id}`, `restock-${l.id}`, `refused-${l.id}`, `refusal-${l.id}`, `note-${l.id}`])
  return (
    <FormDialog
      title="Receive return"
      confirmLabel={`Mark return ${number} as received`}
      pendingLabel="Saving"
      trigger={trigger}
      hidden={{ number, lines: lines.map((l) => l.id).join(',') }}
      action={action}
      fieldNames={names}
      intro={<p>Check each item before you save. Only the items accepted are refunded or exchanged. {told}</p>}
    >
      {({ errors, pending }) => (
        <ul className={styles.lines}>
          {lines.map((line, index) => (
            <ReceivedItem key={line.id} line={line} first={index === 0} errors={errors} pending={pending} />
          ))}
        </ul>
      )}
    </FormDialog>
  )
}

function ReceivedItem({ line, first, errors, pending }: { line: ReceiveLine; first: boolean; errors: Record<string, string>; pending: boolean }) {
  const id = useId()
  const [refused, setRefused] = useState(false)
  return (
    <li>
      <div role="group" aria-labelledby={`${id}-item`} className={styles.line}>
        <p id={`${id}-item`} className={styles.title}>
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
        <div className={styles.counts}>
          <Field id={`${id}-received`} label="Quantity received" error={errors[`received-${line.id}`]}>
            {(p) => (
              <TextInput
                {...p}
                {...(first ? { 'data-autofocus': true } : {})}
                name={`received-${line.id}`}
                type="number"
                min={0}
                max={line.quantity}
                inputMode="numeric"
                defaultValue={String(line.quantity)}
                disabled={pending}
              />
            )}
          </Field>
          {refused ? null : (
            <Field id={`${id}-restock`} label="Return to stock" error={errors[`restock-${line.id}`]}>
              {(p) => (
                <TextInput
                  {...p}
                  name={`restock-${line.id}`}
                  type="number"
                  min={0}
                  max={line.quantity}
                  inputMode="numeric"
                  defaultValue={mayBeDamaged(line.reason) ? '0' : String(line.quantity)}
                  disabled={pending}
                />
              )}
            </Field>
          )}
        </div>
        {line.exchanged ? null : (
          <Checkbox
            name={`refused-${line.id}`}
            label="Do not accept this item"
            hint="It is not refunded or exchanged, and is sent back to the customer."
            checked={refused}
            onChange={(e) => setRefused(e.currentTarget.checked)}
            disabled={pending}
          />
        )}
        {refused ? (
          <Field id={`${id}-refusal`} label="Reason for the customer" hint="Included in the message to the customer. For example, “The item has been worn and washed”." error={errors[`refusal-${line.id}`]}>
            {(p) => <Textarea {...p} name={`refusal-${line.id}`} rows={2} maxLength={200} disabled={pending} />}
          </Field>
        ) : null}
        <Field id={`${id}-note`} label="Condition" optional hint="Visible to staff only. For example, “As new, tags attached”." error={errors[`note-${line.id}`]}>
          {(p) => <TextInput {...p} name={`note-${line.id}`} maxLength={200} autoComplete="off" disabled={pending} />}
        </Field>
      </div>
    </li>
  )
}
