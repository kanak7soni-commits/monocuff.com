/**
 * The office overview's arithmetic and addresses (ADMIN.md, screen 2): the India Standard Time
 * days the figures cover, how a day's orders add up, and the filtered lists each "Needs attention"
 * list opens. Pure: no request, no database; safe anywhere and unit-tested.
 */

import { hrefWith } from './admin-query'
import { istDateValue, istDayStart } from './admin-orders'
import { addDays, formatDayMonth, formatWeekdayDate } from './dates'
import type { Paise } from './money'

/** The overview's longer period: today and the six days before it. */
export const OVERVIEW_DAYS = 7

/** How many items each "Needs attention" list shows before "View all". */
export const OVERVIEW_LIST_SIZE = 5

export interface DayWindow {
  /** The IST calendar day, "2026-10-30" (the value the Orders screen's date filters take). */
  day: string
  /** Midnight at the start of the day in India. */
  start: Date
  /** Midnight at its end (the next day's start). */
  end: Date
}

/**
 * The last `count` calendar days in India, oldest first, ending with today. India keeps one
 * offset all year (UTC+5:30, no daylight saving), so every day is 24 hours long.
 */
export function istDays(now: Date, count = OVERVIEW_DAYS): DayWindow[] {
  const today = istDayStart(istDateValue(now))!
  return Array.from({ length: Math.max(1, count) }, (_, index) => {
    const start = addDays(today, index - (Math.max(1, count) - 1))
    return { day: istDateValue(start), start, end: addDays(start, 1) }
  })
}

/** One day's orders as the database adds them up (orders placed that day, at their stored totals). */
export interface DayTally {
  day: string
  /** Orders placed that day and not cancelled since. */
  orders: number
  /** Their stored totals, including GST (paise). */
  sales: Paise
  /** The GST inside those totals (paise). */
  tax: Paise
  /** Orders placed that day and cancelled since (left out of the figures above). */
  cancelled: number
}

export interface Figures {
  orders: number
  /** Including GST. */
  sales: Paise
  /** Sales less the GST inside them. */
  net: Paise
  /** The GST inside the sales. */
  tax: Paise
  /** Sales including GST divided by orders, to the paisa; null with no orders. */
  average: Paise | null
  cancelled: number
}

/** The figures of one or more days: counts and money added up, net of GST and the average order worked out. */
export function addUp(tallies: readonly Omit<DayTally, 'day'>[]): Figures {
  const orders = tallies.reduce((n, t) => n + t.orders, 0)
  const sales = tallies.reduce((n, t) => n + t.sales, 0)
  const tax = tallies.reduce((n, t) => n + t.tax, 0)
  const cancelled = tallies.reduce((n, t) => n + t.cancelled, 0)
  return { orders, sales, tax, net: sales - tax, average: orders ? Math.round(sales / orders) : null, cancelled }
}

/** An amount to the nearest rupee, for figures that add up many orders ("₹2,56,610", not "₹2,56,610.20"). */
export function nearestRupee(amount: Paise): Paise {
  return Math.round(amount / 100) * 100
}

/**
 * Every day of `days` with its tally (a day without orders reads as zero), in the same order.
 * Tallies for days outside the window are ignored.
 */
export function fillDays(days: readonly DayWindow[], tallies: readonly DayTally[]): DayTally[] {
  const byDay = new Map(tallies.map((t) => [t.day, t]))
  return days.map((d) => byDay.get(d.day) ?? { day: d.day, orders: 0, sales: 0, tax: 0, cancelled: 0 })
}

/* ───────────────────────── Days in words ───────────────────────── */

/** An IST day ("2026-10-30") as a Date at noon in India, safe to format. */
function noonOf(day: string): Date {
  return new Date(`${day}T12:00:00+05:30`)
}

/** "Friday 30 October". */
export function dayLabel(day: string): string {
  return formatWeekdayDate(noonOf(day))
}

/** "24 to 30 October", or "28 October to 3 November" across a month's end. */
export function rangeLabel(from: string, to: string): string {
  const start = formatDayMonth(noonOf(from))
  const end = formatDayMonth(noonOf(to))
  if (from === to) return end
  const [startDay, ...startMonth] = start.split(' ')
  const [, ...endMonth] = end.split(' ')
  return startMonth.join(' ') === endMonth.join(' ') ? `${startDay} to ${end}` : `${start} to ${end}`
}

/* ───────────────────────── Where each list leads ───────────────────────── */

/**
 * The filtered office lists the overview links to (the URL conventions in
 * src/server/admin/README.md): the same parameters each list's own filters and sortable headings
 * write, so the link opens exactly the view staff would have chosen there, oldest first where
 * work is done in turn.
 */
export const OVERVIEW_LINKS = {
  /** Paid (or cash on delivery) orders waiting to be packed, oldest first. */
  toPack: '/admin/orders?status=confirmed&sort=placed&dir=asc',
  /** Packed orders waiting for the courier, oldest first. */
  toShip: '/admin/orders?status=packed&sort=placed&dir=asc',
  /** Orders on hold, those waiting longest first. */
  onHold: '/admin/orders?view=on_hold&sort=placed&dir=asc',
  /** Parcels returning to the shop, and those back and waiting to be sent again or cancelled, oldest first. */
  comingBack: '/admin/orders?view=coming_back&sort=placed&dir=asc',
  /** Checkouts waiting for their payment, oldest first. */
  unpaid: '/admin/orders?status=pending_payment&sort=placed&dir=asc',
  /** Orders with a refund due: one recorded and not yet paid, or a payment marked refund due. */
  refundDue: '/admin/orders?payment=refund_due&sort=placed&dir=asc',
  /** Returns with a pickup scheduled, earliest pickup first. */
  toPickUp: '/admin/returns?status=pickup_scheduled&sort=pickup&dir=asc',
  /** Returns requested without a pickup scheduled yet. */
  requested: '/admin/returns?status=requested&sort=requested&dir=asc',
  /** Returns collected and on their way back, earliest pickup first. */
  toReceive: '/admin/returns?status=picked_up&sort=pickup&dir=asc',
  /** Returns received and not completed, or refunded with a parcel still to be sent, the first received at the top. */
  toClose: '/admin/returns?status=to_complete&sort=received&dir=asc',
  /** Orders past their delivery date and not delivered, the longest late first. */
  late: '/admin/orders?view=late&sort=arrives&dir=asc',
  /** Sizes with 1 to 3 pieces left, fewest first. */
  lowStock: '/admin/stock?state=low&sort=stock&dir=asc',
  /** Sizes with Notify me requests waiting, most requests first. */
  waiting: '/admin/stock?state=waiting&sort=waiting&dir=desc',
  /** Complaints: those to answer come first, the longest waiting at the top. */
  complaints: '/admin/complaints',
  /** Reviews waiting to be checked, oldest first. */
  reviews: '/admin/reviews?status=pending&sort=written&dir=asc',
  /** Messages that could not be sent, and those still waiting to be. */
  failedMessages: '/admin/messages?state=failed',
  waitingMessages: '/admin/messages?state=waiting',
} as const

/** The Orders screen for orders placed between two IST days (inclusive): "/admin/orders?from=2026-10-24&to=2026-10-30". */
export function ordersPlacedHref(from: string, to: string = from): string {
  return hrefWith('/admin/orders', {}, { from, to })
}
