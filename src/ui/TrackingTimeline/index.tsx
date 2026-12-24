import { Fragment } from 'react'
import { trackingSteps, type TrackingEvent, type TrackingState } from '@/lib/tracking'
import { keepUnits } from '@/lib/typeset'
import styles from './TrackingTimeline.module.css'

export type { TrackingEvent }

export interface TrackingTimelineProps {
  /** The shipment's scans (`shipment.events`), in any order. */
  events: TrackingEvent[]
  /** The label of the step to mark as the latest update; defaults to the most recent scan. */
  current?: string | null
  /** Steps still to come; defaults to "Out for delivery" and "Delivered". */
  upcoming?: string[]
  /** The small heading above the steps. Default "Tracking updates"; null leaves it out. */
  heading?: string | null
  /** The heading's level in the page's outline. Default 3. */
  headingLevel?: 2 | 3 | 4
  /** For "Today" and "Yesterday"; defaults to now. */
  now?: Date
  className?: string
}

const spoken: Record<TrackingState, string> = {
  done: 'completed',
  current: 'latest update',
  upcoming: 'to come',
}

/** Digits in tabular figures, the words around them as they are: "Today, 8:12 am". */
function Figures({ text }: { text: string }) {
  return (
    <>
      {keepUnits(text).split(/(\d+)/).map((part, index) =>
        /^\d+$/.test(part) ? (
          <span key={index} className="num">
            {part}
          </span>
        ) : (
          <Fragment key={index}>{part}</Fragment>
        ),
      )}
    </>
  )
}

function Marker({ state }: { state: TrackingState }) {
  return (
    <svg className={styles.marker} width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      {state === 'done' ? (
        <>
          <circle cx="10" cy="10" r="9" className={styles.doneDisc} />
          <path d="M6.2 10.2 8.7 12.6 13.8 7.6" fill="none" strokeWidth="1.6" className={styles.doneTick} />
        </>
      ) : state === 'current' ? (
        <>
          <circle cx="10" cy="10" r="8.6" strokeWidth="1.6" className={styles.currentRing} />
          <circle cx="10" cy="10" r="3.6" className={styles.currentDot} />
        </>
      ) : (
        <circle cx="10" cy="10" r="8.6" strokeWidth="1.4" className={styles.toComeRing} />
      )}
    </svg>
  )
}

/**
 * Shipment tracking as vertical steps (Account board): completed steps in madras green with their date,
 * the latest update marked and set in a heavier weight with its time, and the steps still to come
 * in muted text along a dotted line. Times and dates use tabular figures.
 */
export function TrackingTimeline({
  events,
  current,
  upcoming,
  heading = 'Tracking updates',
  headingLevel = 3,
  now,
  className,
}: TrackingTimelineProps) {
  const steps = trackingSteps(events, { current, upcoming, now })
  if (steps.length === 0) return null
  const Heading = `h${headingLevel}` as const
  return (
    <div className={className ? `${styles.timeline} ${className}` : styles.timeline}>
      {heading ? <Heading className={styles.heading}>{heading}</Heading> : null}
      <ol className={styles.list}>
        {steps.map((step, index) => (
          <li
            key={`${step.label}-${index}`}
            className={`${styles.step} ${styles[step.state]}`}
            aria-current={step.state === 'current' ? 'step' : undefined}
          >
            {index < steps.length - 1 ? <span className={styles.line} aria-hidden="true" /> : null}
            <Marker state={step.state} />
            <span className={styles.text}>
              <span className={styles.label}>
                {step.label}
                {step.location ? (
                  <>
                    , <span className={styles.location}>{step.location}</span>
                  </>
                ) : null}
                <span className="visually-hidden">, {spoken[step.state]}</span>
              </span>
              {step.when ? (
                <span className={styles.when}>
                  <Figures text={step.when.time ? `${step.when.day}, ${step.when.time}` : step.when.day} />
                </span>
              ) : null}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}
