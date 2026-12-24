'use client'

import Link from 'next/link'
import { useEffect, useRef, useState, useTransition, type FormEvent, type KeyboardEvent } from 'react'
import { dispatchManyAction } from '@/app/actions/admin/orders'
import { nameAndCity } from '@/lib/address'
import { countLabel } from '@/lib/admin-format'
import { NO_ANSWER } from '@/lib/admin-result'
import { OWN_DELIVERY } from '@/lib/courier'
import { formatINR } from '@/lib/money'
import type { OrderToDispatch } from '@/server/admin/orders-together'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Notice } from '@/ui/Notice'
import { Select } from '@/ui/Select'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import styles from './DispatchTable.module.css'

export interface DispatchTableProps {
  orders: readonly OrderToDispatch[]
  /** The couriers that are on, the usual one first, then the shop's own delivery. */
  carriers: readonly string[]
  /** The courier's own delivery codes are used: a field for each. */
  askCode: boolean
  /** Today in India: the earliest delivery date. */
  today: string
  /** Whether their customers are told, and which of them are to be told by phone (`customersTold`, src/lib/updates.ts). */
  told: string
  /** What the page says when no order is left on it. */
  none: string
}

interface Typed {
  carrier?: string
  awb?: string
  arrives?: string
  code?: string
}

/**
 * Packed orders dispatched together: a row for each with its courier, AWB and delivery date, and one
 * button for all of them. Rows left without an AWB stay packed. Enter in an AWB goes to the next one,
 * so a scanner can read one label after another. A problem is shown beside its own row; the rows that
 * went through leave the table. An order put on hold or cancelled meanwhile leaves it too, though its
 * parcel may be with the courier: it is named above the table, with the AWB that was typed for it.
 */
export function DispatchTable({ orders, carriers, askCode, today, told, none }: DispatchTableProps) {
  const [usual, setUsual] = useState(carriers[0]!)
  const [typed, setTyped] = useState<Record<string, Typed>>({})
  const [errors, setErrors] = useState<Record<string, Record<string, string>>>({})
  const [problem, setProblem] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const form = useRef<HTMLFormElement>(null)
  const goneRef = useRef<HTMLDivElement>(null)
  const listed = new Set(orders.map((o) => o.number))
  /** Refused, and no longer on the list. */
  const gone = Object.entries(errors).filter(([number]) => !listed.has(number))
  const marked = Object.keys(errors).length - gone.length

  // Once the fields can be used again: to the orders named above the table, else to the first field marked.
  const refused = useRef(false)
  useEffect(() => {
    if (pending || !refused.current) return
    refused.current = false
    const fields = Object.entries(errors).flatMap(([number, wrong]) => Object.keys(wrong).map((name) => `[name="${number}-${name}"]`))
    ;(goneRef.current ?? form.current?.querySelector<HTMLElement>(fields.join(', ')))?.focus()
  }, [pending, errors])

  const row = (o: OrderToDispatch) => ({
    carrier: typed[o.number]?.carrier ?? usual,
    awb: typed[o.number]?.awb ?? '',
    arrives: typed[o.number]?.arrives ?? (o.estimatedDelivery > today ? o.estimatedDelivery : today),
    code: typed[o.number]?.code ?? '',
  })
  const ready = orders.filter((o) => row(o).awb.trim() || row(o).carrier === OWN_DELIVERY).length

  function change(number: string, field: keyof Typed, value: string) {
    setTyped((all) => ({ ...all, [number]: { ...all[number], [field]: value } }))
    setErrors((all) => ({ ...all, [number]: Object.fromEntries(Object.entries(all[number] ?? {}).filter(([name]) => name !== field)) }))
  }

  function nextAwb(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    const fields = [...(form.current?.querySelectorAll<HTMLInputElement>('input[data-awb]') ?? [])]
    const next = fields[fields.indexOf(event.currentTarget) + 1]
    if (next) next.focus()
    else form.current?.querySelector<HTMLButtonElement>('button[type=submit]')?.focus()
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (pending) return
    setProblem(null)
    start(async () => {
      const result = await dispatchManyAction(orders.map((o) => ({ number: o.number, seen: o.estimatedDelivery, seenParcel: o.seenParcel, ...row(o) }))).catch(() => ({
        ok: false as const,
        message: NO_ANSWER,
        errors: undefined,
      }))
      start(() => {
        const found: Record<string, Record<string, string>> = result.errors ?? {}
        setErrors(found)
        refused.current = Object.keys(found).length > 0
        if (result.ok) toast({ message: result.message ?? 'Marked as dispatched.' })
        else if (!refused.current) setProblem(result.message)
      })
    })
  }

  const left = gone.length ? (
    <div ref={goneRef} tabIndex={-1} className={styles.gone}>
      <Notice tone="error" title={gone.length === 1 ? 'This order was not marked as dispatched.' : 'These orders were not marked as dispatched.'}>
        <ul className={styles.goneOrders}>
          {gone.map(([number, wrong]) => (
            <li key={number}>
              {Object.values(wrong).join(' ')}
              {typed[number]?.awb?.trim() ? (
                <>
                  {' '}
                  You entered AWB <span className="unbroken" translate="no">{typed[number].awb.trim()}</span>.
                </>
              ) : null}{' '}
              <Link href={`/admin/orders/${number}`} prefetch={false}>
                Open order {number}
              </Link>
            </li>
          ))}
        </ul>
      </Notice>
    </div>
  ) : null
  const alert = problem ?? (marked ? `${countLabel(marked, 'order')} not dispatched. Please check the details marked.` : null)

  if (!orders.length) {
    return (
      <>
        {left}
        <p>
          {none} <Link href="/admin/orders">View all orders</Link>
        </p>
      </>
    )
  }

  return (
    <>
      {left}
      <OfficeForm ref={form} onSubmit={submit} noValidate aria-busy={pending || undefined} className={askCode ? `${styles.form} ${styles.withCode}` : styles.form}>
        <div className={styles.usual}>
          <Field id="usual-courier" label="Courier for all orders" hint="You can choose another courier for any order below.">
            {(p) => (
              <Select
                {...p}
                value={usual}
                disabled={pending}
                onChange={(event) => {
                  setUsual(event.currentTarget.value)
                  setTyped((all) => Object.fromEntries(Object.entries(all).map(([number, row]) => [number, { ...row, carrier: undefined }])))
                }}
              >
                {carriers.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <div className={styles.headings} aria-hidden="true">
          <span>Order</span>
          <span>Courier</span>
          <span>AWB</span>
          {askCode ? <span>Delivery code</span> : null}
          <span>Delivery date</span>
        </div>
        <ul className={styles.rows}>
          {orders.map((o) => {
            const now = row(o)
            const wrong = errors[o.number] ?? {}
            const own = now.carrier === OWN_DELIVERY
            return (
              <li key={o.number} className={styles.row}>
                <div>
                  <Link href={`/admin/orders/${o.number}`} prefetch={false} className={styles.number}>
                    <span className="num">{o.number}</span>
                  </Link>
                  <p className={styles.meta}>
                    {nameAndCity(o.customer, o.city)}. {countLabel(o.items, 'item')}
                    {o.express ? ', express' : ''}.
                    {o.collect ? (
                      <>
                        {' '}
                        Cash on delivery <span className="price">{formatINR(o.collect)}</span>.
                      </>
                    ) : null}
                  </p>
                </div>
                <Field id={`carrier-${o.number}`} label={<RowLabel number={o.number}>Courier</RowLabel>} error={wrong.carrier}>
                  {(p) => (
                    <Select {...p} name={`${o.number}-carrier`} value={now.carrier} disabled={pending} onChange={(event) => change(o.number, 'carrier', event.currentTarget.value)}>
                      {carriers.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field id={`awb-${o.number}`} label={<RowLabel number={o.number}>AWB</RowLabel>} error={wrong.awb}>
                  {(p) => (
                    <TextInput
                      {...p}
                      name={`${o.number}-awb`}
                      data-awb={own ? undefined : ''}
                      value={own ? '' : now.awb}
                      placeholder={own ? 'Not needed' : undefined}
                      disabled={pending || own}
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={40}
                      enterKeyHint="next"
                      onKeyDown={nextAwb}
                      onChange={(event) => change(o.number, 'awb', event.currentTarget.value)}
                    />
                  )}
                </Field>
                {askCode ? (
                  <Field id={`code-${o.number}`} label={<RowLabel number={o.number}>Delivery code</RowLabel>} error={wrong.code}>
                    {(p) => (
                      <TextInput {...p} name={`${o.number}-code`} value={now.code} disabled={pending} autoComplete="off" spellCheck={false} maxLength={10} onChange={(event) => change(o.number, 'code', event.currentTarget.value)} />
                    )}
                  </Field>
                ) : null}
                <Field id={`arrives-${o.number}`} label={<RowLabel number={o.number}>Delivery date</RowLabel>} error={wrong.arrives}>
                  {(p) => <TextInput {...p} name={`${o.number}-arrives`} type="date" min={today} value={now.arrives} disabled={pending} onChange={(event) => change(o.number, 'arrives', event.currentTarget.value)} />}
                </Field>
              </li>
            )
          })}
        </ul>
        {alert ? (
          <p role="alert" className={styles.alert}>
            <Icon name="alert" size={16} />
            <span>{alert}</span>
          </p>
        ) : null}
        <div className={styles.foot}>
          <Button type="submit" loading={pending} loadingLabel="Saving" disabled={ready === 0}>
            {ready ? `Mark ${countLabel(ready, 'order')} as dispatched` : 'Mark as dispatched'}
          </Button>
          <p className={styles.meta}>
            {ready < orders.length ? 'Orders without an AWB stay in Packed. ' : ''}
            {told}
          </p>
        </div>
      </OfficeForm>
    </>
  )
}

/** A row's field: its name is above it on a phone, and in the column's heading on a wide screen; screen readers always hear whose it is. */
function RowLabel({ number, children }: { number: string; children: string }) {
  return (
    <span className={styles.label}>
      {children}
      <span className="visually-hidden"> for order {number}</span>
    </span>
  )
}
