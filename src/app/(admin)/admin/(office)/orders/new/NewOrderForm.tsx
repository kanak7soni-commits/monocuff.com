'use client'

import Image from 'next/image'
import { useRef, useState } from 'react'
import { createOrderAction, findCustomerAction, type NewOrderAnswer } from '@/app/actions/admin/orders'
import type { PinCheckResult } from '@/app/actions/checkout'
import { countLabel } from '@/lib/admin-format'
import type { Discount } from '@/lib/discounts'
import { EXAMPLE_ORDER_NUMBER } from '@/lib/ids'
import { customerFields, newOrderFigures, pastLimits, type CustomerFields, type NewOrderChoices, type OfficeSource } from '@/lib/new-order'
import { needsReference, OFFICE_PAYMENTS, ORDER_SOURCES } from '@/lib/office-orders'
import { parseRupees } from '@/lib/refunds'
import type { ShopRules } from '@/lib/shop-rules'
import type { replacementStart } from '@/server/admin/new-order'
import type { OfficeItem } from '@/server/admin/order-items'
import { fieldsFilled, FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { AdminSection } from '@/ui/admin/AdminSection'
import { EMPTY_ADDRESS, OfficeAddress, type AddressValue } from '@/ui/admin/OfficeAddress'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { useRouterHere } from '@/ui/admin/useRouterHere'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Notice } from '@/ui/Notice'
import { Price } from '@/ui/Price'
import { QuantityStepper } from '@/ui/QuantityStepper'
import { RadioCard, RadioCardGroup } from '@/ui/RadioCard'
import { Select } from '@/ui/Select'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { Typeset } from '@/ui/Typeset'
import { useFocusOnceDrawn } from '@/ui/useFocusOnceDrawn'
import { useFinished } from '@/ui/useWhenHidden'
import { ItemSearch } from './ItemSearch'
import styles from './new-order.module.css'

export interface NewOrderFormProps {
  rules: ShopRules
  offers: readonly Discount[]
  /** When the two were read: with the page, and again whenever the order is refused. */
  now: Date
  /** Whether the shop’s messages reach a mobile number, and whether order updates go out on WhatsApp (src/server/senders/updates.ts). */
  toMobile: boolean
  whatsapp: boolean
  /** The order a replacement is for: its customer, address and items to start with. */
  first: Awaited<ReturnType<typeof replacementStart>>
  /** The number asked for when no replacement can be sent for it. */
  refused: string | null
  /** What is known of that order's PIN code. */
  place: PinCheckResult | null
}

interface Line {
  item: OfficeItem
  quantity: number
}

const inWords = (item: OfficeItem) => `${item.name.replace(/^The /, 'the ')}, ${item.colourName}, ${item.sizeLabel}`

const addressOf = (from: Partial<Record<keyof AddressValue, string | null>>): AddressValue =>
  Object.fromEntries(Object.keys(EMPTY_ADDRESS).map((field) => [field, from[field as keyof AddressValue] ?? ''])) as unknown as AddressValue

/**
 * An order staff take: how it came, the items, the customer, the delivery, a discount and the payment,
 * with the total beside them as the customer will pay it. The server works everything out again.
 */
export function NewOrderForm({ rules, offers, now, toMobile, whatsapp, first, refused, place: startingPlace }: NewOrderFormProps) {
  const router = useRouterHere()
  const [source, setSource] = useState<OfficeSource>(first || refused ? 'replacement' : 'phone')
  const [lines, setLines] = useState<Line[]>(first?.lines ?? [])
  const [mobile, setMobile] = useState(first?.customer.mobile ?? '')
  const [{ email, address }, setCustomer] = useState<CustomerFields>({ email: first?.customer.email ?? '', address: first ? addressOf(first.customer.address) : EMPTY_ADDRESS })
  // The same, read once a customer is found: staff go on typing meanwhile.
  const latest = useRef<CustomerFields>({ email, address })
  // What the customer found by the number last brought.
  const brought = useRef<CustomerFields | null>(null)
  const [place, setPlace] = useState<PinCheckResult | null>(startingPlace)
  // A customer found brings an address of their own: the fields start again with what is known of its PIN code.
  const [filled, setFilled] = useState(0)
  const [found, setFound] = useState<string | null>(null)
  const [noCash, setNoCash] = useState(false)
  const [atStall, setAtStall] = useState(true)
  const [delivery, setDelivery] = useState<'standard' | 'express'>('standard')
  const [waiveFees, setWaiveFees] = useState(false)
  const [amountOff, setAmountOff] = useState('')
  const [payment, setPayment] = useState<NewOrderChoices['payment']>(rules.payMethods.includes('cod') ? 'cod' : 'upi')
  const looking = useRef(0)
  const linesField = useRef<HTMLInputElement>(null)
  const rows = useRef<HTMLUListElement>(null)
  const addItem = useRef<HTMLButtonElement>(null)
  const [removed, setRemoved] = useState('')
  const focus = useFocusOnceDrawn()
  const finished = useFinished()
  // The order this form placed before, when what it holds now is another one.
  const other = useRef<string | null>(null)

  const free = source === 'replacement'
  const handedOver = source === 'stall' && atStall
  const cod = rules.payMethods.includes('cod') && !handedOver && !noCash
  // Without cash on delivery, a sale handed over starts as paid in cash. For any other order nothing is chosen in its place: a parcel must not go out as paid for that nobody has paid.
  const paidBy = payment === 'cod' && !cod ? (handedOver ? 'cash' : null) : payment
  const express = place?.express
  const choices: NewOrderChoices = { source, delivery: express && delivery === 'express' ? 'express' : 'standard', handedOver, waiveFees, payment: paidBy, amountOff: amountOff.trim() ? (parseRupees(amountOff) ?? 0) : null }
  const priced = lines.map(({ item, quantity }) => ({ variantId: item.variantId, unitPrice: item.price, quantity, gstRule: item.gstRule, productId: item.productId, categoryId: item.categoryId, onSale: item.onSale }))
  const figures = newOrderFigures(priced, choices, { rules, offers, remote: Boolean(place?.remote) && !handedOver, stateCode: place?.stateCode, now })
  const t = figures.totals
  // A discount that covers the whole order leaves nothing to pay, whatever way was chosen.
  const nothingToPay = !free && lines.length > 0 && t.total === 0
  const past = pastLimits(figures, lines, choices, rules)
  const inOrder = new Map(lines.map((l) => [l.item.variantId, l.quantity]))

  const form = useAdminForm<NewOrderAnswer>(
    async (previous, data) => {
      const result = await createOrderAction(previous, data)
      if (!result.ok && result.place) setPlace(result.place)
      // Prices and stock as they are now, when either changed while the form was open.
      if (!result.ok && result.items) {
        const latest = new Map(result.items.map((item) => [item.variantId, item]))
        setLines((current) => current.map((l) => ({ ...l, item: latest.get(l.item.variantId) ?? { ...l.item, sellable: false } })))
      }
      return result
    },
    {
      onSuccess: (result) => {
        if (result.message) toast({ message: result.message })
        if (result.number) router.replace(`/admin/orders/${result.number}`)
      },
      about: () => other.current ?? '',
    },
  )

  /** The items change without a field of their own, so the form is told: a problem with them no longer stands. */
  function change(next: (current: Line[]) => Line[]) {
    setLines(next)
    fieldsFilled(linesField.current?.form, ['lines'])
  }

  function remove({ item }: Line, index: number) {
    change((current) => current.filter((l) => l.item.variantId !== item.variantId))
    setRemoved(`Removed ${inWords(item)}.`)
    // To the next item's Remove, or the one before it.
    focus(() => rows.current?.children[Math.min(index, lines.length - 2)]?.querySelector<HTMLElement>('[data-remove]') ?? addItem.current)
  }

  function add(item: OfficeItem) {
    setRemoved('')
    change((current) =>
      current.some((l) => l.item.variantId === item.variantId)
        ? current.map((l) => (l.item.variantId === item.variantId ? { item, quantity: Math.min(item.stock, l.quantity + 1) } : l))
        : [...current, { item, quantity: 1 }],
    )
  }

  function put(next: CustomerFields) {
    latest.current = next
    setCustomer(next)
  }
  const setAddress = (patch: Partial<AddressValue>) => put({ ...latest.current, address: { ...latest.current.address, ...patch } })

  /** Takes out what the customer found before brought, and fills in what this one has (`customerFields`). */
  function take(customer: CustomerFields | null, known: PinCheckResult | null = null) {
    const was = latest.current
    const next = customerFields(was, brought.current, customer)
    brought.current = customer
    put(next)
    if (next.address.pin !== was.address.pin) {
      setPlace(next.address.pin ? known : null)
      setFilled((n) => n + 1)
    }
    const changed = (Object.keys(EMPTY_ADDRESS) as (keyof AddressValue)[]).filter((field) => next.address[field] !== was.address[field])
    fieldsFilled(linesField.current?.form, next.email === was.email ? changed : ['email', ...changed])
  }

  /** Fills in what is known of a customer once their number is complete. */
  async function typedMobile(value: string) {
    setMobile(value)
    setFound(null)
    setNoCash(false)
    if (brought.current) take(null)
    const digits = value.replace(/\D/g, '')
    const request = ++looking.current
    if (free || digits.length < 10 || (digits.length > 10 && !/^(0|91)/.test(digits))) return
    const answer = await findCustomerAction(value).catch(() => null)
    if (request !== looking.current || !answer?.ok) return
    const customer = answer.customer
    if (!customer) return setFound('New customer.')
    setNoCash(customer.noCashOnDelivery)
    setFound(
      [
        `${customer.hasAccount ? 'Customer with an account' : 'Guest customer'}, ${customer.orders ? countLabel(customer.orders, 'order') : 'no orders yet'}.`,
        customer.address ? 'Check that the address is right for this order.' : null,
        customer.noCashOnDelivery ? 'Cash on delivery has been stopped for this customer.' : null,
      ]
        .filter(Boolean)
        .join(' '),
    )
    take({ email: customer.email, address: addressOf({ ...customer.address, fullName: customer.name }) }, answer.place)
  }

  // The answer to the first press was lost, and the form has been changed since: corrected, or filled in for the next customer.
  const placedBefore = form.result && !form.result.ok ? form.result.number : undefined

  if (free && !first) return <ReplacementFor source={source} onSource={setSource} refused={refused} />

  return (
    <OfficeForm onSubmit={form.onSubmit} noValidate className={styles.grid}>
      <input ref={linesField} type="hidden" name="lines" value={JSON.stringify(lines.map((l) => ({ variantId: l.item.variantId, quantity: l.quantity })))} />
      <input type="hidden" name="expectedTotal" value={t.total} />
      <input type="hidden" name="expectedArrives" value={(handedOver ? null : choices.delivery === 'express' ? express?.day : place?.standardDay) ?? ''} />
      <div className={styles.main}>
        {first ? (
          <>
            <input type="hidden" name="source" value="replacement" />
            <input type="hidden" name="replaces" value={first.number} />
            <input type="hidden" name="payment" value="cash" />
            <Notice tone="info">
              Replacement for order {first.number}, free of charge. The items leave stock, and a delivery note goes with them in place of an invoice.
            </Notice>
          </>
        ) : (
          <AdminSection title="How the order was received">
            <SourceField source={source} onSource={setSource} />
            {source === 'stall' ? (
              <Checkbox name="handedOver" label="The items have been handed over" hint="Nothing is dispatched, and no delivery is charged." checked={atStall} onChange={(e) => setAtStall(e.currentTarget.checked)} className={styles.tick} />
            ) : null}
          </AdminSection>
        )}

        <AdminSection title="Items" description={first ? itemsReplaced(first) : undefined} actions={<ItemSearch ref={addItem} inOrder={inOrder} onAdd={add} />}>
          <p role="status" className="visually-hidden">
            {removed}
          </p>
          {lines.length ? (
            <ul ref={rows} className={styles.lines}>
              {lines.map((line, index) => (
                <ItemRow
                  key={line.item.variantId}
                  line={line}
                  free={free}
                  onQuantity={(quantity) => change((current) => current.map((l) => (l.item.variantId === line.item.variantId ? { ...l, quantity } : l)))}
                  onRemove={() => remove(line, index)}
                />
              ))}
            </ul>
          ) : (
            <p className={styles.meta}>No items added yet.</p>
          )}
          {form.errors.lines && !form.problem ? (
            <p role="alert" className={styles.problem}>
              {form.errors.lines}
            </p>
          ) : null}
        </AdminSection>

        <AdminSection title="Customer">
          <div className={styles.fields}>
            <Field id="new-order-mobile" label="Mobile number" error={form.errors.mobile} hint={<span aria-live="polite">{found ?? (first ? (toMobile ? 'Delivery updates are sent to this number.' : 'For the courier to call the customer about the delivery.') : 'A customer with this number is found as you type.')}</span>}>
              {(p) => <TextInput {...p} name="mobile" type="tel" inputMode="tel" autoComplete="off" value={mobile} onChange={(e) => void typedMobile(e.target.value)} />}
            </Field>
            <Field id="new-order-email" label="Email address" optional error={form.errors.email} hint={`${free ? (toMobile ? 'For the confirmation.' : 'For the confirmation and delivery updates.') : toMobile ? 'For the confirmation and the GST invoice.' : 'For the confirmation, the GST invoice and delivery updates.'}${toMobile || whatsapp ? '' : ' Without it, no message can be sent to the customer.'}`}>
              {(p) => <TextInput {...p} name="email" type="email" autoComplete="off" maxLength={254} value={email} onChange={(e) => put({ ...latest.current, email: e.target.value })} />}
            </Field>
            {handedOver ? (
              <Field id="new-order-name" label="Full name" error={form.errors.fullName}>
                {(p) => <TextInput {...p} name="fullName" autoComplete="off" maxLength={80} value={address.fullName} onChange={(e) => setAddress({ fullName: e.target.value })} />}
              </Field>
            ) : null}
          </div>
          {whatsapp ? <Checkbox name="whatsappUpdates" label="The customer agreed to updates on WhatsApp" className={styles.tick} /> : null}
        </AdminSection>

        {handedOver ? null : (
          <AdminSection title="Delivery">
            <div className={styles.fields}>
              <OfficeAddress key={filled} idPrefix="new-order" value={address} onChange={setAddress} errors={form.errors} place={place} onPlace={setPlace} />
            </div>
            {place && !place.notServed ? (
              <RadioCardGroup legend="Delivery method" error={form.errors.deliveryMethod} className={styles.choice}>
                <RadioCard name="deliveryMethod" value="standard" checked={choices.delivery === 'standard'} onChange={() => setDelivery('standard')} title="Standard delivery" description={`Arrives ${place.standardArrives}`} />
                {express ? <RadioCard name="deliveryMethod" value="express" checked={choices.delivery === 'express'} onChange={() => setDelivery('express')} title="Express delivery" description={`Arrives ${express.arrives}`} /> : null}
              </RadioCardGroup>
            ) : null}
            {free ? null : <Checkbox name="waiveFees" label="Waive the delivery and cash on delivery fees" checked={waiveFees} onChange={(e) => setWaiveFees(e.currentTarget.checked)} className={styles.tick} />}
          </AdminSection>
        )}

        {free ? null : (
          <>
            <AdminSection title="Discount" description="A discount entered here replaces any current offer.">
              <div className={styles.fields}>
                <Field id="new-order-off" label="Amount off, in rupees" optional error={form.errors.amountOff}>
                  {(p) => <TextInput {...p} name="amountOff" inputMode="decimal" autoComplete="off" value={amountOff} onChange={(e) => setAmountOff(e.target.value)} />}
                </Field>
                {amountOff.trim() ? (
                  <Field id="new-order-why" label="Reason for the discount" hint="Kept in the office. The customer does not see it." error={form.errors.discountReason}>
                    {(p) => <TextInput {...p} name="discountReason" autoComplete="off" maxLength={300} />}
                  </Field>
                ) : null}
              </div>
            </AdminSection>

            <AdminSection title="Payment">
              {nothingToPay ? (
                <>
                  <input type="hidden" name="payment" value="cash" />
                  <p className={styles.meta}>The discount covers the whole order, so no payment is due.</p>
                </>
              ) : (
                <RadioCardGroup legend="How the order is paid" error={form.errors.payment}>
                  {cod ? <RadioCard name="payment" value="cod" checked={paidBy === 'cod'} onChange={() => setPayment('cod')} title="Cash on delivery" description="The courier collects the payment on delivery." /> : null}
                  {OFFICE_PAYMENTS.map((option) => (
                    <RadioCard key={option.value} name="payment" value={option.value} checked={paidBy === option.value} onChange={() => setPayment(option.value)} title={option.label} description="Already received">
                      {needsReference(option.value) && paidBy === option.value ? (
                        <Field id="new-order-reference" label="Payment reference (UTR)" error={form.errors.reference}>
                          {(p) => <TextInput {...p} name="reference" autoComplete="off" spellCheck={false} maxLength={64} />}
                        </Field>
                      ) : null}
                    </RadioCard>
                  ))}
                </RadioCardGroup>
              )}
            </AdminSection>
          </>
        )}
      </div>

      <section aria-labelledby="new-order-summary" className={styles.summary}>
        <h2 id="new-order-summary" className={styles.summaryTitle}>
          Order summary
        </h2>
        {lines.length ? (
        <dl className={styles.totals}>
          <div>
            <dt>{countLabel(t.itemCount, 'item')}</dt>
            <dd>
              <Price amount={t.subtotal} />
            </dd>
          </div>
          {figures.discount?.amount ? (
            <div>
              <dt>
                <Typeset text={figures.discount.label} />
              </dt>
              <dd className="price">&minus;<Price amount={figures.discount.amount} /></dd>
            </div>
          ) : null}
          {handedOver ? null : (
            <div>
              <dt>
                {t.delivery === 'express' ? 'Express delivery' : 'Delivery'}
                {figures.discount && t.deliveryDiscount ? (
                  <span className={styles.why}>
                    <Typeset text={figures.discount.label} />
                  </span>
                ) : null}
              </dt>
              <dd>{t.deliveryFee ? <Price amount={t.deliveryFee} /> : 'Free'}</dd>
            </div>
          )}
          {t.codFee ? (
            <div>
              <dt>Cash on delivery fee</dt>
              <dd>
                <Price amount={t.codFee} />
              </dd>
            </div>
          ) : null}
          <div className={styles.total}>
            <dt>Total</dt>
            <dd aria-live="polite">
              <Price amount={t.total} />
            </dd>
          </div>
        </dl>
        ) : null}
        <p className={styles.meta}>{!lines.length ? 'Add an item to see the total.' : free || nothingToPay ? 'Free of charge: the customer pays nothing.' : 'Inclusive of all taxes.'}</p>
        {past.length ? (
          <Notice tone="info" className={styles.past}>
            <Typeset text={`${past.join(' ')} You can still place this order.`} />
          </Notice>
        ) : null}
        <FormAlert form={form} summary />
        {placedBefore ? (
          <>
            <Button href={`/admin/orders/${placedBefore}`} onClick={finished} fullWidth>
              Open order {placedBefore}
            </Button>
            <Button
              variant="secondary"
              fullWidth
              loading={form.pending}
              loadingLabel="Placing order"
              onClick={(event) => {
                other.current = placedBefore
                event.currentTarget.form?.requestSubmit()
              }}
            >
              {free ? 'Send as another replacement' : 'Place as another order'}
            </Button>
          </>
        ) : (
          <Button type="submit" fullWidth loading={form.pending} loadingLabel="Placing order">
            {free ? 'Send the replacement' : 'Place order'}
          </Button>
        )}
      </section>
    </OfficeForm>
  )
}

function SourceField({ source, onSource }: { source: OfficeSource; onSource: (source: OfficeSource) => void }) {
  return (
    <div className={styles.fields}>
      <Field id="new-order-source" label="Source">
        {(p) => (
          <Select {...p} name="source" value={source} onChange={(e) => onSource(e.target.value as OfficeSource)}>
            {ORDER_SOURCES.filter((s) => s.value !== 'shop').map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </Select>
        )}
      </Field>
    </div>
  )
}

/** What staff read above the items a replacement starts with. */
function itemsReplaced({ lines, inReturn }: NonNullable<NewOrderFormProps['first']>): string {
  if (!lines.length) return inReturn ? 'Every item of this order is in a return. Add the items to send.' : 'Add the items to send.'
  return `${inReturn ? 'Items in a return are not included. ' : ''}Remove the items that are not being replaced.`
}

/** Replacement chosen on an empty form: the first order's number brings its customer and items. */
function ReplacementFor({ source, onSource, refused }: { source: OfficeSource; onSource: (source: OfficeSource) => void; refused: string | null }) {
  return (
    <form action="/admin/orders/new" className={styles.main}>
      <AdminSection title="How the order was received">
        <SourceField source={source} onSource={onSource} />
      </AdminSection>
      <AdminSection title="Original order" description="Its customer, address and items are copied to the replacement.">
        <div className={styles.fields}>
          <Field
            id="new-order-replaces"
            label="Order number"
            hint={`For example ${EXAMPLE_ORDER_NUMBER}`}
            error={refused ? 'No replacement can be sent for this order. Check its number: an unpaid or cancelled order cannot be replaced.' : undefined}
          >
            {(p) => <TextInput {...p} name="replaces" defaultValue={refused ?? ''} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={12} required />}
          </Field>
        </div>
        <Button type="submit" className={styles.tick}>
          Continue
        </Button>
      </AdminSection>
    </form>
  )
}

function ItemRow({ line: { item, quantity }, free, onQuantity, onRemove }: { line: Line; free: boolean; onQuantity: (quantity: number) => void; onRemove: () => void }) {
  const named = inWords(item)
  return (
    <li className={styles.line}>
      <Image src={item.image.src} alt="" width={96} height={120} sizes="56px" quality={60} className={styles.thumb} />
      <div className={styles.text}>
        <p className={styles.name}>{item.name}</p>
        <p className={styles.meta}>
          {item.colourName}, {item.sizeLabel}
        </p>
        {quantity > item.stock ? (
          <p className={styles.problem}>{item.stock ? `Only ${item.stock} in stock` : 'Out of stock'}</p>
        ) : (
          <p className={styles.meta}>{item.stock} in stock</p>
        )}
        <div className={styles.lineEnd}>
          <QuantityStepper value={quantity} max={Math.max(1, item.stock)} onChange={onQuantity} label={`Quantity of ${named}`} />
          <Button type="button" variant="text" data-remove onClick={onRemove}>
            Remove<span className="visually-hidden"> {named}</span>
          </Button>
        </div>
      </div>
      <Price amount={free ? 0 : item.price * quantity} />
    </li>
  )
}
