/**
 * The office overview's words and addresses (ADMIN.md, screen 2): its days in words, and the filtered
 * lists each "Needs attention" list opens. The figures themselves are the Sales figures'
 * (./sales-figures.ts). Pure: no request, no database; safe anywhere and unit-tested.
 */

import { hrefWith } from './admin-query'
import { formatDayMonth, formatWeekdayDate } from './dates'

/** How many days the overview's longer figures cover, today included. */
export const OVERVIEW_DAYS = 7

/** How many items each "Needs attention" list shows before "View all". */
export const OVERVIEW_LIST_SIZE = 5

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
  /** Returns on their way back, collected or sent by the customer, the first requested at the top. */
  toReceive: '/admin/returns?status=to_receive&sort=requested&dir=asc',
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
