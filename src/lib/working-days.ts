/**
 * Working days: the one place that says which days the shop dispatches orders and the courier
 * delivers and collects (Settings, Delivery, Working days), with its holidays left out. Every date
 * the shop states is counted here: dispatch and delivery (src/lib/delivery.ts), return pickups
 * (src/server/returns.ts) and refunds (src/lib/refunds.ts, on the banks' own days). Days are calendar
 * days in India.
 * Pure: the shop, the server, the office and the tests share it.
 */

import { addDays, hourLabel, istNoon, istParts } from './dates'

/** Sunday to Saturday, by the number `istParts` gives them. */
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const

/** Monday first, as a week is written in India. */
export const WEEK: readonly number[] = [1, 2, 3, 4, 5, 6, 0]

/** What the shop starts with, for dispatch and for the courier. */
export const MONDAY_TO_SATURDAY: readonly number[] = [1, 2, 3, 4, 5, 6]

/** Days on which nothing is dispatched, delivered or collected, first and last included (YYYY-MM-DD). */
export interface Holiday {
  name: string
  from: string
  to: string
}

export interface WorkingCalendar {
  /** The weekdays orders are dispatched (0 is Sunday). */
  dispatchDays: readonly number[]
  /** The weekdays the courier delivers and collects. */
  courierDays: readonly number[]
  holidays: readonly Holiday[]
}

/** Whose days are counted: the shop's (dispatch) or the courier's (delivery, pickup). */
export type DaysOf = 'shop' | 'courier'

/** "2026-10-29": the calendar day in India. */
export function istDay(date: Date): string {
  const p = istParts(date)
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`
}

export function isWorkingDay(date: Date, whose: DaysOf, calendar: WorkingCalendar): boolean {
  const days = whose === 'shop' ? calendar.dispatchDays : calendar.courierDays
  if (!days.includes(istParts(date).weekday)) return false
  const day = istDay(date)
  return !calendar.holidays.some((h) => h.from <= day && day <= h.to)
}

/** No run of holidays is longer (Settings, Delivery keeps each to 60 days), so a search for a working day always ends. */
const LONGEST_SEARCH = 1000

/** The day `days` working days after `from` (noon in India); `days` 0 is that same day, working or not. */
export function addWorkingDays(from: Date, days: number, whose: DaysOf, calendar: WorkingCalendar): Date {
  const start = istParts(from)
  let day = istNoon(start.year, start.month, start.day)
  let left = Math.max(0, Math.floor(days))
  for (let i = 0; left > 0 && i < LONGEST_SEARCH; i++) {
    day = addDays(day, 1)
    if (isWorkingDay(day, whose, calendar)) left -= 1
  }
  return day
}

/** How many working days are left until `day`, not counting today: 0 when it is today, null once it has passed. */
export function workingDaysLeft(now: Date, day: Date, whose: DaysOf, calendar: WorkingCalendar): number | null {
  const last = istDay(day)
  if (istDay(now) > last) return null
  let left = 0
  for (let at = addDays(now, 1); istDay(at) <= last; at = addDays(at, 1)) if (isWorkingDay(at, whose, calendar)) left += 1
  return left
}

/* ───────────────────────── In words ───────────────────────── */

/** "Monday to Saturday", "Monday to Friday and Sunday", "Tuesday, Thursday and Saturday", and one day alone as "Wednesdays", to complete "Our working days are …". */
export function weekdaysPhrase(days: readonly number[]): string {
  const runs: number[][] = []
  for (const day of WEEK) {
    if (!days.includes(day)) continue
    const last = runs.at(-1)
    if (last && WEEK.indexOf(day) === WEEK.indexOf(last.at(-1)!) + 1) last.push(day)
    else runs.push([day])
  }
  const words = runs.flatMap((run) => (run.length > 2 ? [`${WEEKDAYS[run[0]!]} to ${WEEKDAYS[run.at(-1)!]}`] : run.map((day) => WEEKDAYS[day]!)))
  if (days.length === 1) return `${words[0]}s`
  return words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`
}

/** "1 working day", "3 working days". */
export function workingDays(count: number | string): string {
  return `${count} working ${String(count) === '1' ? 'day' : 'days'}`
}

/** The shortest of several times to the longest, whatever their order: "3 to 5 working days", or "4 working days" when they are all the same. */
export function workingDaysRange(times: readonly number[]): string {
  const [shortest, longest] = [Math.min(...times), Math.max(...times)]
  return shortest === longest ? workingDays(longest) : `${shortest} to ${workingDays(longest)}`
}

/**
 * The standard delivery times in one phrase: "3 working days to Mumbai, Delhi NCR, Bengaluru and the
 * rest of Maharashtra, 5 to the rest of India", with the home state apart when it takes longer or
 * less than the express cities. "Working days" is said once, and again where one day stands beside
 * several. The office's editor gives the days as they are typed. `homeState` is what stands for it beside the
 * cities (`besideCities`, src/lib/pin-states.ts), or null where they hold all of it.
 */
export function standardTimesPhrase(days: Readonly<Record<'metro' | 'sameState' | 'rest', number | string>>, cities: string, homeState: string | null): string {
  const near: [number | string, string][] =
    homeState === null
      ? [[days.metro, cities]]
      : days.metro === days.sameState
        ? [[days.metro, `${cities.replace(' and ', ', ')} and ${homeState}`]]
        : [
            [days.metro, cities],
            [days.sameState, homeState],
          ]
  const one = (count: number | string) => String(count) === '1'
  return [...near, [days.rest, 'the rest of India'] as const]
    .map(([count, place], i, all) => `${i > 0 && one(count) === one(all[i - 1]![0]) ? count : workingDays(count)} to ${place}`)
    .join(', ')
}

/**
 * When a standard order is dispatched, to complete "Orders are dispatched …": "on the next working
 * day" as the shop starts; "within 3 working days" when an order takes longer to prepare; "on the
 * same working day if placed before 2 pm, or on the next working day" when it takes none.
 */
export function dispatchPhrase(rules: { prepareDays: number; dispatchCutoffHour: number }): string {
  if (rules.prepareDays === 0) return `on the same working day if placed before ${hourLabel(rules.dispatchCutoffHour)}, or on the next working day`
  return rules.prepareDays === 1 ? 'on the next working day' : `within ${rules.prepareDays} working days`
}
