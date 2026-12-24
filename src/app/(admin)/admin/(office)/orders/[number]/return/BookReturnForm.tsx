'use client'

import { useId, useState } from 'react'
import { bookReturnAction } from '@/app/actions/admin/returns'
import { formatINR } from '@/lib/money'
import { courierChargePhrase, itemChoices, itemReturnsNote, refundsInTurn, returnRefund, type ReturnReason, type ReturnTerms } from '@/lib/return-terms'
import { forNewSize, newSizesNoun } from '@/lib/sizes'
import { AdminSection } from '@/ui/admin/AdminSection'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { EMPTY_ADDRESS, OfficeAddress, type AddressValue } from '@/ui/admin/OfficeAddress'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { useRouterHere } from '@/ui/admin/useRouterHere'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Notice } from '@/ui/Notice'
import { RadioCard, RadioCardGroup } from '@/ui/RadioCard'
import { Select } from '@/ui/Select'
import { TextInput } from '@/ui/TextInput'
import { Textarea } from '@/ui/Textarea'
import { toast } from '@/ui/Toast'
import { Typeset } from '@/ui/Typeset'
import styles from './book-return.module.css'

export interface BookableItem {
  id: number
  name: string
  /** "Sky, size M" */
  detail: string
  size: string
  /** How many can still be returned. */
  quantity: number
  /** What is refunded for one, for two, and so on. */
  refunds: number[]
  noReturns: boolean
  exchangeOnly: boolean
  /** Sizes in stock in the same colour, and how many of each. */
  sizes: { size: string; stock: number }[]
}

interface Chosen {
  quantity: number
  reason: string
  /** "refund", or the size to send. */
  outcome: string
}

export interface BookReturnFormProps {
  number: string
  lines: BookableItem[]
  reasons: ReturnReason[]
  terms: ReturnTerms
  /** The most this return can refund: what is left to refund on the order. */
  refundable: number
  pickupDates: { value: string; label: string }[]
  /** The day offered first (Settings, Policies, First pickup day). */
  firstPickup: string
  /** The day the return window closed; null while it is open. */
  closedOn: string | null
  /** Managers and owners may accept a return against the policy, with a reason. */
  mayExcept: boolean
  /** The customer's name, for the address of an order that has none. */
  customer: string
  /** False for an order handed over at a stall: a pickup or a new size asks for an address. */
  hasAddress: boolean
  /** The order a replacement was sent for, on which any refund is issued. */
  replaces: string | null
  /** Where the customer sends the parcel, to tell them on the telephone. */
  returnTo: string
  /** Whether a message reaches the customer, in a sentence. */
  told: string
}

/** The items, why each comes back and what is given for it, then how the parcel reaches us. */
export function BookReturnForm({ number, lines, reasons, terms, refundable, pickupDates, firstPickup, closedOn, mayExcept, customer, hasAddress, replaces, returnTo, told }: BookReturnFormProps) {
  const id = useId()
  const router = useRouterHere()
  const [chosen, setChosen] = useState<Record<number, Chosen>>({})
  // It starts with what the order promised; staff can choose either.
  const [sentBy, setSentBy] = useState<'pickup' | 'customer'>(hasAddress ? terms.by : 'customer')
  const [address, setAddress] = useState<AddressValue>({ ...EMPTY_ADDRESS, fullName: customer })
  const form = useAdminForm(bookReturnAction, {
    onSuccess: (result) => {
      if (result.message) toast({ message: result.message })
      router.push(`/admin/returns/${result.returnNumber}`)
    },
  })
  const e = form.errors
  const rows = lines.filter((l) => chosen[l.id])
  const faultOf = (words: string) => Boolean(reasons.find((r) => r.words === words)?.fault)
  const items = rows.map((l) => {
    const c = chosen[l.id]!
    return { paid: l.refunds[c.quantity - 1] ?? 0, refund: c.outcome === 'refund', fault: faultOf(c.reason) }
  })
  const amounts = refundsInTurn(items, refundable)
  const due = returnRefund(items, terms.fee, refundable)
  // Taken against the policy: after the window, or an item sold on other terms for a reason that is not our fault.
  const against = rows.some((l) => {
    const c = chosen[l.id]!
    return Boolean(c.reason) && !itemChoices(l, faultOf(c.reason), terms.exchanges)[c.outcome === 'refund' ? 'refund' : 'exchange']
  })
  const exchanged = rows.flatMap((l) => {
    const { outcome, quantity } = chosen[l.id]!
    return outcome === 'refund' ? [] : { size: outcome, quantity }
  })
  const needsAddress = !hasAddress && (sentBy === 'pickup' || exchanged.length > 0)
  const change = (line: number, next: Partial<Chosen>) => setChosen((all) => ({ ...all, [line]: { ...all[line]!, ...next } }))

  return (
    <OfficeForm onSubmit={form.onSubmit} noValidate className={styles.form}>
      <input type="hidden" name="number" value={number} />
      <input type="hidden" name="lines" value={rows.map((l) => l.id).join(',')} />
      {closedOn ? (
        <Notice tone="info" title="The return window has closed.">
          It closed on {closedOn}. You can still book this return. Enter the reason below.
        </Notice>
      ) : null}

      <AdminSection title="Items">
        <ul className={styles.items}>
          {lines.map((line) => {
            const c = chosen[line.id]
            const fault = faultOf(c?.reason ?? '')
            const sizes = line.sizes.filter(({ size }) => size !== line.size || fault)
            return (
              <li key={line.id} className={styles.item}>
                <Checkbox
                  label={line.name}
                  hint={`${line.detail}.${line.quantity > 1 ? ` ${line.quantity} can be returned.` : ''}${itemReturnsNote(line) ? ` ${itemReturnsNote(line)}` : ''}`}
                  checked={Boolean(c)}
                  onChange={(event) => {
                    const on = event.currentTarget.checked
                    setChosen((all) => {
                      const next = { ...all }
                      if (on) next[line.id] = { quantity: line.quantity, reason: '', outcome: 'refund' }
                      else delete next[line.id]
                      return next
                    })
                  }}
                />
                {c ? (
                  <div className={styles.fields}>
                    <Field id={`${id}-quantity-${line.id}`} label="Quantity" error={e[`quantity-${line.id}`]}>
                      {(p) => (
                        <Select
                          {...p}
                          name={`quantity-${line.id}`}
                          value={String(c.quantity)}
                          onChange={(event) => {
                            const quantity = Number(event.currentTarget.value)
                            // A size with fewer left than that cannot be sent.
                            const tooFew = sizes.some((s) => s.size === c.outcome && s.stock < quantity)
                            change(line.id, { quantity, ...(tooFew ? { outcome: 'refund' } : {}) })
                          }}
                        >
                          {Array.from({ length: line.quantity }, (_, i) => (
                            <option key={i + 1} value={i + 1}>
                              {i + 1}
                            </option>
                          ))}
                        </Select>
                      )}
                    </Field>
                    <Field id={`${id}-reason-${line.id}`} label="Reason" error={e[`reason-${line.id}`]}>
                      {(p) => (
                        <Select
                          {...p}
                          name={`reason-${line.id}`}
                          value={c.reason}
                          onChange={(event) => {
                            const reason = event.currentTarget.value
                            // The size bought is sent again only when the fault is ours.
                            change(line.id, { reason, ...(c.outcome === line.size && !faultOf(reason) ? { outcome: 'refund' } : {}) })
                          }}
                        >
                          <option value="" disabled>
                            Choose a reason
                          </option>
                          {reasons.map((r) => (
                            <option key={r.words} value={r.words}>
                              {r.words}
                            </option>
                          ))}
                        </Select>
                      )}
                    </Field>
                    <Field id={`${id}-outcome-${line.id}`} label="Refund or exchange" hint={sizes.length ? undefined : 'No size is in stock to exchange it for.'} error={e[`outcome-${line.id}`]}>
                      {(p) => (
                        <Select {...p} name={`outcome-${line.id}`} value={c.outcome} onChange={(event) => change(line.id, { outcome: event.currentTarget.value })}>
                          <option value="refund">{replaces ? `Refund on order ${replaces}` : `Refund ${formatINR(amounts[rows.indexOf(line)]!)}`}</option>
                          {sizes.map(({ size, stock }) => (
                            <option key={size} value={size} disabled={stock < c.quantity}>
                              Exchange{forNewSize(size)}
                              {stock < c.quantity ? `, only ${stock} left` : ''}
                            </option>
                          ))}
                        </Select>
                      )}
                    </Field>
                    <Field id={`${id}-comment-${line.id}`} label="Customer’s comments" optional error={e[`comment-${line.id}`]} className={styles.wide}>
                      {(p) => <Textarea {...p} name={`comment-${line.id}`} rows={2} maxLength={500} />}
                    </Field>
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
        {rows.length && !replaces ? (
          <p className={styles.total}>
            Refund once received: <span className="price">{formatINR(due.amount)}</span>
            {due.fee ? (
              <>
                , after the return fee of <span className="price">{formatINR(due.fee)}</span>
              </>
            ) : null}
            {due.limited ? ', limited to the amount available to refund on this order' : null}
          </p>
        ) : null}
      </AdminSection>

      <AdminSection title="How the items will be returned">
        <div className={styles.narrow}>
          <RadioCardGroup legend="Parcel" error={e.sentBy}>
            <RadioCard name="sentBy" value="pickup" checked={sentBy === 'pickup'} onChange={() => setSentBy('pickup')} title="Doorstep pickup" description={hasAddress ? 'From the delivery address. You can change the address once the return is booked.' : 'From the address you enter below.'}>
              {sentBy === 'pickup' ? (
                <Field id={`${id}-pickup`} label="Pickup date" error={e.pickupDate}>
                  {(p) => (
                    <Select {...p} name="pickupDate" defaultValue={firstPickup}>
                      {pickupDates.map((d) => (
                        <option key={d.value} value={d.value}>
                          {d.label}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              ) : null}
            </RadioCard>
            <RadioCard name="sentBy" value="customer" checked={sentBy === 'customer'} onChange={() => setSentBy('customer')} title="Sent by the customer" description={<Typeset text={`With their own courier, to ${returnTo}. The courier charge is ${courierChargePhrase({ cap: terms.courierCap, fault: rows.some((l) => faultOf(chosen[l.id]!.reason)) }, 'the customer')}.`} />}>
              {sentBy === 'customer' ? (
                <div className={styles.stack}>
                  <Field id={`${id}-carrier`} label="Customer’s courier" optional hint="Leave blank if the parcel has not been sent yet." error={e.carrier}>
                    {(p) => <TextInput {...p} name="carrier" maxLength={60} autoComplete="off" />}
                  </Field>
                  <Field id={`${id}-awb`} label="AWB" optional error={e.awb}>
                    {(p) => <TextInput {...p} name="awb" maxLength={40} autoComplete="off" spellCheck={false} />}
                  </Field>
                </div>
              ) : null}
            </RadioCard>
          </RadioCardGroup>
          {needsAddress ? (
            <fieldset className={styles.address}>
              <legend>Customer’s address</legend>
              <p className={styles.note}>This order was handed over at a stall, so it has no address. {sentBy === 'pickup' ? 'The courier collects from here.' : `We send the ${newSizesNoun(exchanged)} here.`}</p>
              <OfficeAddress idPrefix={id} value={address} onChange={(patch) => setAddress((a) => ({ ...a, ...patch }))} errors={e} />
            </fieldset>
          ) : null}
          {(closedOn || against || e.lateReason) && mayExcept ? (
            <Field id={`${id}-late`} label="Why the return is accepted" hint={against ? 'This is outside the policy the item was sold with. Visible to staff only.' : 'Visible to staff only.'} error={e.lateReason}>
              {(p) => <Textarea {...p} name="lateReason" rows={2} maxLength={300} />}
            </Field>
          ) : null}
          {against && !mayExcept ? <p className={styles.note}>This is outside the policy the item was sold with. A manager or owner can book it.</p> : null}
        </div>
      </AdminSection>

      <div className={styles.actions}>
        <FormAlert form={form} />
        <Button type="submit" loading={form.pending} loadingLabel="Booking return">
          Book return
        </Button>
        <p className={styles.note}>{told}</p>
      </div>
    </OfficeForm>
  )
}
