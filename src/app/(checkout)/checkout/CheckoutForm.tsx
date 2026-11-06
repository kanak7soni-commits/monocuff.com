'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition, type FormEvent, type KeyboardEvent } from 'react'
import { setGiftAction } from '@/app/actions/bag'
import { placeOrderAction, type PinCheckResult } from '@/app/actions/checkout'
import { addDays, formatWeekdayDate, istParts } from '@/lib/dates'
import { deliveryRowLabel } from '@/lib/order-summary'
import type { Totals } from '@/lib/pricing'
import { formatMobileInput } from '@/lib/sign-in'
import type { CartView } from '@/server/cart'
import type { CheckoutDefaults } from '@/server/checkout-defaults'
import { hourLabel } from '@/content/facts'
import { longestNoCostMonths, type ShopRules } from '@/lib/shop-rules'
import { notIncludedNote, unavailableRefusal } from '@/lib/no-longer-available'
import { totalChangedRefusal } from '@/lib/checkout-changes'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Notice } from '@/ui/Notice'
import { OrderSummary } from '@/ui/OrderSummary'
import { Price } from '@/ui/Price'
import { PIN_STORAGE_KEY, readRememberedPin } from '@/ui/PinCheck'
import { RadioCard, RadioCardGroup } from '@/ui/RadioCard'
import { SignInLink } from '@/ui/SignInDrawer/SignInLink'
import { Textarea } from '@/ui/Textarea'
import { TextInput } from '@/ui/TextInput'
import { AddressFields, EMPTY_ADDRESS, PIN_FORMAT_ERROR, usePinLookup, type AddressValue } from './AddressFields'
import { markOrderPlaced } from './EmptyBag'
import {
  effectiveMethod,
  looksLikeUpiId,
  methodAvailability,
  paymentInput,
  PaymentOptions,
  UPI_ID_ERROR,
  type PaymentMethodKey,
  type PaymentState,
} from './PaymentOptions'
import pageStyles from './checkout-page.module.css'
import styles from './checkout-form.module.css'

export type { PaymentMethodKey }

export interface CheckoutFormProps {
  cart: CartView
  /** The bag priced for each delivery method (express adds its fee). */
  totalsByMethod: { standard: Totals; express: Totals }
  defaults: CheckoutDefaults
  /** The lookup for the saved address's PIN code, done on the server. */
  initialPin: PinCheckResult | null
  /** From ?pay= ("Pay with UPI" in the bag). */
  initialMethod: PaymentMethodKey | null
  netbankingBanks: string[]
  emiBanks: string[]
  /** The server's clock (ISO), for "Arrives tomorrow" and the express cut-off. */
  now: string
  /** The store's rules now (Settings, Policies and Delivery): the payment limits, EMI and the express cut-off. */
  rules: ShopRules
  /** What the page states from the store's settings. */
  words: CheckoutWords
}

/** What checkout states from the store's live settings. */
export interface CheckoutWords {
  /** "Free returns within 30 days" */
  returnDays: number
  /** The longest gift note, in characters. */
  giftNoteCharacters: number
  /** "Send me Letters from the atelier" */
  newsletterTitle: string
}

/** Server field error keys in the order the fields appear, with the element each one focuses and its label. */
const FIELDS: readonly { key: string; id: string; label: string }[] = [
  { key: 'mobile', id: 'co-mobile', label: 'Mobile number' },
  { key: 'email', id: 'co-email', label: 'Email address' },
  { key: 'address.fullName', id: 'co-name', label: 'Full name' },
  { key: 'address.pin', id: 'co-pin', label: 'PIN code' },
  { key: 'address.line1', id: 'co-line1', label: 'Flat, house no., building' },
  { key: 'address.line2', id: 'co-line2', label: 'Street, area, locality' },
  { key: 'address.landmark', id: 'co-landmark', label: 'Landmark' },
  { key: 'address.city', id: 'co-city', label: 'City' },
  { key: 'address.stateCode', id: 'co-state', label: 'State' },
  { key: 'billingAddress.fullName', id: 'bill-name', label: 'Billing name' },
  { key: 'billingAddress.pin', id: 'bill-pin', label: 'Billing PIN code' },
  { key: 'billingAddress.line1', id: 'bill-line1', label: 'Billing flat, house no., building' },
  { key: 'billingAddress.line2', id: 'bill-line2', label: 'Billing street, area, locality' },
  { key: 'billingAddress.landmark', id: 'bill-landmark', label: 'Billing landmark' },
  { key: 'billingAddress.city', id: 'bill-city', label: 'Billing city' },
  { key: 'billingAddress.stateCode', id: 'bill-state', label: 'Billing state' },
  { key: 'gstin', id: 'co-gstin', label: 'GSTIN' },
  { key: 'deliveryMethod', id: 'co-dm-standard', label: 'Delivery method' },
  { key: 'giftNote', id: 'co-note', label: 'Gift note' },
  { key: 'payment', id: 'co-pm-', label: 'Payment' },
  { key: 'payment.method', id: 'co-pm-', label: 'Payment' },
  { key: 'payment.upiId', id: 'co-upi', label: 'UPI ID' },
  { key: 'payment.bank', id: 'co-bank', label: 'Bank' },
  { key: 'payment.months', id: 'co-pm-emi', label: 'EMI plan' },
]

/** "Arrives tomorrow, Monday 26 October, when you order by 1 pm" (Checkout board), with the store's cut-off hour. */
function expressDescription(arrives: string, now: Date, cutoffHour: number): string {
  const ist = istParts(now)
  const beforeCutoff = ist.weekday !== 0 && ist.hour < cutoffHour
  if (!beforeCutoff) return `Arrives ${arrives}`
  const cutoff = hourLabel(cutoffHour)
  if (arrives === formatWeekdayDate(addDays(now, 1))) return `Arrives tomorrow, ${arrives}, when you order by ${cutoff}`
  return `Arrives ${arrives}, when you order by ${cutoff}`
}

function rememberPin(pin: string) {
  try {
    window.localStorage.setItem(PIN_STORAGE_KEY, pin)
  } catch {
    // Storage blocked: nothing to remember.
  }
}

/**
 * The checkout form (Checkout and MCheckout boards). Contact, delivery and payment in one form;
 * the order is placed with placeOrderAction, whose field errors are shown by the fields they
 * concern, with focus moved to the first and a summary by the button.
 */
export function CheckoutForm({
  cart,
  totalsByMethod,
  defaults,
  initialPin,
  initialMethod,
  netbankingBanks,
  emiBanks,
  now: nowIso,
  rules,
  words,
}: CheckoutFormProps) {
  const router = useRouter()
  const now = new Date(nowIso)

  const [mobile, setMobile] = useState(defaults.mobile)
  const [email, setEmail] = useState(defaults.email)
  const [whatsappUpdates, setWhatsappUpdates] = useState(defaults.whatsappUpdates)
  const [newsletter, setNewsletter] = useState(false)
  const [address, setAddress] = useState<AddressValue>(defaults.address ?? EMPTY_ADDRESS)
  const [billingSame, setBillingSame] = useState(true)
  const [billing, setBilling] = useState<AddressValue>(EMPTY_ADDRESS)
  const [gstOpen, setGstOpen] = useState(false)
  const [gstin, setGstin] = useState('')
  const [deliveryChoice, setDeliveryChoice] = useState<'standard' | 'express'>('standard')
  const [giftWrap, setGiftWrap] = useState(cart.giftWrap)
  const [giftNote, setGiftNote] = useState(cart.giftNote ?? '')
  const [payment, setPayment] = useState<PaymentState>({
    method: initialMethod ?? 'upi',
    upiFlow: 'collect',
    upiId: '',
    bank: netbankingBanks[0] ?? '',
    emiBank: emiBanks[0] ?? '',
    emiMonths: longestNoCostMonths(rules),
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<{
    message: string
    fields: { id: string; label: string }[]
    toBag: boolean
    /** Pieces shown that became unavailable while paying (spec/SIDES.md §13.3), with the new total (null: nothing left to order). */
    unavailable?: { names: string[]; total: number | null }
    /** The total changed since the page was drawn (a fee or price changed in the office): the total now. */
    totalNow?: number
  } | null>(null)
  const [focusTarget, setFocusTarget] = useState<{ id: string } | null>(null)
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [placing, startPlacing] = useTransition()
  const [giftSaving, startGiftSaving] = useTransition()
  const errorRef = useRef<HTMLDivElement>(null)

  const delivery = usePinLookup(initialPin)
  const billingLookup = usePinLookup(null)

  // A bag to check out: an earlier cash-on-delivery order no longer stands in for the empty-bag redirect.
  useEffect(() => markOrderPlaced(false), [])

  // A PIN code checked on a product page (remembered in this browser) fills in the address.
  useEffect(() => {
    if (defaults.address?.pin) return
    const remembered = readRememberedPin()
    if (!remembered) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading browser storage after hydration
    setAddress((a) => (a.pin ? a : { ...a, pin: remembered }))
    void delivery.check(remembered).then((found) => {
      if (found) setAddress((a) => (a.pin === remembered ? { ...a, city: found.city ?? a.city, stateCode: found.stateCode ?? a.stateCode } : a))
    })
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!focusTarget) return
    const el = document.getElementById(focusTarget.id) ?? errorRef.current
    el?.focus()
    el?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [focusTarget])

  const pinInfo = delivery.info && delivery.pin === address.pin ? delivery.info : null
  const expressOffered = Boolean(pinInfo?.express)
  const deliveryMethod = deliveryChoice === 'express' && expressOffered ? 'express' : 'standard'
  const totals = totalsByMethod[deliveryMethod]
  const available = methodAvailability(totals.total, true, rules)
  const method = effectiveMethod(payment, available)
  const arrives = deliveryMethod === 'express' ? pinInfo?.express?.arrives : pinInfo?.standardArrives
  const deliveryLabel = arrives ? deliveryRowLabel(deliveryMethod, arrives) : deliveryMethod === 'express' ? 'Express delivery' : 'Delivery'

  function clearError(...keys: string[]) {
    if (!keys.some((k) => errors[k])) return
    setErrors((e) => {
      const next = { ...e }
      for (const k of keys) delete next[k]
      return next
    })
  }

  function updateAddress(patch: Partial<AddressValue>) {
    setAddress((a) => ({ ...a, ...patch }))
    clearError(...Object.keys(patch).map((k) => `address.${k}`))
  }

  function updateBilling(patch: Partial<AddressValue>) {
    setBilling((a) => ({ ...a, ...patch }))
    clearError(...Object.keys(patch).map((k) => `billingAddress.${k}`))
  }

  function onPinInput(target: 'delivery' | 'billing', pin: string) {
    const lookup = target === 'delivery' ? delivery : billingLookup
    const set = target === 'delivery' ? setAddress : setBilling
    const prefix = target === 'delivery' ? 'address' : 'billingAddress'
    set((a) => ({ ...a, pin }))
    clearError(`${prefix}.pin`, `${prefix}.stateCode`, `${prefix}.city`)
    if (pin.length < 6) {
      lookup.clear()
      return
    }
    void lookup.check(pin).then((found) => {
      if (!found) return
      set((a) => (a.pin === pin ? { ...a, city: found.city ?? a.city, stateCode: found.stateCode ?? a.stateCode } : a))
      if (target === 'delivery') rememberPin(pin)
    })
  }

  function onPinBlur(target: 'delivery' | 'billing') {
    const value = target === 'delivery' ? address.pin : billing.pin
    const lookup = target === 'delivery' ? delivery : billingLookup
    if (value.length > 0 && value.length < 6) lookup.incomplete(value)
  }

  function toggleGiftWrap(wrap: boolean) {
    setGiftWrap(wrap)
    clearError('giftNote')
    startGiftSaving(async () => {
      const result = await setGiftAction(wrap, giftNote.trim() || null).catch(() => null)
      if (!result?.ok) setGiftWrap(!wrap)
    })
  }

  /*
   * The sign-in drawer is drawn into the page body, but React passes its events up through this
   * form all the same; they belong to the drawer's own form and are left alone.
   */
  function fromThisForm(event: { target: EventTarget; currentTarget: HTMLFormElement }) {
    return event.target instanceof Node && event.currentTarget.contains(event.target)
  }

  // Enter in a field moves on rather than placing the order: only the button places it.
  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (!fromThisForm(event)) return
    const target = event.target as HTMLElement
    if (event.key === 'Enter' && target instanceof HTMLInputElement && target.type !== 'checkbox' && target.type !== 'radio') {
      event.preventDefault()
    }
  }

  function showErrors(fieldErrors: Record<string, string>, message: string) {
    const merged = { ...fieldErrors }
    // The server checks the UPI ID only once everything else is right; say so now as well.
    if (method === 'upi' && payment.upiFlow === 'collect' && !looksLikeUpiId(payment.upiId)) merged['payment.upiId'] ??= UPI_ID_ERROR
    if (address.pin && address.pin.length < 6) merged['address.pin'] ??= PIN_FORMAT_ERROR
    if (merged.gstin) setGstOpen(true)
    const listed = FIELDS.filter((f) => merged[f.key]).map((f) => ({
      id: f.id.endsWith('pm-') ? `${f.id}${method}` : f.id,
      label: f.label,
    }))
    const unique = listed.filter((f, i) => listed.findIndex((g) => g.label === f.label) === i)
    setErrors(merged)
    setFormError({ message, fields: unique, toBag: false })
    setFocusTarget({ id: unique[0]?.id ?? '' })
  }

  function placeOrder(event: FormEvent<HTMLFormElement>) {
    if (event.target !== event.currentTarget) return
    event.preventDefault()
    if (placing) return
    setFormError(null)
    const input = {
      mobile,
      email,
      whatsappUpdates,
      newsletter,
      address: { ...address, landmark: address.landmark.trim() || null },
      billingSame,
      billingAddress: billingSame ? null : { ...billing, landmark: billing.landmark.trim() || null },
      gstin: gstOpen && gstin.trim() ? gstin.trim() : null,
      deliveryMethod,
      giftNote: giftWrap ? giftNote.trim() || null : null,
      payment: paymentInput(payment, method),
      // What this page shows, so a piece that became unavailable meanwhile is caught before anything is charged (§13.3).
      expected: { lines: cart.lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })), total: totals.total },
    }
    startPlacing(async () => {
      // Only cash on delivery empties the bag at once (see EmptyBag).
      markOrderPlaced(method === 'cod')
      let result: Awaited<ReturnType<typeof placeOrderAction>>
      try {
        result = await placeOrderAction(input)
      } catch {
        result = { ok: false, message: 'We could not place your order just now. Please check your connection and try again.' }
      }
      if (!result.ok) {
        markOrderPlaced(false)
        if (result.fieldErrors && Object.keys(result.fieldErrors).length) {
          showErrors(result.fieldErrors, result.message)
        } else if (result.unavailable) {
          // Nothing was reserved or charged; the page shows the new summary and total (the action refreshed it).
          setErrors({})
          setFormError({ message: result.message, fields: [], toBag: false, unavailable: result.unavailable })
          setFocusTarget({ id: 'co-form-error' })
        } else if (result.changed && !result.changed.lines) {
          // Nothing was reserved or charged; the page shows the new total on Pay (the action refreshed it).
          setErrors({})
          setFormError({ message: result.message, fields: [], toBag: false, totalNow: result.changed.total })
          setFocusTarget({ id: 'co-form-error' })
        } else {
          setErrors({})
          setFormError({ message: result.message, fields: [], toBag: /bag/i.test(result.message) })
          setFocusTarget({ id: 'co-form-error' })
        }
        return
      }
      rememberPin(address.pin)
      const { next, orderNumber, paymentId } = result
      if (next.kind === 'complete') router.push(`/order/${orderNumber}`)
      else if (next.kind === 'redirect') window.location.assign(next.url)
      else router.push(`/checkout/pay/${paymentId}`)
    })
  }

  const recapReady = address.fullName.trim() && address.line1.trim() && pinInfo
  // "Pay ₹88,300" (Checkout and MCheckout boards, DESIGN.md §9); cash on delivery has nothing to pay now.
  const payLabel =
    method === 'cod' ? (
      'Place order'
    ) : (
      <span>
        Pay <Price amount={totals.total} className={styles.buttonPrice} />
      </span>
    )

  const summary = (id: string) => (
    <OrderSummary id={id} lines={cart.lines} totals={totals} deliveryLabel={deliveryLabel} giftWrap={giftWrap} />
  )

  // Pieces in the bag whose side is turned off are left out of the order and the summary; a quiet note
  // says so, always in view (SIDES.md §13.2). Nothing has failed, so it is not an alert.
  const notIncluded = cart.unavailable.length ? notIncludedNote(cart.unavailable.map((line) => line.name)) : null
  const note = (className: string | undefined) =>
    notIncluded ? (
      <p className={className}>
        <Icon name="info" size={16} strokeWidth={1.4} />
        <span>{notIncluded}</span>
      </p>
    ) : null

  return (
    <>
      <div className={pageStyles.summaryBar}>
        <button
          type="button"
          className={pageStyles.summaryToggle}
          aria-expanded={summaryOpen}
          aria-controls="co-summary-phone"
          onClick={() => setSummaryOpen((open) => !open)}
        >
          <span className={pageStyles.summaryToggleLabel}>
            {summaryOpen ? 'Hide order summary' : 'Show order summary'}
            <Icon name="chevron-down" size={14} className={pageStyles.chevron} />
          </span>
          <Price amount={totals.total} className={pageStyles.summaryTotal} />
        </button>
        <div id="co-summary-phone" hidden={!summaryOpen} className={pageStyles.summaryPanel}>
          {summary('order-summary-phone')}
        </div>
      </div>
      {note(pageStyles.notIncludedBar)}

      <div className={pageStyles.page}>
        <h1 className={pageStyles.title}>Checkout</h1>
        <div className={pageStyles.layout}>
          <form className={styles.form} noValidate onSubmit={placeOrder} onKeyDown={onKeyDown}>
            {/* 1. Contact */}
            <section aria-labelledby="h-contact" className={styles.section}>
              <div className={styles.sectionHead}>
                <h2 id="h-contact" className={styles.h2}>
                  <span className={`${styles.step} num`} aria-hidden="true">
                    1
                  </span>
                  Contact
                </h2>
                {defaults.userId ? (
                  <p className={styles.account}>{defaults.firstName ? `Signed in as ${defaults.firstName}` : 'Signed in'}</p>
                ) : (
                  <p className={styles.account}>
                    Have an account? <SignInLink next="/checkout" />
                  </p>
                )}
              </div>
              <div className={styles.pairWide}>
                <Field
                  id="co-mobile"
                  label="Mobile number"
                  error={errors.mobile}
                  hint={<span className={styles.balance}>For delivery updates and the code you will share at handover</span>}
                >
                  {(control) => (
                    <TextInput
                      {...control}
                      prefix="+91"
                      type="tel"
                      inputMode="numeric"
                      autoComplete="tel-national"
                      maxLength={16}
                      value={mobile}
                      onChange={(event) => {
                        setMobile(event.target.value)
                        clearError('mobile')
                      }}
                      onBlur={() => setMobile((m) => formatMobileInput(m))}
                      className="num"
                    />
                  )}
                </Field>
                <Field
                  id="co-email"
                  label="Email address"
                  error={errors.email}
                  hint={<span className={styles.balance}>For your order confirmation and GST invoice</span>}
                >
                  {(control) => (
                    <TextInput
                      {...control}
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      spellCheck={false}
                      value={email}
                      onChange={(event) => {
                        setEmail(event.target.value)
                        clearError('email')
                      }}
                    />
                  )}
                </Field>
              </div>
              <div className={styles.checks}>
                <Checkbox
                  id="co-whatsapp"
                  label="Send me order updates on WhatsApp"
                  checked={whatsappUpdates}
                  onChange={(event) => setWhatsappUpdates(event.currentTarget.checked)}
                />
                <Checkbox
                  id="co-newsletter"
                  label={`Send me ${words.newsletterTitle}`}
                  checked={newsletter}
                  onChange={(event) => setNewsletter(event.currentTarget.checked)}
                />
              </div>
            </section>

            {/* 2. Delivery */}
            <section aria-labelledby="h-delivery" className={styles.section}>
              <h2 id="h-delivery" className={styles.h2}>
                <span className={`${styles.step} num`} aria-hidden="true">
                  2
                </span>
                Delivery
              </h2>
              <h3 className={styles.h3}>Delivery address</h3>
              <AddressFields
                idPrefix="co"
                errorKey="address"
                value={address}
                onChange={updateAddress}
                onPinInput={(pin) => onPinInput('delivery', pin)}
                onPinBlur={() => onPinBlur('delivery')}
                lookup={delivery}
                errors={errors}
              />

              <div className={styles.extras}>
                <Checkbox
                  id="co-billing-same"
                  label="Billing address is the same"
                  checked={billingSame}
                  onChange={(event) => setBillingSame(event.currentTarget.checked)}
                />
                {billingSame ? null : (
                  <div className={styles.billing} role="group" aria-labelledby="h-billing">
                    <h3 id="h-billing" className={styles.h3}>
                      Billing address
                    </h3>
                    <AddressFields
                      idPrefix="bill"
                      errorKey="billingAddress"
                      value={billing}
                      onChange={updateBilling}
                      onPinInput={(pin) => onPinInput('billing', pin)}
                      onPinBlur={() => onPinBlur('billing')}
                      lookup={billingLookup}
                      errors={errors}
                    />
                  </div>
                )}

                <button
                  type="button"
                  className={styles.disclosure}
                  aria-expanded={gstOpen}
                  aria-controls="co-gst"
                  onClick={() => setGstOpen((open) => !open)}
                >
                  <Icon name={gstOpen ? 'minus' : 'plus'} size={14} />
                  <span className={styles.disclosureLabel}>Add a GSTIN for a business invoice</span>
                  <span className={styles.muted}>(optional)</span>
                </button>
                <div id="co-gst" hidden={!gstOpen} className={styles.gst}>
                  <Field id="co-gstin" label="GSTIN" error={errors.gstin} hint="15 characters, as on your GST certificate">
                    {(control) => (
                      <TextInput
                        {...control}
                        value={gstin}
                        onChange={(event) => {
                          setGstin(event.target.value.toUpperCase().replace(/\s/g, ''))
                          clearError('gstin')
                        }}
                        autoComplete="off"
                        autoCapitalize="characters"
                        spellCheck={false}
                        maxLength={15}
                      />
                    )}
                  </Field>
                </div>
              </div>

              <RadioCardGroup legend="Delivery method" error={errors.deliveryMethod} className={styles.methods}>
                <RadioCard
                  id="co-dm-standard"
                  name="co-delivery"
                  value="standard"
                  checked={deliveryMethod === 'standard'}
                  onChange={() => setDeliveryChoice('standard')}
                  title="Standard delivery"
                  description={pinInfo?.standardArrives ? `Arrives ${pinInfo.standardArrives}` : 'Enter your PIN code to see the delivery date'}
                  aside={<Price amount={totalsByMethod.standard.deliveryFee} />}
                />
                {pinInfo?.express ? (
                  <RadioCard
                    id="co-dm-express"
                    name="co-delivery"
                    value="express"
                    checked={deliveryMethod === 'express'}
                    onChange={() => setDeliveryChoice('express')}
                    title="Express delivery"
                    description={expressDescription(pinInfo.express.arrives, now, rules.expressCutoffHour)}
                    aside={<Price amount={pinInfo.express.fee} />}
                  />
                ) : null}
              </RadioCardGroup>

              <div className={styles.gift} aria-busy={giftSaving || undefined}>
                <div className={styles.giftRow}>
                  <Checkbox
                    id="co-gift"
                    label={
                      <>
                        Wrap as a gift, with a handwritten card and no prices inside<span className="visually-hidden">. Free</span>
                      </>
                    }
                    checked={giftWrap}
                    onChange={(event) => toggleGiftWrap(event.currentTarget.checked)}
                  />
                  <span className={styles.free} aria-hidden="true">
                    Free
                  </span>
                </div>
                {giftWrap ? (
                  <Field
                    id="co-note"
                    label="Gift note"
                    optional
                    error={errors.giftNote}
                    hint="Written by hand on a card. No prices are included in the parcel."
                  >
                    {(control) => (
                      <Textarea
                        {...control}
                        value={giftNote}
                        onChange={(event) => {
                          setGiftNote(event.target.value)
                          clearError('giftNote')
                        }}
                        maxLength={words.giftNoteCharacters}
                        rows={3}
                      />
                    )}
                  </Field>
                ) : null}
              </div>
            </section>

            {/* 3. Payment */}
            <section aria-labelledby="h-payment" className={styles.section}>
              <h2 id="h-payment" className={styles.h2}>
                <span className={`${styles.step} num`} aria-hidden="true">
                  3
                </span>
                Payment
              </h2>
              <PaymentOptions
                value={{ ...payment, method }}
                onChange={(next) => {
                  setPayment(next)
                  clearError('payment', 'payment.upiId', 'payment.bank', 'payment.months', 'payment.method')
                }}
                total={totals.total}
                allowCod
                netbankingBanks={netbankingBanks}
                emiBanks={emiBanks}
                errors={errors}
                idPrefix="co"
                legend={<span className="visually-hidden">How you would like to pay</span>}
                rules={rules}
              />

              {recapReady ? (
                <dl className={styles.recap}>
                  <dt>Deliver to</dt>
                  <dd>
                    <span>
                      {address.fullName.trim()}, {address.line1.trim()}
                    </span>
                    <span>
                      {[address.line2.trim(), `${address.city.trim()} ${address.pin}`].filter(Boolean).join(', ')}
                    </span>
                  </dd>
                  <dt>Arrives</dt>
                  <dd>
                    {arrives}
                    {giftWrap ? (giftNote.trim() ? ', gift-wrapped with your note' : ', gift-wrapped') : ''}
                  </dd>
                </dl>
              ) : null}

              {formError ? (
                <div id="co-form-error" ref={errorRef} tabIndex={-1} className={styles.formError}>
                  <Notice tone="error" title={formError.fields.length ? 'Some details are missing or need correcting.' : undefined}>
                    {formError.fields.length ? (
                      <ul className={styles.errorList}>
                        {formError.fields.map((f) => (
                          <li key={f.id}>
                            <a
                              href={`#${f.id}`}
                              onClick={(event) => {
                                event.preventDefault()
                                setFocusTarget({ id: f.id })
                              }}
                            >
                              {f.label}
                            </a>
                          </li>
                        ))}
                      </ul>
                    ) : formError.unavailable ? (
                      <UnavailableRefusal names={formError.unavailable.names} total={formError.unavailable.total} />
                    ) : formError.totalNow !== undefined ? (
                      <TotalChangedRefusal total={formError.totalNow} />
                    ) : (
                      <>
                        {formError.message}
                        {formError.toBag ? (
                          <>
                            {' '}
                            <Link href="/bag">Review your bag</Link>
                          </>
                        ) : null}
                      </>
                    )}
                  </Notice>
                </div>
              ) : null}
            </section>

            {/* Below 1080 px the button stays at the foot of the screen while the form is in view (MCheckout board). */}
            <div className={styles.payBar}>
              {formError?.unavailable && formError.unavailable.total === null ? (
                // Nothing left to order (§13.3): the way back to the bag instead of Pay.
                <Button href="/bag" variant="secondary" size="lg" fullWidth>
                  Back to bag
                </Button>
              ) : (
                <Button
                  type="submit"
                  size="lg"
                  fullWidth
                  loading={placing}
                  loadingLabel="Placing your order"
                  icon={<Icon name="lock" size={16} />}
                >
                  {payLabel}
                </Button>
              )}
              <p id="co-terms" className={styles.terms}>
                By placing your order you agree to our <Link href="/legal/terms">Terms of sale</Link> and{' '}
                <Link href="/legal/privacy">Privacy policy</Link>.
              </p>
            </div>
          </form>

          <aside aria-label="Your order" className={pageStyles.aside}>
            {summary('order-summary')}
            {note(pageStyles.notIncluded)}
            <p className={pageStyles.returns}>
              <Icon name="return" size={16} />
              Free returns within {words.returnDays} days, with doorstep pickup
            </p>
          </aside>
        </div>
      </div>
    </>
  )
}


/** "The Reading Coat is no longer available, so it is not part of this order. Your total is now ₹68,500. No money has been taken." */
function UnavailableRefusal({ names, total }: { names: string[]; total: number | null }) {
  const words = unavailableRefusal(names, total)
  return (
    <>
      {words.lead}
      {words.total !== null ? <Price amount={words.total} /> : null}
      {words.tail}
    </>
  )
}

/** "Your total is now ₹20,000. No money has been taken. Please check your order and place it again." */
function TotalChangedRefusal({ total }: { total: number }) {
  const words = totalChangedRefusal(total)
  return (
    <>
      {words.lead}
      <Price amount={words.total} />
      {words.tail}
    </>
  )
}
