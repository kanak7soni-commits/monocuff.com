/** Dates are reasoned about in India Standard Time and written in words ("Thursday 29 October"). */

import { store } from '@/theme/store'

const TZ = store.timeZone

const dayMonth = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'long' })
const weekdayDayMonth = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})
const fullDate = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' })
const timeOfDay = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true })

/** "Thursday 29 October" (en-GB puts a comma after the weekday; the house style does not). */
export function formatWeekdayDate(date: Date): string {
  return weekdayDayMonth.format(date).replace(',', '')
}

/** "29 October" */
export function formatDayMonth(date: Date): string {
  return dayMonth.format(date)
}

/** "29 October 2026" */
export function formatFullDate(date: Date): string {
  return fullDate.format(date)
}

/** "29 October", with the year when it is not this one ("3 June 2025"): how a day of the past is written. */
export function formatShortDate(date: Date, now: Date = new Date()): string {
  return istParts(date).year === istParts(now).year ? formatDayMonth(date) : formatFullDate(date)
}

/** "Thursday 29 October", with the year when it is not this one ("Friday 1 January 2027"). */
export function formatDate(date: Date, now: Date = new Date()): string {
  const { year } = istParts(date)
  return year === istParts(now).year ? formatWeekdayDate(date) : `${formatWeekdayDate(date)} ${year}`
}

/** "Thursday 29 October at 10 am", with the year when it is not this one ("Friday 1 January 2027 at 9 am"). */
export function formatMoment(date: Date, now: Date = new Date()): string {
  return `${formatDate(date, now)} at ${formatTime(date)}`
}

/** "8:12 am", "1 pm" */
export function formatTime(date: Date): string {
  const parts = timeOfDay.formatToParts(date)
  const hour = parts.find((p) => p.type === 'hour')?.value ?? ''
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00'
  const period = (parts.find((p) => p.type === 'dayPeriod')?.value ?? '').toLowerCase().replace(/\./g, '')
  if (hour === '12' && minute === '00' && period === 'pm') return '12 noon'
  return minute === '00' ? `${hour} ${period}` : `${hour}:${minute} ${period}`
}

/** 13 → "1 pm", 10 → "10 am" (house style for times), 12 → "12 noon". */
export function hourLabel(hour24: number): string {
  if (hour24 === 12) return '12 noon'
  const h = hour24 % 12 || 12
  return `${h} ${hour24 % 24 < 12 ? 'am' : 'pm'}`
}

/** A moment's calendar day in India, as a date field holds it ("2026-10-31"). */
export function istDay(date: Date = new Date()): string {
  return date.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
}

/** The calendar date in IST as y, m, d numbers, and the IST hour. */
export function istParts(date: Date): { year: number; month: number; day: number; hour: number; weekday: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    hour12: false,
    weekday: 'short',
  }).formatToParts(date)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: Number(get('hour')) % 24,
    weekday: weekdays.indexOf(get('weekday')),
  }
}

/** Noon IST on the given IST calendar day, a safe anchor for adding whole days. */
export function istNoon(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day, 6, 30))
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000)
}

/** Whether a day in India begins at this moment. */
export function isMidnight(moment: Date): boolean {
  return istDay(moment) !== istDay(new Date(moment.getTime() - 1))
}

/** The last moment of a date's day in India: what customers are told is open "until 23 December" is open all of that day. */
export function endOfDay(date: Date): Date {
  return new Date(`${istDay(date)}T23:59:59.999+05:30`)
}
