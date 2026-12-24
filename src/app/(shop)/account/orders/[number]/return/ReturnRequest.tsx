'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { requestReturnAction } from '@/app/actions/returns'
import { enoughLeft, heldExchangeSize, misfitOf, suggestedExchangeSize } from '@/lib/exchange-size'
import { FORM_KEY, newFormKey } from '@/lib/form-key'
import { formatINR } from '@/lib/money'
import { MAX_RETURN_COMMENT, RETURN_COMMENT_LONG } from '@/lib/order-limits'
import { withQuantity } from '@/lib/order-summary'
import { onlyLeft } from '@/lib/product-display'
import { feesBeside, refundDestination, returnFeesNote, type OrderFees, type RefundPayee } from '@/lib/refunds'
import { eachNewSize, forNewSize, newSizeInWords, newSizeOf, newSizesNoun, ONE_SIZE } from '@/lib/sizes'
import { courierChargePhrase, courierChargeSentence, itemChoices, itemReturnsNote, REFUND_LIMIT, refundsInTurn, returnRefund, returnsLine, sentenceCase, type CourierCharge, type ReturnReason, type ReturnTerms } from '@/lib/return-terms'
import { updatesPhrase, type ByMobile } from '@/lib/updates'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { oldPage } from '@/ui/old-page'
import { lineDetail } from '@/ui/OrderSummary'
import { QuantityStepper } from '@/ui/QuantityStepper'
import { RadioCard, RadioCardGroup } from '@/ui/RadioCard'
import { Select } from '@/ui/Select'
import { ShopForm } from '@/ui/ShopForm'
import { Textarea } from '@/ui/Textarea'
import { confirmedInPlace } from '@/ui/Toast'
import { Typeset } from '@/ui/Typeset'
import { useFocusOnceDrawn } from '@/ui/useFocusOnceDrawn'
import { useFreshVisit } from '@/ui/useWhenHidden'
import { accountToSend, firstAccountProblem, NO_ACCOUNT, RefundAccountFields, type AccountChoice } from '../../../RefundAccount'
import styles from './return.module.css'

export interface ReturnLineOption {
  orderLineId: number
  name: string
  /** "Oxford Shirt", for "The courier will collect the Oxford Shirt…" */
  shortName: string
  /** Its name where the form speaks of what is sent back: with its colour and size when the order has another of the same name ("Oxford Shirt (White, size M)"). */
  called: string
  fabricLine: string
  colourName: string
  size: string
  sizeLabel: string
  /** What was paid for the whole line, after the order's discount. */
  paid: number
  /** What is refunded for one unit, for two, and so on up to `available`. */
  refunds: number[]
  /** How many can still be returned. */
  available: number
  /** How many were ordered. */
  ordered: number
  image: { src: string; alt: string; swatch: boolean }
  /** Every size of the item in its colour, in the product's own order. */
  sizeOrder: string[]
  /** Sizes in stock in the same colour, in that order, and how many of each; the size bought is offered only when the fault is ours. */
  exchangeSizes: { size: string; label: string; stock: number }[]
  /** Said when no size can be sent. */
  exchangeNote: string
  /** Sold as not returnable, or for exchange only: otherwise only the reasons that put the fault with us are taken. */
  noReturns?: boolean
  exchangeOnly?: boolean
  /** Why the line cannot be chosen (already in a return), with a link to track it. */
  note: { text: string; link: { label: string; href: string } | null } | null
}

export interface RefundRoute {
  /** "your card ending 4417", for "₹899 to your card ending 4417" */
  destination: string
  /** "Your refund will arrive within 5 to 7 working days after we receive your return." */
  detail: string
  /** "within 5 to 7 working days after we receive your return" */
  timing: string
}

export interface ReturnRequestProps {
  orderNumber: string
  lines: ReturnLineOption[]
  /** Said in place of the form once no item is left to return. */
  nothingLeft: string
  reasons: ReturnReason[]
  /** Three working days: "2026-10-28" with "Wednesday 28 October". None when the customer sends the parcel (`terms.by`). */
  pickupDates: { value: string; label: string }[]
  address: { fullName: string; lines: string[]; landmark: string | null; mobile: string }
  /** Where the customer sends a parcel, and the email address that takes the courier's receipt. */
  sendTo: { name: string; address: string; phone: string }
  careEmail: string
  refund: RefundRoute
  /** Paid in cash: asks for the account to refund to, how soon a refund reaches each kind, and what is said when none is given. */
  account: { times: { upi: string; bank: string }; call: string } | null
  /** Where its messages go: the mobile number and how (null while none does), and the email address. */
  contact: { mobile: string; byMobile: ByMobile; email: string | null }
  /** "between 10 am and 6 pm" */
  pickupHours: string
  checkDays: number
  /** How to pack the parcel (Settings, Policies); empty for none. */
  packing: string
  /** The days, the fee and the way back promised with the order, and whether exchanges are offered. */
  terms: ReturnTerms
  /** When the new size of an exchange arrives: handed over at the pickup, or sent once the item has been collected. */
  exchangeAt: 'pickup' | 'after'
  carrier: string
  /** Customer care about this order: a WhatsApp chat, or a call while WhatsApp is not offered, and what the link says. */
  helpHref: string
  helpLabel: string
  /** The order's fees not refunded yet (paise): a return refunds the items, not these, unless the fault is ours (STITCHFORD.md §5). */
  fees: OrderFees
  /** The most a return booked now can refund (paise): what is left of what was paid for the order. */
  refundable: number
}

interface Choice {
  quantity: number
  reason: string
  comment: string
  resolution: 'refund' | 'exchange'
  exchangeSize: string | null
}

/** A return just booked: its number, its day (null when the customer sends it), and its items and what could be refunded as they were then (the order has less of both left since). */
interface Done {
  returnNumber: string
  pickup: string | null
  rows: { line: ReturnLineOption; choice: Choice }[]
  refundable: number
  /** "UPI ID an••••@okaxis": where the refund goes, when the customer gave the account. */
  account: string | null
}

/** The sizes that can be sent for a reason: any other in stock, and the size bought again when the fault is ours. */
function sizesFor(line: ReturnLineOption, reason: ReturnReason | undefined): ReturnLineOption['exchangeSizes'] {
  return line.exchangeSizes.filter((s) => s.size !== line.size || reason?.fault)
}

/** What an exchange of this many offers, to work out the size offered first: never one with fewer left. */
function offerOf(line: ReturnLineOption, reason: ReturnReason | undefined, quantity: number): Parameters<typeof suggestedExchangeSize> {
  return [line.sizeOrder, line.size, enoughLeft(sizesFor(line, reason), quantity).map((s) => s.size), reason?.words ?? '']
}

/** Said beside the sizes when none is smaller or larger, as the reason asks. */
function noSuchSize(line: ReturnLineOption, reason: ReturnReason | undefined, quantity: number, refund: boolean): string | undefined {
  const wanted = misfitOf(reason?.words ?? '')
  if (!wanted || suggestedExchangeSize(...offerOf(line, reason, quantity))) return undefined
  const fewer = quantity > 1 && suggestedExchangeSize(...offerOf(line, reason, 1))
  return `No ${wanted} size is available${fewer ? ' in this quantity' : ''}. You can choose another size${refund ? ' or a refund' : ''}.`
}

/** "a", "a and b", "a, b and c" */
const inList = (words: readonly string[]) => (words.length <= 1 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`)

/** "L (42)" */
const shortLabel = (size: ReturnLineOption['exchangeSizes'][number]) => size.label.replace(/^Size /, '')

function sizeName(line: ReturnLineOption, size: string | null): string {
  const found = line.exchangeSizes.find((s) => s.size === size)
  return found ? shortLabel(found) : (size ?? '')
}

/** "XS (UK 6), M (UK 12) and XL (UK 16)" */
const sizeList = (sizes: ReturnLineOption['exchangeSizes']) => inList(sizes.map(shortLabel))

/** The sizes in stock with fewer left than are returned: "Only 1 left in L (42)."; "Only 1 left in each of L (42) and XL (44)." */
function fewLeft(sizes: ReturnLineOption['exchangeSizes'], quantity: number): string {
  const few = sizes.filter((s) => s.stock < quantity)
  return [...new Set(few.map((s) => s.stock))]
    .map((stock) => {
      const same = few.filter((s) => s.stock === stock)
      return `${onlyLeft(stock, `${same.length > 1 ? 'each of ' : ''}${sizeList(same)}`)}.`
    })
    .join(' ')
}

/** Whether the item can be refunded: one that is not returnable is offered for the reasons that allow it alone. */
const refundable = (line: ReturnLineOption, reason: ReturnReason | undefined) => line.noReturns || itemChoices(line, Boolean(reason?.fault), true).refund

/** Said when sizes are in stock and none has enough left: "Only 1 left in L (42). Please reduce the quantity or choose a refund." */
function tooFew(line: ReturnLineOption, reason: ReturnReason | undefined, quantity: number): string | null {
  const sizes = sizesFor(line, reason)
  if (!sizes.length || enoughLeft(sizes, quantity).length) return null
  return `${fewLeft(sizes, quantity)} Please reduce the quantity${refundable(line, reason) ? ' or choose a refund' : ''}.`
}

/** What is refunded for this many of a line. */
function refundOf(line: Pick<ReturnLineOption, 'refunds'>, count: number): number {
  return line.refunds[count - 1] ?? 0
}

/** "the Oxford Shirt", "the Oxford Shirt and the Linen Shirt" */
const names = (list: readonly string[]) => inList(list.map((n) => `the ${n}`))

function itemCount(n: number): string {
  return n === 0 ? 'No items' : n === 1 ? '1 item' : `${n} items`
}

interface OutcomeProps {
  line: ReturnLineOption
  choice: Choice
  reason: ReturnReason | undefined
  /** What is refunded for it (paise). */
  amount: number
  /** "your card ending 4417" */
  refundTo: string
  /** The new size is sent once the item has been collected, or received when the customer sends it, rather than handed over at the pickup. */
  after: boolean
  sent: boolean
  error: string | undefined
  uid: string
  onChange: (change: Partial<Choice>) => void
}

/** Refund or exchange, for one item: what its reason and the terms it was sold on allow. */
function Outcome({ line, choice, reason, amount, refundTo, after, sent, error, uid, onChange }: OutcomeProps) {
  const inStock = sizesFor(line, reason)
  const sizes = enoughLeft(inStock, choice.quantity)
  const few = fewLeft(inStock, choice.quantity)
  const suggested = suggestedExchangeSize(...offerOf(line, reason, choice.quantity))
  const sameSize = sizes.some((s) => s.size === line.size)
  // With one size to send it is named, however many are exchanged; an item in one size has a replacement, or replacements.
  const only = sizes.length === 1 ? { size: sizeList(sizes), quantity: choice.quantity } : null
  const several = only ? newSizesNoun([only]) === 'replacements' : true
  const it = !only ? 'the new size' : several ? 'them' : 'it'
  const arrives = after ? `We will dispatch ${it} once ${sent ? 'we have received' : 'the courier has collected'}` : `The courier will deliver ${it} when collecting`
  // Before a reason is chosen, an item for exchange only waits for one that puts the fault with us.
  const refundOffered = refundable(line, reason)
  return (
    <RadioCardGroup legend="Refund or exchange" className={styles.outcome} error={sizes.length ? undefined : error}>
      <RadioCard
        name={`${uid}-outcome-${line.orderLineId}`}
        value="refund"
        checked={choice.resolution === 'refund'}
        onChange={() => onChange({ resolution: 'refund' })}
        title="Refund"
        disabled={!refundOffered}
        disabledReason={refundOffered ? undefined : 'Available only if the item is faulty, delivered late or not what you ordered.'}
        description={
          amount ? (
            <>
              <span className="price">{formatINR(amount)}</span> to {refundTo}
            </>
          ) : (
            'No refund is due for this item.'
          )
        }
      />
      <RadioCard
        name={`${uid}-outcome-${line.orderLineId}`}
        value="exchange"
        checked={choice.resolution === 'exchange'}
        onChange={() => onChange({ resolution: 'exchange', exchangeSize: sizes.some((s) => s.size === choice.exchangeSize) ? choice.exchangeSize : suggested })}
        title={sameSize ? 'Exchange' : 'Exchange for another size'}
        description={`${only ? sentenceCase(newSizeInWords(only)) : `Sizes ${sizeList(sizes)}`} ${several ? 'are' : 'is'} available. ${arrives} the ${line.shortName}.${few ? ` ${few}` : ''}`}
        disabled={sizes.length === 0}
        disabledReason={sizes.length ? undefined : (tooFew(line, reason, choice.quantity) ?? `${line.exchangeNote}${refundOffered ? ' You can return it for a refund.' : ' Please contact customer care.'}`)}
      >
        {choice.resolution === 'exchange' && sizes.length && (inStock.length > 1 || !suggested) ? (
          <Field id={`${uid}-size-${line.orderLineId}`} label="New size" hint={noSuchSize(line, reason, choice.quantity, refundOffered)} error={error}>
            {(p) => (
              <Select {...p} value={choice.exchangeSize ?? ''} onChange={(e) => onChange({ exchangeSize: e.currentTarget.value || null })}>
                <option value="" disabled>
                  Choose a size
                </option>
                {inStock.map((s) => (
                  <option key={s.size} value={s.size} disabled={s.stock < choice.quantity}>
                    {s.label}
                    {s.stock < choice.quantity ? `, only ${s.stock} left` : ''}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        ) : null}
      </RadioCard>
    </RadioCardGroup>
  )
}

/** Where the courier collects: the order's delivery address, changed by customer care. */
function PickupAddress({ heading: Heading, address, helpHref, help }: { heading: 'h2' | 'h3'; address: ReturnRequestProps['address']; helpHref: string; help: string }) {
  return (
    <div className={styles.address}>
      <Heading className={styles.h3}>Pickup address</Heading>
      <p className={styles.addressText}>
        {address.fullName}
        {address.lines.map((line) => (
          <span key={line} className={styles.block}>
            {line}
          </span>
        ))}
      </p>
      <p className={styles.muted}>
        {address.landmark ? `Landmark: ${address.landmark}. ` : ''}Mobile <span className="num">{address.mobile}</span>.
      </p>
      <p className={styles.muted}>
        To change the pickup address, please <a href={helpHref}>{help}</a>.
      </p>
    </div>
  )
}

/** Where the customer sends the parcel: the shop's address for returns. */
function SendTo({ heading: Heading, to }: { heading: 'h2' | 'h3'; to: ReturnRequestProps['sendTo'] }) {
  return (
    <div className={styles.address}>
      <Heading className={styles.h3}>Send your parcel to</Heading>
      <p className={styles.addressText}>
        {to.name}
        <span className={styles.block}>{to.address}</span>
      </p>
      <p className={styles.muted}>
        Telephone <span className="num">{to.phone}</span>
      </p>
    </div>
  )
}

/** What happens next, in numbered steps: beside the form, and under the confirmation. */
function NextSteps({ id, className, steps }: { id: string; className?: string; steps: string[] }) {
  return (
    <section aria-labelledby={id} className={className}>
      <h2 id={id} className={styles.summaryHeading}>
        What happens next
      </h2>
      <ol className={styles.nextList}>
        {steps.map((step, i) => (
          <li key={step}>
            <span className="num" aria-hidden="true">
              {i + 1}
            </span>
            <span>
              <Typeset text={step} />
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

/** The return of an order's items. Once it is booked and the page left, the next visit can book another. */
export function ReturnRequest(props: ReturnRequestProps) {
  const { visit, finish } = useFreshVisit()
  return <ReturnForm key={visit} {...props} onBooked={finish} />
}

/** Where the refund goes and how soon, following the account being given for an order paid in cash. */
function routeWith(refund: RefundRoute, times: { upi: string; bank: string } | undefined, method: AccountChoice['method'], given: string | null): RefundRoute {
  if (!times || method === 'phone') return refund
  const timing = sentenceLower(times[method])
  return { ...refund, destination: given ?? (method === 'upi' ? 'your UPI ID' : 'your bank account'), timing }
}
const sentenceLower = (words: string) => words.charAt(0).toLowerCase() + words.slice(1)

/** The account as it is named from then on: never in full. */
function givenAccount({ method, upiId, accountName, accountNumber, ifsc }: AccountChoice): string | null {
  if (method === 'phone') return null
  const payee: RefundPayee = method === 'upi' ? { kind: 'upi', upiId: upiId.trim() } : { kind: 'bank', accountName, accountNumber, ifsc }
  return refundDestination({ method, payee, paidBy: null })
}

function ReturnForm({ onBooked, ...props }: ReturnRequestProps & { onBooked: () => void }) {
  const { lines, pickupDates } = props
  const helpInSentence = props.helpLabel.replace(/^C/, 'c')
  const confirmedBy = updatesPhrase(props.contact.byMobile, props.contact.email !== null)
  const uid = useId()
  const { terms } = props
  const sent = terms.by === 'customer'
  const reasonOf = (words: string) => props.reasons.find((r) => r.words === words)
  /** An item for exchange only starts as an exchange; every other as a refund. */
  const start = (line: ReturnLineOption): Choice => ({
    quantity: line.available,
    reason: '',
    comment: '',
    resolution: line.exchangeOnly && terms.exchanges ? 'exchange' : 'refund',
    exchangeSize: null,
  })
  // With one item left to return (the customer followed "Return the Oxford Shirt"), it starts chosen.
  const [chosen, setChosen] = useState<Record<number, Choice>>(() => {
    const returnable = lines.filter((l) => l.available > 0)
    const only = returnable.length === 1 ? returnable[0]! : null
    return only ? { [only.orderLineId]: start(only) } : {}
  })
  // A day chosen on an earlier visit that has since passed gives way to the first one offered.
  const [day, setPickup] = useState<string | null>(null)
  const pickup = pickupDates.some((d) => d.value === day) ? day! : (pickupDates[0]?.value ?? '')
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({})
  const [account, setAccount] = useState<AccountChoice>(NO_ACCOUNT)
  const [accountErrors, setAccountErrors] = useState<Record<string, string>>({})
  const [noneChosen, setNoneChosen] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  // The same however often it is sent, so that a request whose answer was lost is booked once (src/server/once.ts).
  const formKey = useRef<string | null>(null)
  const focus = useFocusOnceDrawn()
  const [done, setDone] = useState<Done | null>(null)
  const doneRef = useRef<HTMLDivElement>(null)
  const refund = routeWith(props.refund, props.account?.times, account.method, done?.account ?? null)

  // The confirmation takes the focus once it is on screen (and keeps it while the page refreshes).
  const doneNumber = done?.returnNumber
  useEffect(() => {
    if (doneNumber) doneRef.current?.focus()
  }, [doneNumber])

  const open = lines.filter((l) => l.available > 0)
  const rows = done?.rows ?? open.filter((l) => chosen[l.orderLineId]).map((line) => ({ line, choice: chosen[line.orderLineId]! }))
  const refunds = rows.filter((r) => r.choice.resolution === 'refund')
  const items = rows.map((r) => ({ paid: refundOf(r.line, r.choice.quantity), refund: r.choice.resolution === 'refund', fault: Boolean(reasonOf(r.choice.reason)?.fault) }))
  const refundable = done?.refundable ?? props.refundable
  const amounts = refundsInTurn(items, refundable)
  const due = returnRefund(items, terms.fee, refundable)
  const nothingDue = refunds.length > 0 && due.amount === 0
  // The order's delivery and cash on delivery fees are not part of a return's refund, unless a
  // reason puts the fault with us (damaged, not as described, the wrong item): then they are refunded too.
  const feesNote = returnFeesNote(feesBeside(props.fees, due.amount, refundable), items.filter((i) => i.refund && i.fault).length)
  const exchanges = rows.filter((r) => r.choice.resolution === 'exchange')
  // Until its new size is chosen, the size an item was bought in says whether it comes in several.
  const newSizes = exchanges.map((r) => ({ size: r.choice.exchangeSize ? sizeName(r.line, r.choice.exchangeSize) : r.line.size, quantity: r.choice.quantity, of: r.line.shortName }))
  const sizesChosen = exchanges.every((r) => r.choice.exchangeSize)
  // The customer sends the parcel: what is repaid of the courier's charge, by the reasons chosen.
  const charge: CourierCharge = { cap: terms.courierCap, fault: rows.some((r) => reasonOf(r.choice.reason)?.fault) }
  const chargeSentence = courierChargeSentence(charge, props.careEmail)
  const after = props.exchangeAt === 'after'
  const unfit = exchanges.some((r) => r.choice.exchangeSize !== ONE_SIZE)
    ? ` If the new size does not fit, please call or message customer care within ${terms.days} days of the original delivery, and we will arrange its return.`
    : ''
  const anySize = newSizesNoun(newSizes)
  // "size M"; "the Oxford Shirt in size M and a replacement for the Denim Shirt"; "the new size" until every size is chosen.
  const exchangeItems = !sizesChosen ? `the ${anySize}` : newSizes.length === 1 ? newSizeInWords(newSizes[0]!) : inList(newSizes.map((n) => newSizeOf(`the ${n.of}`, n)))
  // Of several of an item, how many are sent back.
  const counted = (chosen: typeof rows) => names(chosen.map((r) => withQuantity(r.line.called, r.choice.quantity, r.line.ordered)))
  const exchanged = counted(exchanges)
  const exchangeSentence = after
    ? `We will dispatch ${exchangeItems} once ${sent ? 'we have received' : 'the courier has collected'} ${exchanged}, free of charge.`
    : `The courier will deliver ${exchangeItems} when collecting ${exchanges.length > 1 ? 'the original items' : exchanged}, free of charge.`
  const pickupLabel = done?.pickup ?? pickupDates.find((d) => d.value === pickup)?.label ?? ''
  const allExchange = rows.length > 0 && exchanges.length === rows.length
  const bookedTitle = (pickedUp: boolean) => (pickedUp ? 'Your pickup is booked' : allExchange ? 'Your exchange is booked' : 'Your return is booked')
  const asksAccount = props.account !== null && due.amount > 0
  const count = rows.reduce((n, r) => n + r.choice.quantity, 0)
  const refundStep = `We will check the ${count > 1 ? 'items' : 'item'} within ${props.checkDays} working ${props.checkDays === 1 ? 'day' : 'days'} of receiving ${count > 1 ? 'them' : 'it'}${nothingDue ? '' : `, and then issue your refund${done?.account ? ` to ${done.account}` : ''}`}.`
  const pieces = counted(rows)
  const firstCheckbox = `${uid}-line-${open[0]?.orderLineId ?? 0}`

  // Nothing left to return (everything is on its way back or refunded): no form, just where each
  // item has got to. After the last item's pickup is booked the confirmation stays instead.
  if (open.length === 0 && !done) {
    return (
      <div className={styles.nothing}>
        <p className={styles.lead}>{props.nothingLeft}</p>
        <ul className={styles.items}>
          {lines.map((line) => (
            <li key={line.orderLineId} className={`${styles.item} ${styles.itemDisabled}`}>
              <div className={`${styles.itemRow} ${styles.itemRowPlain}`}>
                <Image
                  src={line.image.src}
                  alt={line.image.alt}
                  width={64}
                  height={80}
                  sizes="64px"
                  quality={75}
                  className={line.image.swatch ? `${styles.itemImage} ${styles.pinked}` : styles.itemImage}
                />
                <div className={styles.itemText}>
                  <span className={styles.itemName}>
                    <Typeset text={line.name} />
                  </span>
                  <span className={styles.itemFabric}>
                    <Typeset text={line.fabricLine} />
                  </span>
                  <span className={styles.itemMeta}>
                    <Typeset text={lineDetail(line)} />
                  </span>
                  {line.note ? (
                    <span className={styles.itemNote}>
                      {line.note.text} {line.note.link ? <Link href={line.note.link.href}>{line.note.link.label}</Link> : null}
                    </span>
                  ) : null}
                </div>
                <span className={`price ${styles.itemPrice}`}>{formatINR(line.paid)}</span>
              </div>
            </li>
          ))}
        </ul>
        <div className={styles.closedActions}>
          <Button href={`/account/orders/${props.orderNumber}`}>Back to order {props.orderNumber}</Button>
          <a href={props.helpHref} className={styles.textLink}>
            <Typeset text={props.helpLabel} />
          </a>
        </div>
      </div>
    )
  }

  function update(id: number, change: Partial<Choice>) {
    setChosen((current) => {
      const before = current[id]
      if (!before) return current
      const next = { ...before, ...change }
      const line = lines.find((l) => l.orderLineId === id)
      const reason = reasonOf(next.reason)
      // An item for exchange only can be refunded when the fault is ours, and not otherwise.
      if (line && change.reason !== undefined && next.resolution === 'refund' && !itemChoices(line, Boolean(reason?.fault), terms.exchanges).refund) next.resolution = 'exchange'
      if (line && next.resolution === 'exchange' && (change.reason !== undefined || change.quantity !== undefined)) {
        next.exchangeSize = heldExchangeSize(before.exchangeSize, offerOf(line, reasonOf(before.reason), before.quantity), offerOf(line, reason, next.quantity))
      }
      return { ...current, [id]: next }
    })
    setLineErrors((errors) => {
      const copy = { ...errors }
      if (change.reason) delete copy[`${id}-reason`]
      if (change.comment !== undefined) delete copy[`${id}-comment`]
      if (change.exchangeSize || change.quantity || change.resolution === 'refund') delete copy[`${id}-size`]
      return copy
    })
    setFormError(null)
  }

  function toggle(line: ReturnLineOption, on: boolean) {
    setChosen((current) => {
      const copy = { ...current }
      if (on) copy[line.orderLineId] = start(line)
      else delete copy[line.orderLineId]
      return copy
    })
    if (on) setNoneChosen(false)
    setFormError(null)
  }

  function focusSoon(id: string) {
    focus(() => {
      const el = document.getElementById(id)
      requestAnimationFrame(() => el?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }))
      return el
    })
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || done) return
    setFormError(null)
    if (rows.length === 0) {
      setNoneChosen(true)
      focusSoon(firstCheckbox)
      return
    }
    const errors: Record<string, string> = {}
    let first: string | null = null
    for (const { line, choice } of rows) {
      if (!choice.reason) {
        errors[`${line.orderLineId}-reason`] = `Choose a reason for returning the ${line.called}.`
        first ??= `${uid}-reason-${line.orderLineId}`
      }
      if (choice.comment.trim().length > MAX_RETURN_COMMENT) {
        errors[`${line.orderLineId}-comment`] = RETURN_COMMENT_LONG
        first ??= `${uid}-comment-${line.orderLineId}`
      }
      if (choice.resolution === 'exchange' && !choice.exchangeSize) {
        const reason = reasonOf(choice.reason)
        const none = enoughLeft(sizesFor(line, reason), choice.quantity).length === 0
        errors[`${line.orderLineId}-size`] = none ? (tooFew(line, reason, choice.quantity) ?? 'No size is available for this exchange. Please contact customer care.') : 'Choose the new size you would like.'
        first ??= none ? `${uid}-reason-${line.orderLineId}` : `${uid}-size-${line.orderLineId}`
      }
    }
    setLineErrors(errors)
    if (first) {
      focusSoon(first)
      return
    }

    setPending(true)
    formKey.current ??= newFormKey()
    try {
      const result = await requestReturnAction({
        [FORM_KEY]: formKey.current,
        orderNumber: props.orderNumber,
        lines: rows.map(({ line, choice }) => ({
          orderLineId: line.orderLineId,
          quantity: choice.quantity,
          reason: choice.reason,
          comment: choice.comment.trim() || null,
          resolution: choice.resolution,
          exchangeSize: choice.resolution === 'exchange' ? choice.exchangeSize : null,
        })),
        pickupDate: sent ? null : pickup,
        refundTo: 'original',
        refundAccount: asksAccount ? accountToSend(account) : null,
      })
      if (result.ok) {
        setDone({ returnNumber: result.returnNumber, pickup: result.pickup, rows, refundable, account: asksAccount ? givenAccount(account) : null })
        confirmedInPlace({
          message: bookedTitle(result.pickup !== null),
          detail: `Your return number is ${result.returnNumber}.`,
          action: { label: 'View your order', href: `/account/orders/${props.orderNumber}` },
        })
        onBooked()
        return
      }
      const found = result.fieldErrors ?? {}
      setAccountErrors(found)
      const firstOfAccount = firstAccountProblem(`${uid}-account`, account.method, found)
      if (firstOfAccount) focusSoon(firstOfAccount)
      else setFormError(result.message)
    } catch (error) {
      setFormError(oldPage(error) ?? 'The connection was lost before we could confirm your return. Please try again.')
    } finally {
      setPending(false)
    }
  }

  // Under the total: how the new sizes arrive, or where the refund goes, how soon and what limits it.
  const totalNote = allExchange
    ? `${sentenceCase(sizesChosen ? inList(eachNewSize(newSizes)) : `the ${anySize}`)}, ${after ? `dispatched once ${sent ? 'we have received' : 'the courier has collected'} ${pieces}` : `delivered when the courier collects ${pieces}`}.`
    : [due.amount ? `To ${refund.destination}, ${refund.timing}.` : '', due.limited ? REFUND_LIMIT : '', exchanges.length && !sent ? 'Exchanges are free.' : ''].filter(Boolean).join(' ')
  const summary = (
    <section aria-labelledby={`${uid}-h-summary`} className={styles.summary}>
      <div className={styles.summaryHead}>
        <h2 id={`${uid}-h-summary`} className={styles.summaryHeading}>
          Return summary
        </h2>
        <span className={styles.muted}>{itemCount(count)}</span>
      </div>
      {rows.length ? (
        <ul className={styles.summaryLines}>
          {rows.map(({ line, choice }) => (
            <li key={line.orderLineId} className={styles.summaryLine}>
              <Image
                src={line.image.src}
                alt=""
                width={64}
                height={80}
                sizes="64px"
                quality={75}
                className={line.image.swatch ? `${styles.itemImage} ${styles.pinked}` : styles.itemImage}
              />
              <span className={styles.summaryText}>
                <span className={styles.summaryName}>
                  <Typeset text={line.name} />
                </span>
                <span className={styles.summaryFabric}>
                  <Typeset text={line.fabricLine} />
                </span>
                <span className={styles.small}>
                  <Typeset text={lineDetail(line)} />
                </span>
                {choice.quantity > 1 ? (
                  <span className={styles.small}>
                    Qty <span className="num">{choice.quantity}</span>
                  </span>
                ) : null}
                {choice.reason ? <span className={styles.small}>Reason: {choice.reason}</span> : null}
                {choice.resolution === 'exchange' && choice.exchangeSize ? (
                  <span className={styles.small}>Exchange{forNewSize(sizeName(line, choice.exchangeSize))}</span>
                ) : null}
              </span>
              <span className={`price ${styles.summaryPrice}`}>{formatINR(refundOf(line, choice.quantity))}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.summaryEmpty}>Choose the items you would like to return.</p>
      )}
      <div className={styles.perforation} aria-hidden="true" />
      <dl className={styles.totals}>
        {sent ? (
          <div className={styles.totalRow}>
            <dt>Courier charge</dt>
            <dd>
              <Typeset text={sentenceCase(courierChargePhrase(charge, 'you'))} />
            </dd>
          </div>
        ) : (
          <>
            <div className={styles.totalRow}>
              <dt>Pickup date</dt>
              <dd>{pickupLabel}</dd>
            </div>
            <div className={styles.totalRow}>
              <dt>Doorstep pickup</dt>
              <dd>{due.fee ? 'Included' : 'Free'}</dd>
            </div>
          </>
        )}
        {due.fee ? (
          <div className={styles.totalRow}>
            <dt>Return fee</dt>
            <dd className="price">-{formatINR(due.fee)}</dd>
          </div>
        ) : null}
        {allExchange ? (
          <div className={`${styles.totalRow} ${styles.grand}`}>
            <dt>{sent ? `Delivery of the ${anySize}` : 'Exchange'}</dt>
            <dd>Free</dd>
          </div>
        ) : (
          <div className={`${styles.totalRow} ${styles.grand}`}>
            <dt>Refund</dt>
            <dd className="price">{formatINR(due.amount)}</dd>
          </div>
        )}
      </dl>
      {rows.length && totalNote ? <p className={styles.totalNote}>{totalNote}</p> : null}
      {rows.length && !allExchange && feesNote ? <p className={styles.totalNote}>{feesNote}</p> : null}
    </section>
  )
  const policy = (
    <p className={styles.policy}>
      <Typeset text={`${returnsLine(terms, props.lines)}.`} /> <Link href="/help/returns">Read our returns policy</Link> or{' '}
      <a href={props.helpHref}>
        <Typeset text={helpInSentence} />
      </a>
      .
    </p>
  )

  // Booked: what was booked stands in place of the form, which no longer has anything to ask.
  if (done) {
    return (
      <div className={styles.layout}>
        <div className={`${styles.main} ${styles.bookedMain}`}>
          <div ref={doneRef} tabIndex={-1} role="status" className={styles.booked}>
            <h2 className={styles.bookedTitle}>{bookedTitle(done.pickup !== null)}</h2>
            <p>
              Your return number is <span className="unbroken" translate="no">{done.returnNumber}</span>.{' '}
              <Typeset text={done.pickup ? `A ${props.carrier} courier will collect ${pieces} on ${done.pickup}, ${props.pickupHours}.` : `Please send ${pieces} to us by tracked courier, with this number inside the parcel.`} />
            </p>
            {props.contact.byMobile ? (
              <p>
                We have sent the details {props.contact.byMobile} to <span className="num">{props.contact.mobile}</span>
                {props.contact.email ? ` and by email to ${props.contact.email}` : ''}.
              </p>
            ) : props.contact.email ? (
              <p>We have sent the details by email to {props.contact.email}.</p>
            ) : null}
            <Button href={`/account/orders/${props.orderNumber}`} className={styles.bookedLink}>
              Track your return
            </Button>
          </div>
          <NextSteps
            id={`${uid}-h-next`}
            steps={[
              ...(props.packing ? [props.packing] : []),
              ...(done.pickup ? [] : [`Send the parcel by tracked courier. ${chargeSentence}`]),
              ...(exchanges.length ? [`${exchangeSentence}${unfit}`] : []),
              ...(refunds.length ? [refundStep] : []),
              ...(asksAccount && !done.account ? [`${props.account!.call} You can also enter them in your account.`] : []),
            ]}
          />
          {done.pickup ? <PickupAddress heading="h2" address={props.address} helpHref={props.helpHref} help={helpInSentence} /> : <SendTo heading="h2" to={props.sendTo} />}
        </div>
        <aside aria-label="Your return" className={styles.aside}>
          {summary}
          {policy}
        </aside>
      </div>
    )
  }

  return (
    <ShopForm className={styles.layout} onSubmit={submit} noValidate>
      <div className={styles.main}>

        <section aria-labelledby={`${uid}-h-items`} className={styles.section}>
          <h2 id={`${uid}-h-items`} className={styles.h2}>
            <span className={`${styles.step} num`} aria-hidden="true">
              1
            </span>
            Choose items
          </h2>
          <ul className={styles.items}>
            {lines.map((line) => {
              const choice = chosen[line.orderLineId]
              const nameId = `${uid}-name-${line.orderLineId}`
              const detailId = `${uid}-detail-${line.orderLineId}`
              const noteId = `${uid}-note-${line.orderLineId}`
              const disabled = line.available === 0
              return (
                <li key={line.orderLineId} className={disabled ? `${styles.item} ${styles.itemDisabled}` : styles.item}>
                  <div className={styles.itemRow}>
                    <span className={styles.check}>
                      <input
                        type="checkbox"
                        id={`${uid}-line-${line.orderLineId}`}
                        className={styles.checkInput}
                        checked={Boolean(choice)}
                        disabled={disabled}
                        onChange={(e) => toggle(line, e.currentTarget.checked)}
                        aria-labelledby={`${nameId} ${detailId}`}
                        aria-describedby={disabled ? noteId : noneChosen ? `${uid}-none` : undefined}
                        aria-invalid={noneChosen && !disabled ? true : undefined}
                      />
                      <span className={styles.checkBox} aria-hidden="true">
                        <svg width="14" height="14" viewBox="0 0 14 14">
                          <path d="M2.5 7.2 5.6 10.2 11.5 4" fill="none" stroke="currentColor" strokeWidth="1.8" />
                        </svg>
                      </span>
                    </span>
                    <Image
                      src={line.image.src}
                      alt={line.image.alt}
                      width={64}
                      height={80}
                      sizes="64px"
                      quality={75}
                      className={line.image.swatch ? `${styles.itemImage} ${styles.pinked}` : styles.itemImage}
                    />
                    <div className={styles.itemText}>
                      <label htmlFor={`${uid}-line-${line.orderLineId}`} id={nameId} className={styles.itemName}>
                        <Typeset text={line.name} />
                      </label>
                      <span className={styles.itemFabric}>
                        <Typeset text={line.fabricLine} />
                      </span>
                      <span id={detailId} className={styles.itemMeta}>
                        <Typeset text={lineDetail(line)} />
                      </span>
                      {disabled ? null : (
                        <span className={styles.itemMeta}>
                          Qty <span className="num">{line.available}</span>
                          {line.available < line.ordered ? ` of ${line.ordered} available to return` : null}
                        </span>
                      )}
                      {itemReturnsNote(line) && !disabled ? <span className={styles.itemNote}>{itemReturnsNote(line)}</span> : null}
                      {line.note ? (
                        <span id={noteId} className={styles.itemNote}>
                          {line.note.text} {line.note.link ? <Link href={line.note.link.href}>{line.note.link.label}</Link> : null}
                        </span>
                      ) : null}
                    </div>
                    <span className={`price ${styles.itemPrice}`}>{formatINR(line.available > 0 ? refundOf(line, choice?.quantity ?? line.available) : line.paid)}</span>
                  </div>

                  {choice ? (
                    <div className={styles.details} role="group" aria-labelledby={`${nameId} ${detailId}`}>
                      {line.available > 1 ? (
                        <div className={styles.quantity}>
                          <span className={styles.label} id={`${uid}-qty-${line.orderLineId}`}>
                            Quantity to return
                          </span>
                          <QuantityStepper
                            value={choice.quantity}
                            min={1}
                            max={line.available}
                            onChange={(quantity) => update(line.orderLineId, { quantity })}
                            label={`Quantity of the ${line.called} to return`}
                          />
                        </div>
                      ) : null}
                      <Field id={`${uid}-reason-${line.orderLineId}`} label="Reason for return" error={lineErrors[`${line.orderLineId}-reason`]}>
                        {(p) => (
                          <Select {...p} value={choice.reason} onChange={(e) => update(line.orderLineId, { reason: e.currentTarget.value })}>
                            <option value="" disabled>
                              Choose a reason
                            </option>
                            {props.reasons
                              .filter((reason) => !line.noReturns || reason.fault)
                              .map((reason) => (
                                <option key={reason.words} value={reason.words}>
                                  {reason.words}
                                </option>
                              ))}
                          </Select>
                        )}
                      </Field>
                      <Field
                        id={`${uid}-comment-${line.orderLineId}`}
                        label="Comments"
                        optional
                        hint="Your comments help us to improve our products and size guide."
                        error={lineErrors[`${line.orderLineId}-comment`]}
                      >
                        {(p) => (
                          <Textarea
                            {...p}
                            rows={3}
                            maxLength={MAX_RETURN_COMMENT}
                            value={choice.comment}
                            onChange={(e) => update(line.orderLineId, { comment: e.currentTarget.value })}
                          />
                        )}
                      </Field>
                      {terms.exchanges ? <Outcome {...{ line, choice, uid }} reason={reasonOf(choice.reason)} amount={amounts[rows.findIndex((r) => r.line === line)]!} refundTo={refund.destination} after={after} sent={sent} error={lineErrors[`${line.orderLineId}-size`]} onChange={(change) => update(line.orderLineId, change)} /> : null}
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        </section>

        <section aria-labelledby={`${uid}-h-back`} className={styles.section}>
          <h2 id={`${uid}-h-back`} className={styles.h2}>
            <span className={`${styles.step} num`} aria-hidden="true">
              2
            </span>
            {sent ? 'Your parcel' : 'Doorstep pickup'}
          </h2>
          {sent ? (
            <>
              <SendTo heading="h3" to={props.sendTo} />
              <div className={styles.sending}>
                <p>Please send the parcel by tracked courier, with your return number inside. You will receive the number when you request the return.</p>
                <p>
                  <Typeset text={chargeSentence} />
                </p>
              </div>
            </>
          ) : (
            <>
              <PickupAddress heading="h3" address={props.address} helpHref={props.helpHref} help={helpInSentence} />
              <fieldset className={styles.dates}>
                <legend className={styles.label}>Pickup date</legend>
                <div className={styles.dateGrid}>
                  {pickupDates.map((d) => (
                    <label key={d.value} className={styles.date}>
                      <input
                        type="radio"
                        name={`${uid}-pickup`}
                        value={d.value}
                        checked={pickup === d.value}
                        onChange={() => setPickup(d.value)}
                        className={styles.dateInput}
                      />
                      <span className={styles.dateDay}>{d.label}</span>
                      <span className={styles.dateHours}>
                        <Typeset text={props.pickupHours.replace(/^between /, '').replace(' and ', ' to ')} />
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            </>
          )}

          {props.packing ? (
            <p className={styles.packing}>
              <Icon name="parcel" className={styles.packingIcon} />
              <span>
                <Typeset text={props.packing} />
              </span>
            </p>
          ) : null}
        </section>

        <section aria-labelledby={`${uid}-h-refund`} className={styles.section}>
          <h2 id={`${uid}-h-refund`} className={styles.h2}>
            <span className={`${styles.step} num`} aria-hidden="true">
              3
            </span>
            {allExchange ? 'Your exchange' : 'Your refund'}
          </h2>
          {allExchange ? (
            <p className={styles.panel}>
              {exchangeSentence}
              {unfit}
            </p>
          ) : nothingDue ? (
            <p className={styles.panel}>No refund is due for this return.</p>
          ) : props.account ? (
            <RefundAccountFields
              id={`${uid}-account`}
              legend="Where should we send your refund?"
              value={account}
              onChange={(change) => {
                setAccount((current) => ({ ...current, ...change }))
                setAccountErrors((errors) => Object.fromEntries(Object.entries(errors).filter(([name]) => !(name in change))))
              }}
              errors={accountErrors}
              times={props.account.times}
              call={props.account.call}
            />
          ) : (
            <div className={styles.panel}>
              <p className={styles.panelTitle}>Refund to {refund.destination}</p>
              <p className={styles.muted}>{refund.detail}</p>
            </div>
          )}
        </section>
      </div>

      <aside aria-label="Your return" className={styles.aside}>
        {summary}
        <div className={styles.send}>
          <Button type="submit" size="lg" fullWidth loading={pending} loadingLabel={sent ? 'Requesting return' : 'Requesting pickup'} className={styles.submit}>
            {sent ? 'Request return' : 'Request pickup'}
          </Button>
          {noneChosen ? (
            <p id={`${uid}-none`} role="alert" className={styles.error}>
              <Icon name="alert" size={16} />
              {open.length === 1 ? 'Choose the item you would like to return.' : 'Choose at least one item to return.'}
            </p>
          ) : null}
          {formError ? (
            <p role="alert" className={styles.error}>
              <Icon name="alert" size={16} />
              {formError}
            </p>
          ) : null}
        </div>
        <NextSteps
          id={`${uid}-h-next`}
          className={styles.next}
          steps={[
            confirmedBy ? `We will confirm your ${sent ? 'return number' : 'pickup'} ${confirmedBy}.` : `You will receive a return number as soon as you request the ${sent ? 'return' : 'pickup'}.`,
            sent ? 'Send us the parcel by tracked courier, with the return number inside.' : `A ${props.carrier} courier will collect your parcel on ${pickupLabel}, ${props.pickupHours}.`,
            allExchange
              ? after
                ? `${sent ? 'Once we have received it, we will' : 'We will then'} dispatch the new ${exchanges.length > 1 ? 'sizes' : 'size'}${confirmedBy ? ' and send you the tracking details.' : '. You will find the tracking details in your account.'}`
                : `The courier will deliver the new ${exchanges.length > 1 ? 'sizes' : 'size'} at the same time.`
              : refundStep,
          ]}
        />
        {policy}
      </aside>
    </ShopForm>
  )
}
