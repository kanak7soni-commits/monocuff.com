'use client'

import { useState } from 'react'
import Link from 'next/link'
import { recordCourierPaymentAction } from '@/app/actions/admin/orders'
import { countLabel } from '@/lib/admin-format'
import { formatINR, type Paise } from '@/lib/money'
import { collectedPhrase, type CollectedAs } from '@/lib/office-orders'
import { FormDialog } from '@/ui/admin/FormDialog'
import { WhenReady } from '@/ui/admin/OfficeForm'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { TextInput } from '@/ui/TextInput'
import styles from './CourierPaymentForm.module.css'

export interface CourierPaymentFormProps {
  carrier: string
  orders: readonly { number: string; customer: string; delivered: string | null; collectedAs: CollectedAs; amount: Paise }[]
  /** Today in India ("2026-10-31"): the date offered, and the latest one. */
  today: string
  /** Staff without the right see the orders only. */
  canRecord: boolean
}

/**
 * The cash one courier still has, with a tick for each order, and Record the courier's payment for
 * those ticked: the total to check against the bank, the date and the reference.
 */
export function CourierPaymentForm({ carrier, orders, today, canRecord }: CourierPaymentFormProps) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const chosen = orders.filter((o) => ticked.has(o.number))
  const total = chosen.reduce((t, o) => t + o.amount, 0)
  const all = chosen.length === orders.length
  const row = (o: CourierPaymentFormProps['orders'][number]) => (
    <span className={styles.meta}>
      {o.customer}. {o.delivered ? `Delivered ${o.delivered}, collected ${collectedPhrase(o.collectedAs)}.` : `Collected ${collectedPhrase(o.collectedAs)}.`}
    </span>
  )
  return (
    <div className={styles.group}>
      <WhenReady>
        {canRecord && orders.length > 1 ? (
          <Checkbox label={all ? 'All orders ticked' : 'Tick all orders'} checked={all} onChange={() => setTicked(new Set(all ? [] : orders.map((o) => o.number)))} className={styles.all} />
        ) : null}
        <ul className={styles.list}>
          {orders.map((o) => (
            <li key={o.number} className={styles.row}>
              <div className={styles.text}>
                {canRecord ? (
                  <Checkbox
                    label={
                      <>
                        Order <span className="num">{o.number}</span>
                      </>
                    }
                    checked={ticked.has(o.number)}
                    onChange={(event) => {
                      const next = new Set(ticked)
                      if (event.currentTarget.checked) next.add(o.number)
                      else next.delete(o.number)
                      setTicked(next)
                    }}
                  />
                ) : null}
                <p className={canRecord ? styles.under : undefined}>
                  {row(o)}{' '}
                  <Link href={`/admin/orders/${o.number}`} prefetch={false}>
                    View order<span className="visually-hidden"> {o.number}</span>
                  </Link>
                </p>
              </div>
              <span className="price">{formatINR(o.amount)}</span>
            </li>
          ))}
        </ul>
      </WhenReady>
      {canRecord ? (
        <div className={styles.foot}>
          <p aria-live="polite">
            {chosen.length ? (
              <>
                {countLabel(chosen.length, 'order')} ticked: <span className="price">{formatINR(total)}</span>
              </>
            ) : (
              'Tick the orders the courier’s payment covers.'
            )}
          </p>
          {chosen.length ? (
            <FormDialog
              title={`Record the payment from ${carrier}`}
              confirmLabel={`Record ${formatINR(total)}`}
              pendingLabel="Recording"
              trigger={{ label: 'Record the courier’s payment', variant: 'secondary' }}
              hidden={{ carrier, ...Object.fromEntries(chosen.map((o) => [`order-${o.number}`, 'on'])) }}
              action={recordCourierPaymentAction}
              fieldNames={['paidOn', 'reference']}
              intro={
                <p>
                  <span className="price">{formatINR(total)}</span> for {countLabel(chosen.length, 'order')}. Check that this is the amount received in the bank, before any charges of the courier.
                </p>
              }
            >
              {({ errors, pending }) => (
                <>
                  <Field id="courier-paid-on" label="Payment date" error={errors.paidOn}>
                    {(p) => <TextInput {...p} data-autofocus name="paidOn" type="date" max={today} defaultValue={today} disabled={pending} />}
                  </Field>
                  <Field id="courier-reference" label="Payment reference (UTR)" hint="From the courier’s statement or your bank." error={errors.reference}>
                    {(p) => <TextInput {...p} name="reference" autoComplete="off" spellCheck={false} maxLength={64} disabled={pending} />}
                  </Field>
                </>
              )}
            </FormDialog>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
