import { formatDayMonth, formatWeekdayDate } from '@/lib/dates'
import { itemNames } from '@/lib/order-summary'
import type { AccountReturn } from '@/server/account'
import { getSettings } from '@/server/site'
import { Amount, refundDestination } from './shared'
import styles from './overview.module.css'

type Step = { label: string; when: string | null; state: 'done' | 'current' | 'upcoming' }

/** What the store promises about returns now (Settings, Policies), and its name for "your Tenter credit". */
interface Promised {
  /** "between 10 am and 6 pm" */
  pickupHours: string
  /** "5 to 7 working days" */
  refundWindow: string
  returnCheckDays: number
  storeName: string
}

/** The step that is the latest update, by status: the pickup (booked or made), the check, the refund. */
const LATEST = { requested: 0, pickup_scheduled: 0, picked_up: 0, received: 1, refunded: 2, exchanged: 2, cancelled: 0 } as const

function pickupDay(date: string | null): Date | null {
  return date ? new Date(`${date}T12:00:00+05:30`) : null
}

/** "the Atelier Shirt", "the Pinafore and the Atelier Shirt", for the middle of a sentence. */
function items(ret: AccountReturn): string {
  return itemNames(ret.lines.map((l) => l.name)).replace(/^The /, 'the ')
}

function steps(ret: AccountReturn, p: Promised): Step[] {
  const collected = ret.status === 'picked_up' || ret.status === 'received' || ret.status === 'refunded'
  const pickup = pickupDay(ret.pickupDate)
  if (ret.resolution === 'exchange') {
    const sizes = ret.lines.map((l) => l.exchangeSize).filter(Boolean)
    const handedOver = sizes.length === 1 ? `Size ${sizes[0]} handed over` : 'New sizes handed over'
    // Once the courier has called, the new size is with the customer: both happened at that visit.
    if (collected) {
      return [
        { label: 'Picked up from your door', when: pickup ? formatDayMonth(pickup) : null, state: 'done' },
        { label: handedOver, when: 'At the same visit', state: 'current' },
      ]
    }
    return [
      { label: 'Pickup booked', when: pickup ? `${formatWeekdayDate(pickup)}, ${p.pickupHours}` : null, state: 'current' },
      { label: handedOver, when: 'At the same visit', state: 'upcoming' },
    ]
  }
  const list: Omit<Step, 'state'>[] = [
    collected
      ? { label: 'Picked up from your door', when: pickup ? formatDayMonth(pickup) : null }
      : { label: 'Pickup booked', when: pickup ? `${formatWeekdayDate(pickup)}, ${p.pickupHours}` : null },
    { label: 'Checked and accepted', when: null },
    { label: 'Refund issued', when: ret.refundedAt ? formatDayMonth(ret.refundedAt) : null },
    {
      label: 'Credited',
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
      return 'Your refund is on its way'
    default:
      return 'Your pickup is booked'
  }
}

function Summary({ ret, p }: { ret: AccountReturn; p: Promised }) {
  const to = refundDestination(ret.paidWith, ret.refundTo, p.storeName)
  const pickup = pickupDay(ret.pickupDate)
  const what = items(ret)
  if (ret.resolution === 'exchange' && (ret.status === 'picked_up' || ret.status === 'received')) {
    return (
      <>
        A courier collected {what}
        {pickup ? ` on ${formatDayMonth(pickup)}` : ''} and handed over the new size at the same visit.
      </>
    )
  }
  if (ret.resolution === 'exchange') {
    return (
      <>
        A courier collects {what}
        {pickup ? ` on ${formatWeekdayDate(pickup)}, ${p.pickupHours},` : ''} and hands over the new size at the same visit, at no charge.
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
          We are checking {what} and will refund <Amount value={ret.refundAmount} /> to {to} within {p.returnCheckDays} working days.
        </>
      )
    case 'picked_up':
      return (
        <>
          We collected {what}
          {pickup ? ` on ${formatDayMonth(pickup)}` : ''}. Once it reaches us, we check it within {p.returnCheckDays} working days and refund{' '}
          <Amount value={ret.refundAmount} /> to {to}.
        </>
      )
    default:
      return (
        <>
          A courier collects {what}
          {pickup ? ` on ${formatWeekdayDate(pickup)}, ${p.pickupHours}` : ''}. Once it reaches us, we check it within{' '}
          {p.returnCheckDays} working days and refund <Amount value={ret.refundAmount} /> to {to}.
        </>
      )
  }
}

const spoken = { done: 'completed', current: 'latest update', upcoming: 'to come' } as const

/**
 * A return in progress (Account board, "Your refund is on its way"): what happens and when, and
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
