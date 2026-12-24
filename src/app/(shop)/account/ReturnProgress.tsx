import { formatDate, formatDayMonth, formatShortDate, formatWeekdayDate } from '@/lib/dates'
import { notInParcel, piecesInSentence, withQuantity } from '@/lib/order-summary'
import { returnRefundTiming } from '@/lib/refund-account'
import { afterReturnFee, refundCall, refundDestination as accountDestination, refundInWords, refundWithin } from '@/lib/refunds'
import { courierInSentence, type ParcelCourier } from '@/lib/courier'
import { courierChargeSentence, sentenceCase } from '@/lib/return-terms'
import { returnAddress } from '@/lib/site/parcels'
import { newSizeOf, newSizesInWords, newSizesNoun, ONE_SIZE, type Exchanged } from '@/lib/sizes'
import type { AccountReturn } from '@/server/account'
import { getSettings } from '@/server/site'
import { Typeset } from '@/ui/Typeset'
import { formatMobile } from '@/server/auth'
import { RefundAccount } from './RefundAccount'
import { Amount, refundDestination } from './shared'
import styles from './overview.module.css'

type Step = { label: string; when: string | null; state: 'done' | 'current' | 'upcoming' }

/** What the store promises about returns now (Settings, Policies), and its name for "your Stitchford credit". */
interface Promised {
  /** "between 10 am and 6 pm" */
  pickupHours: string
  /** "5 to 7 working days" */
  refundWindow: string
  /** "3 working days", to a UPI ID or the UPI account paid from. */
  fastRefundWindow: string
  returnCheckDays: number
  storeName: string
  /** Where customers send a return themselves (src/lib/site/parcels.ts), and the courier's receipt. */
  returnTo: string
  careEmail: string
}

/** The step that is the latest update, by status: the pickup (booked or made), the return received, the refund. */
const LATEST = { requested: 0, pickup_scheduled: 0, picked_up: 0, received: 1, refunded: 2, exchanged: 2, closed: 2, cancelled: 0 } as const

/** How soon this return's refund arrives, by where it goes. */
const withinOf = (ret: AccountReturn, p: Promised) => refundWithin(returnRefundTiming(ret.refundAccount, ret.paidWith?.method), p)

/** With no refund due: every item is exchanged, was not accepted or was not in the parcel, or all that was paid for the order is refunded without it. */
const noRefund = (ret: AccountReturn) => ret.status === 'exchanged' || ret.refundAmount === 0
const refusedLines = (ret: AccountReturn) => ret.lines.filter((l) => l.accepted === false)
const exchangedLines = (ret: AccountReturn) => ret.lines.filter((l) => l.newSizes)

/** A stored day, "2026-10-20", as a date to write out. */
function dayOf(date: string | null): Date | null {
  return date ? new Date(`${date}T12:00:00+05:30`) : null
}

type Line = AccountReturn['lines'][number]

/** "the Oxford Shirt", "the Oxford Shirt (quantity 1 of 2) and the Linen Shirt", for the middle of a sentence: `pieces` of each, by default those that came back. */
function items(lines: Line[], pieces: (line: Line) => number = (l) => l.quantity): string {
  return piecesInSentence(lines.map((l) => withQuantity(l.named, pieces(l), l.ordered)))
}

/** Once the parcel has left the customer: collected, or received when they sent it themselves. */
const collectedBy = (status: AccountReturn['status']) => status !== 'requested' && status !== 'pickup_scheduled' && status !== 'cancelled'

const exchangedFor = (ret: AccountReturn): Exchanged[] => exchangedLines(ret).map((l) => ({ size: l.exchangeSize!, quantity: l.newSizes }))

/** "Size M", "Replacement", "New sizes": what an exchange sends. */
function newSizeLabel(ret: AccountReturn): string {
  const items = exchangedFor(ret)
  return sentenceCase(items.length === 1 && items[0]!.size !== ONE_SIZE ? newSizesInWords(items) : newSizesNoun(items))
}

function steps(ret: AccountReturn, p: Promised): Step[] {
  const collected = collectedBy(ret.status)
  const pickup = dayOf(ret.pickupDate)
  const collectedOn = dayOf(ret.collectedOn)
  const first: Omit<Step, 'state'> =
    ret.sentBy === 'customer'
      ? { label: 'Return booked', when: collected ? null : ret.parcel.carrier ? 'Your parcel is on its way to us' : 'Send the parcel by courier' }
      : collected
        ? { label: 'Picked up', when: collectedOn ? formatShortDate(collectedOn) : null }
        : ret.pickupPassed
          ? { label: 'Pickup due', when: formatDate(pickup!) }
          : { label: 'Pickup booked', when: pickup ? `${formatWeekdayDate(pickup)}, ${p.pickupHours}` : null }
  const inOrder = (list: Omit<Step, 'state'>[], current: number): Step[] => list.map((s, i) => ({ ...s, state: i < current ? 'done' : i === current ? 'current' : 'upcoming' }))

  if (ret.status === 'closed') {
    const back = ret.sentBack
    return inOrder([first, { label: 'Return received', when: null }, back ? { label: 'Sent back to you', when: formatShortDate(back.at) } : { label: 'Return closed', when: null }], 2)
  }
  const refused = refusedLines(ret).length > 0
  if (noRefund(ret) && (ret.resolution === 'refund' || refused)) {
    const received = { label: 'Return received', when: null }
    if (LATEST[ret.status] === 0) return inOrder([first, received], 0)
    // What is sent to the customer, the parcels already on their way first.
    const parcels = [
      ...(ret.exchangeAt === 'after' && exchangedLines(ret).length ? [{ label: `${newSizeLabel(ret)} dispatched`, at: ret.newSize ? dayOf(ret.newSize.sentOn) : null }] : []),
      ...(refused && !ret.notWanted ? [{ label: 'Sent back to you', at: ret.sentBack?.at ?? null }] : []),
    ].sort((a, b) => Number(!a.at) - Number(!b.at))
    return inOrder([first, received, ...parcels.map((x) => ({ label: x.label, when: x.at ? formatShortDate(x.at) : null }))], 1 + parcels.filter((x) => x.at).length)
  }
  if (ret.resolution === 'exchange') {
    if (ret.exchangeAt === 'after') {
      const wait = collected ? null : `After ${ret.sentBy === 'customer' ? 'we receive your parcel' : 'the pickup'}`
      const sent = { label: `${newSizeLabel(ret)} dispatched`, when: ret.newSize ? formatShortDate(dayOf(ret.newSize.sentOn)!) : wait }
      return inOrder([first, sent], ret.newSize ? 1 : 0)
    }
    // Once the item has been picked up, the new size is with the customer: the courier delivers it at the pickup.
    return inOrder([first, { label: `${newSizeLabel(ret)} delivered`, when: 'At the time of pickup' }], collected ? 1 : 0)
  }
  const refundedOn = ret.refundedAt ? formatShortDate(ret.refundedAt) : null
  return inOrder(
    [
      first,
      { label: 'Return received', when: null },
      ...(ret.refundedInCash
        ? [{ label: 'Refunded in cash', when: refundedOn }]
        : [
            { label: 'Refund issued', when: refundedOn },
            { label: 'Refund credited', when: ret.refundExpectedBy ? `By ${formatDayMonth(dayOf(ret.refundExpectedBy)!)}` : sentenceCase(withinOf(ret, p)) },
          ]),
    ],
    LATEST[ret.status],
  )
}

function heading(ret: AccountReturn): string {
  if (ret.status === 'closed') {
    const back = refusedLines(ret).reduce((n, l) => n + l.quantity, 0)
    return !ret.sentBack ? 'Your return is closed' : back === 1 ? 'Your item is on its way back to you' : 'Your items are on their way back to you'
  }
  if (ret.resolution === 'exchange' || ret.status === 'exchanged') {
    if (ret.exchangeAt === 'after') {
      if (ret.newSize) return 'Your exchange has been dispatched'
      return ret.status !== 'received' ? 'Your exchange is booked' : ret.lines.some((l) => l.inReturn) ? 'We have received your parcel' : 'We have checked your return'
    }
    if (exchangedLines(ret).some((l) => !l.inReturn)) return 'We have received your parcel'
    return collectedBy(ret.status) ? 'Your exchange is complete' : 'Your exchange is booked'
  }
  switch (ret.status) {
    case 'picked_up':
      return 'Your return is on its way to us'
    case 'received':
      return ret.refundAmount > 0 ? 'We have received your return' : 'We have checked your return'
    case 'refunded':
      return 'Your refund has been issued'
    default:
      return ret.sentBy === 'customer' || ret.pickupPassed ? 'Your return is booked' : 'Your pickup is booked'
  }
}

/** "with Blue Dart, AWB 77312045881", with a link to the courier's own tracking page when it has one. */
function Parcel({ parcel }: { parcel: ParcelCourier }) {
  if (!parcel.carrier) return null
  return (
    <>
      {' '}
      with {courierInSentence(parcel.carrier)}
      {parcel.awb ? (
        <>
          , AWB{' '}
          <span className="num" translate="no">
            {parcel.awb}
          </span>
        </>
      ) : null}
      {parcel.trackingUrl ? (
        <>
          {' '}
          (<a href={parcel.trackingUrl}>track the parcel</a>)
        </>
      ) : null}
    </>
  )
}

/** The new size for the middle of a sentence: "size XL", of a return with other items "the Oxford Shirt in size XL", of several items "your new sizes". */
function newSize(ret: AccountReturn): string | null {
  const [first, ...others] = exchangedLines(ret)
  if (!first) return null
  const items = exchangedFor(ret)
  return others.length || ret.lines.length === 1 ? newSizesInWords(items) : newSizeOf(piecesInSentence([first.name]), items[0]!)
}

/** The new size of an exchange that is sent on its own: on its way, or when it will be. */
function NewSize({ ret }: { ret: AccountReturn }) {
  const sizes = ret.exchangeAt === 'after' ? newSize(ret) : null
  if (!sizes) return null
  if (ret.newSize) {
    return (
      <>
        {' '}
        We dispatched {sizes} on {formatShortDate(dayOf(ret.newSize.sentOn)!)}
        <Parcel parcel={ret.newSize.parcel} />.
      </>
    )
  }
  if (collectedBy(ret.status)) return ret.reached ? <> We will dispatch {sizes} and send you the tracking details.</> : <> We will dispatch {sizes}. The tracking details will be shown here.</>
  return <> We will dispatch {sizes} once {ret.sentBy === 'customer' ? 'we have received your parcel' : 'the courier has collected your parcel'}.</>
}

/** Once the other items have been refunded or exchanged, those that no refund was made for: nothing was left to refund, or the return was closed without it. */
function NotRefunded({ ret }: { ret: AccountReturn }) {
  const without = ret.lines.filter((l) => l.inReturn && !l.exchangeSize && !l.refunded)
  return without.length ? ` No refund was due for ${items(without)}.` : null
}

/** The customer's own courier, paid back apart from the refund. */
function CourierPaid({ ret }: { ret: AccountReturn }) {
  if (ret.courierPaid === null) return null
  return (
    <>
      {' '}
      We have reimbursed your courier charge of <Amount value={ret.courierPaid} />.
    </>
  )
}

/** What did not come in the parcel, the items not accepted, each with the reason given to the customer, and the parcel they are sent back in. */
function NotAccepted({ ret }: { ret: AccountReturn }) {
  const refused = refusedLines(ret)
  const pieces = refused.reduce((n, l) => n + l.quantity, 0)
  return (
    <>
      {ret.lines.map((l) => {
        const missing = notInParcel(piecesInSentence([l.named]), l.quantity, l.booked)
        return missing ? <span key={l.orderLineId}> {missing}</span> : null
      })}
      {refused.map((l) => (
        <span key={l.orderLineId}>
          {' '}
          We could not accept {items([l])}
          {l.refusal ? (
            <>
              : <Typeset text={sentence(l.refusal)} />
            </>
          ) : (
            '.'
          )}
        </span>
      ))}
      {ret.sentBack ? (
        <>
          {' '}
          We dispatched {refused.length > 1 ? 'them' : pieces > 1 ? `the ${pieces} items` : 'it'} back to you on {formatShortDate(ret.sentBack.at)}
          <Parcel parcel={ret.sentBack.parcel} />.
        </>
      ) : null}
    </>
  )
}

const sentence = (words: string) => (/[.!?]$/.test(words.trim()) ? words.trim() : `${words.trim()}.`)

/** The day of the pickup has gone, and nothing says that the courier came: what was to happen on it, and what to do if it did not. */
function PickupPassed({ ret, what, handedOver }: { ret: AccountReturn; what: string; handedOver: string | null }) {
  return (
    <>
      The courier was due to collect {what}
      {handedOver ? ` and deliver ${handedOver}` : ''} on {formatDate(dayOf(ret.pickupDate)!)}. If your parcel has not been collected, please contact customer care and we will arrange a new pickup date.
    </>
  )
}

function Summary({ ret, p }: { ret: AccountReturn; p: Promised }) {
  const to = ret.refundAccount ? accountDestination({ method: ret.refundAccount.kind, payee: ret.refundAccount, paidBy: null }) : refundDestination(ret.paidWith, ret.refundTo, p.storeName)
  const pickup = dayOf(ret.pickupDate)
  const collectedOn = dayOf(ret.collectedOn)
  const accepted = ret.lines.filter((l) => l.inReturn)
  const refunded = ret.lines.filter((l) => l.inRefund)
  // The return fee is taken once, from the first refund.
  const refundNow = <Typeset text={refundInWords({ amount: ret.refundAmount - ret.refundedBefore, returnFee: ret.refundedBefore ? 0 : ret.returnFee })} />
  // The parcel itself, when nothing of the return was in it.
  const what = items((ret.status === 'received' || ret.status === 'refunded') && refunded.length ? refunded : accepted) || 'your parcel'
  const checkTime = `${p.returnCheckDays} working ${p.returnCheckDays === 1 ? 'day' : 'days'}`
  // The courier hands it over when it collects the return.
  const handedOver = ret.exchangeAt === 'pickup' ? newSize(ret) : null
  if (ret.status === 'closed') {
    return (
      <>
        {ret.sentBack ? null : 'Your return has been completed. No further action is needed.'}
        <NotAccepted ret={ret} />
        <CourierPaid ret={ret} />
      </>
    )
  }
  if (ret.resolution === 'exchange' && ret.exchangeAt === 'pickup' && !refusedLines(ret).length) {
    return collectedBy(ret.status) ? (
      <>
        The courier collected {what}
        {collectedOn ? ` on ${formatShortDate(collectedOn)}` : ''} and delivered {handedOver}.
        <NotAccepted ret={ret} />
      </>
    ) : ret.pickupPassed ? (
      <PickupPassed ret={ret} what={what} handedOver={handedOver} />
    ) : (
      <>
        The courier will collect {what}
        {pickup ? <Typeset text={` on ${formatWeekdayDate(pickup)}, ${p.pickupHours},`} /> : null} and deliver {handedOver} at the same time.
        Exchanges are free.
      </>
    )
  }
  const refund = ret.resolution === 'refund' && ret.refundAmount > 0
  // An amount for some of the items, the others being exchanged, names what it is for.
  const refundFor = refunded.length && refunded.length < ret.lines.length ? ` for ${items(refunded)}` : ''
  const then = refund ? (
    <>
      {' '}
      We check returns within {checkTime} of receiving them, and will then refund {refundNow}
      {refundFor} to {to}.
    </>
  ) : null
  // One item refunded after the others: each amount beside its own items.
  const before = ret.refundedBefore ? (
    <>
      {' '}
      We have already refunded <Typeset text={refundInWords({ amount: ret.refundedBefore, returnFee: ret.returnFee })} /> for{' '}
      {items(ret.lines.filter((l) => l.refunded && !l.inRefund))}.
    </>
  ) : null
  switch (ret.status) {
    case 'refunded':
      return (
        <>
          We have refunded {refundNow} for {what}
          {ret.refundedInCash ? ' in cash' : `. It will reach ${to} ${ret.refundExpectedBy ? `by ${formatDayMonth(dayOf(ret.refundExpectedBy)!)}` : withinOf(ret, p)}`}.{before}
          <NotRefunded ret={ret} />
          <CourierPaid ret={ret} />
          <NotAccepted ret={ret} />
          <NewSize ret={ret} />
        </>
      )
    case 'received':
      return (
        <>
          {before ? (
            <>
              We will refund {refundNow} for {what} to {to}.{before}
            </>
          ) : refund ? (
            <>
              We are checking {what} and will issue your refund of {refundNow} to {to} within {checkTime} of receiving{' '}
              {refunded.length > 1 ? 'them' : 'it'}.
            </>
          ) : (
            <>We have received {accepted.length ? items(accepted) : 'your parcel'}.</>
          )}
          <CourierPaid ret={ret} />
          <NotAccepted ret={ret} />
          <NewSize ret={ret} />
        </>
      )
    case 'picked_up':
      return (
        <>
          The courier collected {what}
          {collectedOn ? ` on ${formatShortDate(collectedOn)}` : ''}
          {handedOver ? ` and delivered ${handedOver}` : ''}.{then}
          <NewSize ret={ret} />
        </>
      )
    case 'exchanged':
      return (
        <>
          {accepted.length ? <>We have received {what}.</> : null}
          <CourierPaid ret={ret} />
          <NotAccepted ret={ret} />
          <NewSize ret={ret} />
        </>
      )
    default:
      return (
        <>
          {ret.sentBy === 'customer' ? (
            <>
              {ret.parcel.carrier ? (
                <>
                  Your parcel is on its way to us
                  <Parcel parcel={ret.parcel} />.
                </>
              ) : (
                <>
                  Please send {what} by tracked courier to {p.returnTo}, with return number <span className="unbroken" translate="no">{ret.number}</span> inside the parcel.
                </>
              )}{' '}
              <Typeset text={courierChargeSentence(ret.courierCharge, p.careEmail)} />
            </>
          ) : ret.pickupPassed ? (
            <PickupPassed ret={ret} what={what} handedOver={handedOver} />
          ) : (
            <>
              The courier will collect {what}
              {pickup ? <Typeset text={` on ${formatWeekdayDate(pickup)}, ${p.pickupHours}${handedOver ? ',' : ''}`} /> : null}
              {handedOver ? ` and deliver ${handedOver} at the same time` : ''}.
            </>
          )}
          {then}
          <NewSize ret={ret} />
        </>
      )
  }
}

/** A return that has ended, in one line on its order's page: what became of each item. `free` for a replacement, of which nothing is ever refunded. */
export function FinishedReturn({ ret, free }: { ret: AccountReturn; free: boolean }) {
  const exchanged = exchangedLines(ret)
  const exchange = ret.status === 'exchanged' ? 'exchange completed for' : ' Exchange completed for'
  return (
    <>
      Return <span className="unbroken" translate="no">{ret.number}</span>:{' '}
      {ret.status === 'closed' ? (
        free ? 'closed.' : 'closed, with no refund due.'
      ) : ret.status === 'refunded' ? (
        <>
          <Amount value={ret.refundAmount} /> refunded{ret.refundedInCash && !ret.refundedBefore ? ' in cash' : ''} for {items(ret.lines.filter((l) => l.refunded))}
          {ret.refundedAt ? ` on ${formatShortDate(ret.refundedAt)}` : ''}
          {ret.returnFee ? <Typeset text={`, ${afterReturnFee(ret.returnFee)}`} /> : null}.
        </>
      ) : null}
      {exchanged.length ? `${exchange} ${items(exchanged, (l) => l.newSizes)}.` : null}
      {ret.status === 'closed' || free ? null : <NotRefunded ret={ret} />}
      <NotAccepted ret={ret} />
      <CourierPaid ret={ret} />
    </>
  )
}

const spoken = { done: 'completed', current: 'latest update', upcoming: 'to come' } as const

/**
 * A return in progress (Account board, "Your refund has been issued"): what happens and when, and
 * the steps with a selvedge bar under each one completed.
 */
export async function ReturnProgress({ ret, headingLevel = 2 }: { ret: AccountReturn; headingLevel?: 2 | 3 }) {
  const id = `return-${ret.number}`
  const Heading = `h${headingLevel}` as const
  const settings = await getSettings()
  const p: Promised = { ...settings.policies.promises, storeName: settings.store.name, returnTo: returnAddress(settings), careEmail: settings.contact.clientServices.email }
  const list = steps(ret, p)
  return (
    <section aria-labelledby={id} className={styles.refund}>
      <div className={styles.refundText}>
        <p className={styles.kicker}>
          Return <span className="unbroken" translate="no">{ret.number}</span> from order <span className="unbroken" translate="no">{ret.orderNumber}</span>
        </p>
        <Heading id={id} className={styles.h2}>
          {heading(ret)}
        </Heading>
        <p className={styles.body}>
          <Summary ret={ret} p={p} />
        </p>
        {ret.takesAccount ? <RefundAccount returnNumber={ret.number} given={ret.refundAccount !== null} call={refundCall(formatMobile(ret.mobile))} /> : null}
      </div>
      <ol aria-label="Return progress" className={list.length === 4 ? styles.progress : `${styles.progress} ${list.length === 2 ? styles.progressTwo : styles.progressThree}`}>
        {list.map((step) => (
          <li key={step.label} className={styles[`step_${step.state}`]} aria-current={step.state === 'current' ? 'step' : undefined}>
            <span className={styles.stepBar} aria-hidden="true" />
            <span className={styles.stepText}>
              <span className={styles.stepLabel}>
                {step.label}
                <span className="visually-hidden">, {spoken[step.state]}</span>
              </span>
              {step.when ? (
                <span className={styles.stepWhen}>
                  <Typeset text={step.when} />
                </span>
              ) : null}
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}
