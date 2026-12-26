'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition, type FormEvent } from 'react'

import { placeOrderAction, type PinCheckResult } from '@/app/actions/checkout'
import { addDays, formatWeekdayDate, hourLabel } from '@/lib/dates'
import { MAX_INSTRUCTIONS } from '@/lib/order-limits'
import { deliveryRowLabel } from '@/lib/order-summary'
import { codAtPin } from '@/lib/pay-methods'
import { placeFor } from '@/lib/pin-code'
import { returnsLine, type ReturnTerms } from '@/lib/return-terms'
import { formatMobileInput } from '@/lib/sign-in'
import type { CartView } from '@/server/cart'
import type { CheckoutDefaults, CheckoutTotals } from '@/server/checkout-defaults'
import type { ShopRules } from '@/lib/shop-rules'
import { goneItem, notIncludedNote, unavailableRefusal } from '@/lib/no-longer-available'
import { ORDER_ANSWER_LOST, totalChangedRefusal } from '@/lib/checkout-changes'
import { broughtAlong, carry, leaveFor } from '@/ui/after-update'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { DiscountCode } from '@/ui/DiscountCode'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Notice } from '@/ui/Notice'
import { oldPage } from '@/ui/old-page'
import { OrderSummary } from '@/ui/OrderSummary'
import { Price } from '@/ui/Price'
import { rememberedPin, rememberPin } from '@/ui/PinCheck/remembered'
import { pinnedBar } from '@/ui/PinnedBar'
import { RadioCard, RadioCardGroup } from '@/ui/RadioCard'
import { ShopForm } from '@/ui/ShopForm'
import { wasSentEarly } from '@/ui/ShopForm/early-press'
import { SignInLink } from '@/ui/SignInDrawer/SignInLink'
import { Textarea } from '@/ui/Textarea'
import { TextInput } from '@/ui/TextInput'
import { Typeset } from '@/ui/Typeset'
import { useWhenHidden } from '@/ui/useWhenHidden'
import { AddressFields, EMPTY_ADDRESS, PIN_FORMAT_ERROR, usePinLookup, type AddressValue } from './AddressFields'
import { markOrderPlaced } from './EmptyBag'
import {
  effectiveMethod,
  looksLikeUpiId,
  NO_METHOD,
  paymentInput,
  PaymentOptions,
  UPI_ID_ERROR,
  usableMethods,
  type PaymentMethodKey,
  type PaymentState,
} from './PaymentOptions'
import pageStyles from './checkout-page.module.css'
import styles from './checkout-form.module.css'


export interface CheckoutFormProps {
  cart: CartView
  /**
   * The bag priced for each delivery method offered (express only while it is switched on) and each
   * payment method (cash on delivery adds its fee), by totals() as the order will be.
   */
  totalsByMethod: CheckoutTotals
  defaults: CheckoutDefaults
  /** The lookup for the saved address's PIN code, done on the server. */
  initialPin: PinCheckResult | null
  /** From ?pay= ("Pay with UPI" in the bag). */
  initialMethod: PaymentMethodKey | null
  netbankingBanks: string[]
  /** The server's clock (ISO), for "Arrives tomorrow" and the express cut-off. */
  now: string
  /** The store's rules now (Settings, Policies and Delivery): the payment limits, the cash on delivery fee and the express cut-off. */
  rules: ShopRules
  /** What the page states from the store's settings. */
  words: CheckoutWords
}

/** What checkout states from the store's live settings. */
export interface CheckoutWords {
  /** "Free returns within 15 days, with doorstep pickup" */
  returnTerms: ReturnTerms
  /** The newsletter's name and its line (Site, Menus and footer), as the footer and the account state them; null while it is not offered here. */
  newsletter: { title: string; text: string } | null
  /** Whether order updates on WhatsApp are offered: WhatsApp is (Settings, Contact and legal), and messages are sent there. */
  whatsapp: boolean
  /** What the mobile number is for: updates and the delivery code, or the courier's calls. */
  mobileHint: string
  /** The optional parts offered (Settings, Policies): delivery instructions, and a GSTIN. */
  instructions: boolean
  gstin: boolean
  /** The cards accepted, as the footer's payment methods name them (Site, Menus and footer); null when they name none. */
  cards: string | null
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
  { key: 'deliveryInstructions', id: 'co-instructions', label: 'Delivery instructions' },
  { key: 'deliveryMethod', id: 'co-dm-standard', label: 'Delivery method' },
  { key: 'payment', id: 'co-pm-', label: 'Payment method' },
  { key: 'payment.method', id: 'co-pm-', label: 'Payment method' },
  { key: 'payment.upiId', id: 'co-upi', label: 'UPI ID' },
  { key: 'payment.bank', id: 'co-bank', label: 'Bank' },
]

/** "Arrives tomorrow, Monday 26 October, when you order by 1 pm" (Checkout board), with the store's cut-off hour. */
function expressDescription({ arrives, sameDay }: { arrives: string; sameDay: boolean }, now: Date, cutoffHour: number): string {
  if (!sameDay) return `Arrives ${arrives}`
  const cutoff = hourLabel(cutoffHour)
  if (arrives === formatWeekdayDate(addDays(now, 1))) return `Arrives tomorrow, ${arrives}, when you order by ${cutoff}`
  return `Arrives ${arrives}, when you order by ${cutoff}`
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
  const [billingSame, setBillingSame] = useState(!defaults.billing)
  const [billing, setBilling] = useState<AddressValue>(defaults.billing ?? EMPTY_ADDRESS)
  const [gstOpen, setGstOpen] = useState(words.gstin && defaults.gstin !== '')
  const [gstin, setGstin] = useState(defaults.gstin)
  const [instructions, setInstructions] = useState(defaults.instructions)
  const [deliveryChoice, setDeliveryChoice] = useState<'standard' | 'express'>('standard')

  const [payment, setPayment] = useState<PaymentState>({
    method: initialMethod ?? rules.payMethods[0] ?? 'card',
    upiFlow: 'collect',
    upiId: '',
    bank: netbankingBanks[0] ?? '',
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<{
    message: string
    /** The fields to correct when Pay was pressed, each with the errors it stands for. */
    fields: { id: string; label: string; keys: string[] }[]
    toBag: boolean
    /** Pieces shown that became unavailable while paying (spec/SIDES.md §13.3), with the new total (null: nothing left to order). */
    unavailable?: { names: string[]; total: number | null }
    /** The total changed since the page was drawn (a fee or price changed in the office): the total now. */
    totalNow?: number
    /** Why the discount code no longer counts, said before the new total. */
    reason?: string
  } | null>(null)
  const [focusTarget, setFocusTarget] = useState<{ id: string } | null>(null)
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [placing, startPlacing] = useTransition()
  const errorRef = useRef<HTMLDivElement>(null)

  // Kept between visits: the address and choices, for the next order. Not what was wrong with the last one.
  useWhenHidden(() => {
    setErrors({})
    setFormError(null)
    setFocusTarget(null)
  })

  const delivery = usePinLookup(initialPin)
  const billingLookup = usePinLookup(null)

  // A bag to check out: an earlier cash-on-delivery order no longer stands in for the empty-bag redirect.
  useEffect(() => markOrderPlaced(false), [])

  // Why the order was not placed is said again should an update of the website load the page again with that answer; what is typed goes along with the form.
  const refusal = useRef<string | null>(null)
  useEffect(() => {
    refusal.current = formError && !formError.fields.length ? formError.message : null
  }, [formError])
  useEffect(() => {
    const message = broughtAlong<string>('checkout-refusal')
    if (message) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- told by the page before this one
      setFormError({ message, fields: [], toBag: false })
      setFocusTarget({ id: 'co-form-error' })
    }
    return carry('checkout-refusal', (leaving) => (leaving ? null : refusal.current))
  }, [])

  // A PIN code checked on a product page (remembered in this browser) fills in the address.
  useEffect(() => {
    if (defaults.address?.pin) return
    const remembered = rememberedPin()
    if (!remembered) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading browser storage after hydration
    setAddress((a) => (a.pin ? a : { ...a, pin: remembered }))
    void delivery.check(remembered).then((found) => {
      if (found) setAddress((a) => (a.pin === remembered ? { ...a, ...placeFor(found, address, a) } : a))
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
  // Express only while it is switched on (the server priced it) and offered at this PIN code.
  const expressTotals = pinInfo?.express ? totalsByMethod.express : null
  const deliveryMethod = deliveryChoice === 'express' && expressTotals ? 'express' : 'standard'
  // A remote PIN code may have a delivery fee of its own, once it is known.
  const standardTotals = (pinInfo?.remote && totalsByMethod.remote) || totalsByMethod.standard
  const priced = deliveryMethod === 'express' && expressTotals ? expressTotals : standardTotals
  const cashAtPin = codAtPin(address.pin, rules.codExcludedPins)
  // Null when the order can use none of the methods offered: the page says so in place of the button.
  const method = effectiveMethod(payment, usableMethods(rules, { upiAvailable: priced.online.upiAvailable, codAvailable: priced.cod.codAvailable }, cashAtPin))
  // Cash on delivery adds its fee and leaves out a discount for paying online; every other payment method is the order without the one and with the other.
  const paid = method === 'cod' ? 'cod' : 'online'
  const totals = priced[paid]
  const [totalAtFirst] = useState(totals.total)
  const told = priced.words[paid]
  const arrives = deliveryMethod === 'express' ? pinInfo?.express?.arrives : pinInfo?.standardArrives
  const arrivesDay = deliveryMethod === 'express' ? pinInfo?.express?.day : pinInfo?.standardDay
  const deliveryLabel = arrives ? deliveryRowLabel(deliveryMethod, arrives) : deliveryMethod === 'express' ? 'Express delivery' : 'Delivery'

  // The list by the button follows the fields: each leaves it as its own message does, and the box goes with the last.
  const toCorrect = formError?.fields.filter((f) => f.keys.some((key) => errors[key])) ?? []
  const refused = formError?.fields.length && !toCorrect.length ? null : formError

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
    const before = target === 'delivery' ? address : billing
    set((a) => ({ ...a, pin }))
    clearError(`${prefix}.pin`, `${prefix}.stateCode`, `${prefix}.city`)
    if (pin.length < 6) {
      lookup.clear()
      return
    }
    void lookup.check(pin).then((found) => {
      if (!found) return
      set((a) => (a.pin === pin ? { ...a, ...placeFor(found, before, a) } : a))
      if (target === 'delivery') rememberPin(pin)
    })
  }

  function onPinBlur(target: 'delivery' | 'billing') {
    const value = target === 'delivery' ? address.pin : billing.pin
    const lookup = target === 'delivery' ? delivery : billingLookup
    if (value.length > 0 && value.length < 6) lookup.incomplete(value)
  }

  function showErrors(fieldErrors: Record<string, string>, message: string) {
    const merged = { ...fieldErrors }
    // The server checks the UPI ID only once everything else is right; say so now as well.
    if (method === 'upi' && payment.upiFlow === 'collect' && !looksLikeUpiId(payment.upiId)) merged['payment.upiId'] ??= UPI_ID_ERROR
    if (address.pin && address.pin.length < 6) merged['address.pin'] ??= PIN_FORMAT_ERROR
    if (merged.gstin) setGstOpen(true)
    const listed = FIELDS.filter((f) => merged[f.key])
    const unique = listed
      .filter((f, i) => listed.findIndex((g) => g.label === f.label) === i)
      .map((f) => ({
        id: f.id.endsWith('pm-') ? `${f.id}${method ?? rules.payMethods[0]}` : f.id,
        label: f.label,
        keys: listed.filter((g) => g.label === f.label).map((g) => g.key),
      }))
    setErrors(merged)
    setFormError({ message, fields: unique, toBag: false })
    setFocusTarget({ id: unique[0]?.id ?? '' })
  }

  function placeOrder(event: FormEvent<HTMLFormElement>) {
    // The sign-in drawer is drawn into the page body, but React passes its events up through this form all the same.
    if (event.target !== event.currentTarget) return
    event.preventDefault()
    if (placing || !method) return
    // Pressed before the page was ready, while it still showed the total of before the choices made on it.
    if (wasSentEarly(event.currentTarget) && totals.total !== totalAtFirst) {
      setErrors({})
      setFormError({ message: totalChangedRefusal(totals.total).text, fields: [], toBag: false, totalNow: totals.total })
      setFocusTarget({ id: 'co-form-error' })
      return
    }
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
      deliveryInstructions: words.instructions ? instructions.trim() || null : null,
      deliveryMethod,
      payment: paymentInput(payment, method),
      // What this page shows, so a piece that became unavailable, or a date that moved, meanwhile is caught before anything is charged (§13.3).
      expected: { lines: cart.lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity, noReturns: l.noReturns, exchangeOnly: l.exchangeOnly })), total: totals.total, arrives: arrivesDay, returnFee: words.returnTerms.fee, returnsBy: words.returnTerms.by, shownAt: nowIso },
    }
    startPlacing(async () => {
      // Only cash on delivery empties the bag at once (see EmptyBag).
      markOrderPlaced(method === 'cod')
      let result: Awaited<ReturnType<typeof placeOrderAction>>
      try {
        result = await placeOrderAction(input)
      } catch (error) {
        // Paid online, nothing is lost: trying again replaces an order left waiting.
        result = { ok: false, message: oldPage(error) ?? (method === 'cod' ? ORDER_ANSWER_LOST : 'We could not place your order. Please check your internet connection and try again.') }
      }
      if (!result.ok) {
        markOrderPlaced(false)
        // The date shown is asked for again, so the page says the one that applies now.
        if (result.laterArrival) void delivery.check(address.pin)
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
          setFormError({ message: result.message, fields: [], toBag: false, totalNow: result.changed.total, reason: result.changed.reason })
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
      else if (next.kind === 'redirect') leaveFor(next.url)
      else router.push(`/checkout/pay/${paymentId}`)
    })
  }

  const recapReady = address.fullName.trim() && address.line1.trim() && pinInfo && !pinInfo.notServed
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
    <OrderSummary
      id={id}
      lines={cart.lines}
      totals={totals}
      discountLabel={told.discount?.label}
      deliveryLabel={deliveryLabel}
      freeDeliveryProgress
      freeDeliveryEnds={told.freeDeliveryEnds}
      offerProgress={told.nextOffer}
      note={told.discount?.ends}
      footer={<DiscountCode id={id} code={told.code} codes={told.codes} />}
    />
  )

  // Pieces in the bag whose side is turned off are left out of the order and the summary; a quiet note
  // says so, always in view (SIDES.md §13.2). Nothing has failed, so it is not an alert.
  const notIncluded = cart.unavailable.length ? notIncludedNote(cart.unavailable.map(goneItem)) : null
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
          <ShopForm className={styles.form} noValidate onSubmit={placeOrder} onlyByButton carriedAs={`checkout ${defaults.userId ?? 'guest'}`}>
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
                  hint={<span className={styles.balance}>{words.mobileHint}</span>}
                >
                  {(control) => (
                    <TextInput
                      {...control}
                      prefix="+91"
                      type="tel"
                      inputMode="numeric"
                      autoComplete="tel-national"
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
              {words.whatsapp || words.newsletter ? (
                <div className={styles.checks}>
                  {words.whatsapp ? (
                    <Checkbox
                      id="co-whatsapp"
                      label="Send me order updates on WhatsApp"
                      checked={whatsappUpdates}
                      onChange={(event) => setWhatsappUpdates(event.currentTarget.checked)}
                    />
                  ) : null}
                  {words.newsletter ? (
                    <Checkbox
                      id="co-newsletter"
                      label={words.newsletter.title}
                      hint={words.newsletter.text}
                      checked={newsletter}
                      onChange={(event) => setNewsletter(event.currentTarget.checked)}
                    />
                  ) : null}
                </div>
              ) : null}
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

              {words.instructions ? (
                <Field
                  id="co-instructions"
                  label="Delivery instructions"
                  optional
                  error={errors.deliveryInstructions}
                  hint="For the courier, for example “Please leave the parcel with the security desk”"
                >
                  {(control) => (
                    <Textarea
                      {...control}
                      rows={2}
                      maxLength={MAX_INSTRUCTIONS}
                      value={instructions}
                      onChange={(event) => {
                        setInstructions(event.target.value)
                        clearError('deliveryInstructions')
                      }}
                    />
                  )}
                </Field>
              ) : null}

              <div className={styles.extras}>
                <Checkbox
                  id="co-billing-same"
                  label="Billing address is the same as the delivery address"
                  checked={billingSame}
                  onChange={(event) => {
                    setBillingSame(event.currentTarget.checked)
                    // Nothing of a billing address of its own is left to correct.
                    if (event.currentTarget.checked) clearError(...Object.keys(errors).filter((key) => key.startsWith('billingAddress.')))
                  }}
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

                {words.gstin ? (
                  <>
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
                      <Field id="co-gstin" label="GSTIN" error={errors.gstin} hint="15 characters, as shown on your GST certificate">
                        {(control) => (
                          <TextInput
                            {...control}
                            value={gstin}
                            onChange={(event) => {
                              setGstin(event.target.value.toUpperCase().replace(/\s/g, ''))
                              // Brought along from the page before, it stands open again.
                              setGstOpen(true)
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
                  </>
                ) : null}
              </div>

              <RadioCardGroup legend="Delivery method" error={errors.deliveryMethod} className={styles.methods}>
                <RadioCard
                  id="co-dm-standard"
                  name="co-delivery"
                  value="standard"
                  checked={deliveryMethod === 'standard'}
                  onChange={() => setDeliveryChoice('standard')}
                  title="Standard delivery"
                  description={pinInfo?.standardArrives ? `Arrives ${pinInfo.standardArrives}` : pinInfo?.notServed ? 'Not available for this PIN code' : 'Enter your PIN code to see the delivery date'}
                  aside={<Price amount={standardTotals[paid].deliveryFee} />}
                />
                {pinInfo?.express && expressTotals ? (
                  <RadioCard
                    id="co-dm-express"
                    name="co-delivery"
                    value="express"
                    checked={deliveryMethod === 'express'}
                    onChange={() => setDeliveryChoice('express')}
                    title="Express delivery"
                    description={expressDescription(pinInfo.express, now, rules.expressCutoffHour)}
                    aside={<Price amount={expressTotals[paid].deliveryFee} />}
                  />
                ) : null}
              </RadioCardGroup>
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
                value={payment}
                onChange={(next) => {
                  setPayment(next)
                  clearError('payment', 'payment.upiId', 'payment.bank', 'payment.method')
                }}
                totals={priced.online}
                codTotals={priced.cod}
                codLeavesOut={priced.leftOutInCash}
                codAtPin={cashAtPin}
                cardNames={words.cards}
                netbankingBanks={netbankingBanks}
                errors={errors}
                idPrefix="co"
                legend={<span className="visually-hidden">Payment method</span>}
                rules={rules}
              />

              {method ? null : <Notice tone="error">{NO_METHOD}</Notice>}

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
                  <dd>{arrives}</dd>
                </dl>
              ) : null}

              {refused ? (
                <div id="co-form-error" ref={errorRef} tabIndex={-1} className={styles.formError}>
                  <Notice tone="error" title={toCorrect.length ? 'Some details are missing or incorrect.' : undefined}>
                    {toCorrect.length ? (
                      <ul className={styles.errorList}>
                        {toCorrect.map((f) => (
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
                    ) : refused.unavailable ? (
                      <UnavailableRefusal names={refused.unavailable.names} total={refused.unavailable.total} />
                    ) : refused.totalNow !== undefined ? (
                      <TotalChangedRefusal total={refused.totalNow} reason={refused.reason} />
                    ) : (
                      <>
                        <Typeset text={refused.message} />
                        {refused.toBag ? (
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
            <div ref={pinnedBar} className={styles.payBar}>
              {!method || (formError?.unavailable && formError.unavailable.total === null) ? (
                // Nothing left to order (§13.3), or no way to pay for it: the way back to the bag instead of Pay.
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
                By placing your order, you agree to our <Link href="/legal/terms">Terms of sale</Link> and{' '}
                <Link href="/legal/privacy">Privacy policy</Link>.
              </p>
            </div>
          </ShopForm>

          <aside aria-label="Your order" className={pageStyles.aside}>
            {summary('order-summary')}
            {note(pageStyles.notIncluded)}
            <p className={pageStyles.returns}>
              <Icon name="return" size={16} />
              <span>
                <Typeset text={returnsLine(words.returnTerms, cart.lines)} />
              </span>
            </p>
          </aside>
        </div>
      </div>
    </>
  )
}


/** "The Linen Shirt is no longer available, so it is not included in this order. Your total is now ₹999. You have not been charged. Please review your order and place it again." */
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

/** "This code is valid on your first order only. Your total is now ₹20,000. You have not been charged. Please review your order and place it again." */
function TotalChangedRefusal({ total, reason }: { total: number; reason?: string }) {
  const words = totalChangedRefusal(total)
  return (
    <>
      {reason ? (
        <>
          <Typeset text={reason} />{' '}
        </>
      ) : null}
      {words.lead}
      <Price amount={words.total} />
      {words.tail}
    </>
  )
}
