/**
 * Shipment tracking as steps for the timeline on the account and order pages: what has
 * happened (from the carrier's scans), the latest update, and what is still to come.
 */

import { formatShortDate, formatTime, istParts } from './dates'
import { currentScans, oldestFirst } from './parcels'

/** One scan from the carrier (the shape stored on a shipment). */
export interface TrackingEvent {
  /** ISO timestamp. */
  at: string
  /** "Arrived at the Mumbai hub" */
  label: string
  /** "Andheri East" */
  location?: string
  /** The delivery date staff changed with this update ("2026-10-29"), put back when it is removed. */
  moved?: { from: string; to: string }
}

export type TrackingState = 'done' | 'current' | 'upcoming'

export interface TrackingStep {
  label: string
  location?: string
  state: TrackingState
  /** "21 October" or "Today", and the time for the latest update ("8:12 am"); null for steps to come. */
  when: { day: string; time: string | null } | null
}

/** The steps every delivery ends with, shown ahead of the parcel until they happen. */
export const FINAL_STEPS = ['Out for delivery', 'Delivered'] as const

const startsWith = (label: string, step: string) => label.toLowerCase().startsWith(step.toLowerCase())

function sameIstDay(a: Date, b: Date): boolean {
  const x = istParts(a)
  const y = istParts(b)
  return x.year === y.year && x.month === y.month && x.day === y.day
}

/** "Today", "Yesterday" or "21 October" (with the year when it is not this one), in India Standard Time. */
export function dayLabel(at: Date, now: Date): string {
  if (sameIstDay(at, now)) return 'Today'
  if (sameIstDay(at, new Date(now.getTime() - 86_400_000))) return 'Yesterday'
  return formatShortDate(at, now)
}

export interface TrackingOptions {
  /** The label of the step to mark as the latest update. Defaults to the most recent scan. */
  current?: string | null
  /** Steps still to come. Defaults to "Out for delivery" and "Delivered", less any already scanned. */
  upcoming?: readonly string[]
  /** For "Today" and "Yesterday"; defaults to the present moment. */
  now?: Date
}

/**
 * Orders the scans oldest first and marks each one: done, the current (latest) update, or to
 * come. Once a parcel is delivered every step is done and nothing is marked current.
 */
export function trackingSteps(events: readonly TrackingEvent[], options: TrackingOptions = {}): TrackingStep[] {
  const now = options.now ?? new Date()
  const sorted = oldestFirst(events.filter((e) => !Number.isNaN(Date.parse(e.at))))
  const delivered = sorted.some((e) => startsWith(e.label, 'Delivered'))

  let currentIndex = -1
  if (!delivered && sorted.length) {
    const wanted = options.current?.trim()
    const found = wanted ? sorted.findLastIndex((e) => e.label === wanted) : -1
    currentIndex = found >= 0 ? found : sorted.length - 1
  }

  const happened: TrackingStep[] = sorted.map((event, index) => {
    const at = new Date(event.at)
    const state: TrackingState = index < currentIndex || currentIndex < 0 ? 'done' : index === currentIndex ? 'current' : 'upcoming'
    const day = dayLabel(at, now)
    const time = state === 'current' || day === 'Today' ? formatTime(at) : null
    return { label: event.label, ...(event.location ? { location: event.location } : {}), state, when: { day, time } }
  })

  if (delivered) return happened
  // Steps an earlier parcel had (one that came back, or was lost) are still to come for this one.
  const scans = currentScans(sorted)
  const toCome = (options.upcoming ?? FINAL_STEPS).filter((step) => !scans.some((e) => startsWith(e.label, step)))
  return [...happened, ...toCome.map((label): TrackingStep => ({ label, state: 'upcoming', when: null }))]
}
