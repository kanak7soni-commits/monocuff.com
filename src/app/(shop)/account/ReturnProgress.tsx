import { formatDayMonth, formatWeekdayDate } from '@/lib/dates'
import { piecesInSentence } from '@/lib/order-summary'
import type { AccountReturn } from '@/server/account'
import { getSettings } from '@/server/site'
import { Amount, refundDestination } from './shared'
import styles from './overview.module.css'

type Step = { label: string; when: string | null; state: 'done' | 'current' | 'upcoming' }

/** What the store promises about returns now (Settings, Policies), and its name for "your Stitchford credit". */
interface Promised {
  /** "between 10 am and 6 pm" */
  pickupHours: string
  /** "5 to 7 working days" */
  refundWindow: string
  returnCheckDays: number
  storeName: string
}

/** The step that is the latest update, by status: the pickup (booked or made), the return received, the refund. */
const LATEST = { requested: 0, pickup_scheduled: 0, picked_up: 0, received: 1, refunded: 2, exchanged: 2, cancelled: 0 } as const

function pickupDay(date: string | null): Date | null {
  return date ? new Date(`${date}T12:00:00+05:30`) : null
}

/** "the Oxford Shirt", "the Oxford Shirt and the Linen Shirt", for the middle of a sentence. */
function items(ret: AccountReturn): string {
  return piecesInSentence(ret.lines.map((l) => l.name))
}

function steps(ret: AccountReturn, p: Promised): Step[] {
  const collected = ret.status === 'picked_up' || ret.status === 'received' || ret.status === 'refunded'
  const pickup = pickupDay(ret.pickupDate)
  if (ret.resolution === 'exchange') {
    const sizes = ret.lines.map((l) => l.exchangeSize).filter(Boolean)
    const delivered = sizes.length === 1 ? `Size ${sizes[0]} delivered` : 'New sizes delivered'
    // Once the item has been picked up, the new size is with the customer: the courier delivers it at the pickup.
    if (collected) {
      return [
        { label: 'Picked up', when: pickup ? formatDayMonth(pickup) : null, state: 'done' },
        { label: delivered, when: 'At the time of pickup', state: 'current' },
      ]
    }
    return [
      { label: 'Pickup booked', when: pickup ? `${formatWeekdayDate(pickup)}, ${p.pickupHours}` : null, state: 'current' },
      { label: delivered, when: 'At the time of pickup', state: 'upcoming' },
    ]
  }
  const list: Omit<Step, 'state'>[] = [
    collected
      ? { label: 'Picked up', when: pickup ? formatDayMonth(pickup) : null }
      : { label: 'Pickup booked', when: pickup ? `${formatWeekdayDate(pickup)}, ${p.pickupHours}` : null },
    { label: 'Return received', when: null },
    { label: 'Refund issued', when: ret.refundedAt ? formatDayMonth(ret.refundedAt) : null },
    {
      label: 'Refund credited',
      when: ret.refundExpectedBy ? `By ${formatDayMonth(pickupDay(ret.refundExpectedBy)!)}` : `Within ${p.refundWindow}`,
    },
  ]
  const current = LATEST[ret.status]
  return list.map((s, i) => ({ ...s, state: i < current ? 'done' : i === current ? 'current' : 'upcoming' }))
}

function heading(ret: AccountReturn): string {
  if (ret.resolution === 'exchange') return ret.status === 'picked_up' || ret.status === 'received' ? 'Your exchange is complete' : 'Your exchange is booked'
  switch (ret.status) {
    case 'picked_up':
      return 'Your return is on its way to us'
    case 'received':
      return 'We have received your return'
    case 'refunded':
      return 'Your refund has been issued'
    default:
      return 'Your pickup is booked'
  }
}

function Summary({ ret, p }: { ret: AccountReturn; p: Promised }) {
  const to = refundDestination(ret.paidWith, ret.refundTo, p.storeName)
  const pickup = pickupDay(ret.pickupDate)
  const what = items(ret)
  const checkTime = `${p.returnCheckDays} working ${p.returnCheckDays === 1 ? 'day' : 'days'}`
  if (ret.resolution === 'exchange' && (ret.status === 'picked_up' || ret.status === 'received')) {
    return (
      <>
        The courier collected {what}
        {pickup ? ` on ${formatDayMonth(pickup)}` : ''} and delivered the new {ret.lines.length > 1 ? 'sizes' : 'size'}.
      </>
    )
  }
  if (ret.resolution === 'exchange') {
    return (
      <>
        The courier will collect {what}
        {pickup ? ` on ${formatWeekdayDate(pickup)}, ${p.pickupHours},` : ''} and deliver the new {ret.lines.length > 1 ? 'sizes' : 'size'} at the same
        time. Exchanges are free.
      </>
    )
  }
  switch (ret.status) {
    case 'refunded':
      return (
        <>
          We have refunded <Amount value={ret.refundAmount} /> for {what}. It will reach {to}{' '}
          {ret.refundExpectedBy ? `by ${formatDayMonth(pickupDay(ret.refundExpectedBy)!)}` : `within ${p.refundWindow}`}.
        </>
      )
    case 'received':
      return (
        <>
          We are checking {what} and will issue your refund of <Amount value={ret.refundAmount} /> to {to} within {checkTime} of receiving{' '}
          {ret.lines.length > 1 ? 'them' : 'it'}.
        </>
      )
    case 'picked_up':
      return (
        <>
          The courier collected {what}
          {pickup ? ` on ${formatDayMonth(pickup)}` : ''}. We check returns within {checkTime} of receiving them, and will then refund{' '}
          <Amount value={ret.refundAmount} /> to {to}.
        </>
      )
    default:
      return (
        <>
          The courier will collect {what}
          {pickup ? ` on ${formatWeekdayDate(pickup)}, ${p.pickupHours}` : ''}. We check returns within {checkTime} of receiving them, and
          will then refund <Amount value={ret.refundAmount} /> to {to}.
        </>
      )
  }
}

const spoken = { done: 'completed', current: 'latest update', upcoming: 'to come' } as const

/**
 * A return in progress (Account board, "Your refund has been issued"): what happens and when, and
 * the steps with a selvedge bar under each one completed.
 */
export async function ReturnProgress({ ret, headingLevel = 2 }: { ret: AccountReturn; headingLevel?: 2 | 3 }) {
  const id = `return-${ret.number}`
  const Heading = `h${headingLevel}` as const
  const { store, policies } = await getSettings()
  const p: Promised = { ...policies.promises, storeName: store.name }
  const list = steps(ret, p)
  return (
    <section aria-labelledby={id} className={styles.refund}>
      <div className={styles.refundText}>
        <p className={styles.kicker}>
          Return {ret.number} from order {ret.orderNumber}
        </p>
        <Heading id={id} className={styles.h2}>
          {heading(ret)}
        </Heading>
        <p className={styles.body}>
          <Summary ret={ret} p={p} />
        </p>
      </div>
      <ol aria-label="Return progress" className={list.length === 2 ? `${styles.progress} ${styles.progressTwo}` : styles.progress}>
        {list.map((step) => (
          <li key={step.label} className={styles[`step_${step.state}`]} aria-current={step.state === 'current' ? 'step' : undefined}>
            <span className={styles.stepBar} aria-hidden="true" />
            <span className={styles.stepText}>
              <span className={styles.stepLabel}>
                {step.label}
                <span className="visually-hidden">, {spoken[step.state]}</span>
              </span>
              {step.when ? <span className={styles.stepWhen}>{step.when}</span> : null}
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}
