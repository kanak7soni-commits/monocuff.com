'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { adjustStockAction } from '@/app/actions/admin/stock'
import { ADJUST_REASONS, MAX_STOCK, shortShelfLine, stockDelta, toPackLine, type AdjustReason, type ToPack } from '@/lib/admin-products'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { Selvedge } from '@/ui/Selvedge'
import { inSentence } from '@/ui/ShopTheLook/words'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import styles from './StockAdjust.module.css'
import { useCountedAt } from './useCountedAt'

export interface StockAdjustProps {
  variantId: number
  /** The stock now (a count is refused if it has changed since it was typed: ./useCountedAt.ts). */
  stock: number
  /** Pieces sold and still on the shelf: a count of the shelf finds them, and they are not for sale. */
  toPack: ToPack
  /** "The Oxford Shirt in Sky, size M": names the buttons for screen readers. */
  title: string
  /** Notify me requests waiting for this size. */
  waiting: number
  /**
   * Whether the product is in the shop. Customers waiting for a size of a draft or archived
   * product are told only once it is published, and the preview says so.
   */
  inShop?: boolean
  /** Whether customers can order now: while the shop is closed or not taking orders, those waiting are told once it is open (Settings, Shop status). */
  shopOpen?: boolean
  /**
   * `disclosure` (the Stock table): an "Adjust" button that opens the form in place, and closes
   * it again once saved. `open`: the form itself (a size's history page).
   */
  variant?: 'disclosure' | 'open'
}

function items(n: number) {
  return `${n.toLocaleString('en-IN')} ${n === 1 ? 'item' : 'items'}`
}

/**
 * A stock adjustment: why (received, damaged or lost, or a count of the shelf), how many, and an
 * optional note. Each reason says which way the stock goes, so a sign can never be typed wrong,
 * and the form says what will happen before it is saved ("Stock goes from 0 to 3. 2 customers who
 * asked will be told it is back."). A count names the pieces sold and not yet packed, which are on
 * the shelf but no longer for sale. Saved to the stock ledger by adjustStockAction.
 */
export function StockAdjust({ variantId, stock, toPack, title, waiting, inShop = true, shopOpen = true, variant = 'disclosure' }: StockAdjustProps) {
  const id = useId()
  const detailsRef = useRef<HTMLDetailsElement>(null)
  const summaryRef = useRef<HTMLElement>(null)
  const [reason, setReason] = useState<AdjustReason>('received')
  const [quantity, setQuantity] = useState('')
  const [open, setOpen] = useState(false)

  // From 768 px the form opens over the rows below, like a menu: a press outside closes it.
  useEffect(() => {
    if (!open) return
    function outside(event: PointerEvent) {
      const details = detailsRef.current
      if (details && !details.contains(event.target as Node) && window.matchMedia('(min-width: 768px)').matches) details.open = false
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  const counted = useCountedAt()
  const form = useAdminForm(counted.judged(adjustStockAction, (field) => (field === 'quantity' ? variantId : null)), {
    resetOnSuccess: true,
    onSuccess: (result, there) => {
      setQuantity('')
      setReason('received')
      // The toast region announces it; a closed disclosure hands focus back to its button, unless the next size is being typed already.
      if (result.message) toast({ message: result.message })
      if (variant === 'disclosure' && detailsRef.current) {
        detailsRef.current.open = false
        if (there) summaryRef.current?.focus()
      }
    },
  })
  const chosen = ADJUST_REASONS.find((r) => r.value === reason) ?? ADJUST_REASONS[0]
  const typed = /^\d{1,4}$/.test(quantity.trim()) ? Number(quantity.trim()) : null
  const delta = typed == null ? null : stockDelta(reason, typed, stock, toPack.quantity)
  const after = delta == null ? null : stock + delta
  const short = reason === 'count' && typed != null ? shortShelfLine(typed, toPack) : null
  const change =
    after == null || delta === 0
      ? reason === 'count'
        ? delta === 0
          ? `The stock is already ${stock.toLocaleString('en-IN')}.`
          : toPack.quantity
            ? null
            : `Current stock: ${items(stock)}.`
        : null
      : after < 0
        ? stock <= 0
          ? 'This size is out of stock.'
          : `Only ${stock.toLocaleString('en-IN')} in stock.`
        : `Stock will change from ${stock.toLocaleString('en-IN')} to ${after.toLocaleString('en-IN')}.${
            after > 0 && waiting > 0
              ? ` A message will be queued for ${waiting === 1 ? '1 customer' : `${waiting} customers`}${!inShop ? ' once the product is published' : shopOpen ? '' : ' once the shop is open'}.`
              : ''
          }`
  const preview =
    reason === 'count' && toPack.quantity
      ? [`Count every item on the shelf. ${toPackLine(toPack)} will be deducted.`, change, short].filter(Boolean).join(' ')
      : change

  const now = { stock, toPack: toPack.quantity }
  const shelf = counted.at(variantId, now)
  const body = (
    <OfficeForm onSubmit={form.onSubmit} noValidate className={styles.form} aria-label={`Adjust the stock of ${inSentence(title)}`}>
      <input type="hidden" name="variantId" value={variantId} />
      <input type="hidden" name="expected" value={shelf.stock} />
      <input type="hidden" name="toPack" value={shelf.toPack} />
      <Field id={`${id}-reason`} label="Reason" error={form.errors.reason}>
        {(field) => (
          <Select {...field} name="reason" value={reason} onChange={(e) => setReason(e.currentTarget.value as AdjustReason)} disabled={form.pending}>
            {ADJUST_REASONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field id={`${id}-quantity`} label={chosen.quantityLabel} hint={form.errors.quantity ? chosen.hint : (preview ?? chosen.hint)} error={form.errors.quantity}>
        {(field) => (
          <TextInput
            {...field}
            name="quantity"
            inputMode="numeric"
            autoComplete="off"
            pattern="[0-9]*"
            maxLength={String(MAX_STOCK).length}
            value={quantity}
            onChange={(e) => {
              setQuantity(e.currentTarget.value)
              counted.type(variantId, now)
            }}
            disabled={form.pending}
            className={styles.quantity}
          />
        )}
      </Field>
      <Field id={`${id}-note`} label="Note" optional hint="For example a delivery note number, or what was damaged." error={form.errors.note}>
        {(field) => <TextInput {...field} name="note" maxLength={300} autoComplete="off" disabled={form.pending} />}
      </Field>
      <FormAlert form={form} />
      <Button type="submit" variant={variant === 'open' ? 'primary' : 'secondary'} loading={form.pending} loadingLabel="Saving adjustment" className={styles.save}>
        Save adjustment<span className="visually-hidden"> to {inSentence(title)}</span>
      </Button>
    </OfficeForm>
  )

  if (variant === 'open') return body
  return (
    <details
      ref={detailsRef}
      className={styles.details}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      onBlur={(event) => {
        // From 768 px the open form covers the rows below: once focus moves on past it (Tab after
        // Save), it closes, so the link or button now focused is not hidden under it. What was typed stays.
        const next = event.relatedTarget as Node | null
        const details = event.currentTarget
        if (next && !details.contains(next) && details.open && window.matchMedia('(min-width: 768px)').matches) details.open = false
      }}
      onKeyDown={(event) => {
        // Esc closes the form and hands focus back to its button.
        if (event.key === 'Escape' && detailsRef.current?.open) {
          event.stopPropagation()
          detailsRef.current.open = false
          summaryRef.current?.focus()
        }
      }}
    >
      <summary ref={summaryRef} className={styles.summary} aria-expanded={open}>
        Adjust<span className="visually-hidden"> the stock of {inSentence(title)}</span>
      </summary>
      <div className={styles.panel}>
        <Selvedge className={styles.edge} />
        {body}
      </div>
    </details>
  )
}
