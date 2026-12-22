/**
 * How the office writes times and counts, in the house style (DESIGN.md §13): dates in words,
 * times as "10:12 am", IST throughout. Pure: pass `now` for "Today" and "Yesterday".
 */

import { formatDayMonth, formatFullDate, formatTime, formatWeekdayDate, istParts } from './dates'

function sameDay(a: Date, b: Date): boolean {
  const x = istParts(a)
  const y = istParts(b)
  return x.year === y.year && x.month === y.month && x.day === y.day
}

/**
 * When something happened, for tables and timelines: "Today, 10:12 am", "Yesterday, 4 pm",
 * "Tuesday 27 October, 9:05 am" within the week, "21 October, 6 pm" this year, and
 * "3 June 2025, 11 am" before it.
 */
export function formatStamp(date: Date, now: Date = new Date()): string {
  const time = formatTime(date)
  if (sameDay(date, now)) return `Today, ${time}`
  if (sameDay(date, new Date(now.getTime() - 86_400_000))) return `Yesterday, ${time}`
  const age = now.getTime() - date.getTime()
  if (age > 0 && age < 6 * 86_400_000) return `${formatWeekdayDate(date)}, ${time}`
  if (istParts(date).year === istParts(now).year) return `${formatDayMonth(date)}, ${time}`
  return `${formatFullDate(date)}, ${time}`
}

/** The day only: "Today", "Yesterday", "21 October", or "3 June 2025" before this year. */
export function formatDay(date: Date, now: Date = new Date()): string {
  if (sameDay(date, now)) return 'Today'
  if (sameDay(date, new Date(now.getTime() - 86_400_000))) return 'Yesterday'
  return istParts(date).year === istParts(now).year ? formatDayMonth(date) : formatFullDate(date)
}

/** "1 order", "12 orders": a count with its noun, singular or plural. */
export function countLabel(count: number, singular: string, plural = `${singular}s`): string {
  return `${count.toLocaleString('en-IN')} ${count === 1 ? singular : plural}`
}

/** Outbox templates whose body holds a secret: a customer's one-time sign-in code. */
export const SECRET_TEMPLATES: ReadonlySet<string> = new Set(['sign-in-code'])

/**
 * A message's body as staff may read it on the Messages screen: a sign-in code is hidden
 * ("•••••• is your sign-in code…"), so nobody in the office can use it to sign in as the customer.
 */
export function bodyForStaff(template: string, body: string): string {
  return SECRET_TEMPLATES.has(template) ? body.replace(/\d{6}/g, '••••••') : body
}
