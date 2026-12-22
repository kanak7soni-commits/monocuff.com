/**
 * Whether the shop is open (Settings, Shop status): open; not taking orders (customers browse and
 * keep their bag and wishlist, and checkout gives way to a message); or closed (one page with the
 * message for everyone but signed-in staff). It can be planned: with a day and time to begin, the shop
 * stays open until then, and a day and time to open again opens it by itself. Every reader asks
 * `statusAt(status, now)`, so nothing has to run at those moments.
 *
 * Pure: the proxy, the pages, the office's form and the unit tests share it.
 */

import { formatTime, formatWeekdayDate } from '@/lib/dates'

export const SHOP_MODES = ['open', 'paused', 'closed'] as const
export type ShopMode = (typeof SHOP_MODES)[number]

export interface ShopStatus {
  mode: ShopMode
  /** The heading of the closed page, and its title in the browser's tab. */
  heading: string
  /** What customers read while it is not open. */
  message: string
  /** When it closes or stops taking orders by itself (ISO), or null: at once. */
  startsAt: string | null
  /** When it opens by itself (ISO), or null: until someone opens it. */
  opensAt: string | null
}

/** A status at a moment (`statusAt`): while the shop is still open before a planned closing, `planned` is what it will be from `startsAt`. */
export interface StatusNow extends ShopStatus {
  planned?: Exclude<ShopMode, 'open'>
}

/** The closed page's heading, until the owner writes another ("Opening soon"). */
export const STANDARD_HEADING = 'We are currently closed'

/** The message offered for each choice, until the owner writes another. */
export const STANDARD_MESSAGES: Readonly<Record<Exclude<ShopMode, 'open'>, string>> = {
  paused: 'We are not currently accepting new orders. You can still browse the shop and save items to your bag or wishlist.',
  closed: 'Our online shop is temporarily closed. Orders already placed will be delivered as planned, and our customer care team is available to help.',
}

const hasCome = (at: string | null, now: Date) => at !== null && now.getTime() >= Date.parse(at)

/**
 * The status at a moment: open until the time to begin, and again once the time to open has come. A
 * status read a while ago (from a cache, or drawn on a page left open) can be asked again.
 */
export function statusAt({ planned, ...status }: StatusNow, now: Date): StatusNow {
  const mode = planned ?? status.mode
  if (mode === 'open') return status
  if (hasCome(status.opensAt, now)) return { ...status, mode: 'open' }
  if (status.startsAt && !hasCome(status.startsAt, now)) return { ...status, mode: 'open', planned: mode }
  return { ...status, mode }
}

/** Milliseconds until it next changes by itself: a planned closing begins, or the shop opens again. Null when it stays as it is. */
export function changesIn(status: StatusNow, now: Date): number | null {
  const next = statusAt(status, now)
  if (next.mode === 'open' && !next.planned) return null
  const left = [next.startsAt, next.opensAt].flatMap((at) => (at && !hasCome(at, now) ? [Date.parse(at) - now.getTime()] : []))
  return left.length ? Math.min(...left) : null
}

/** Milliseconds until it opens by itself: 0 once it has, null when nothing is set (or it is open). */
export function opensIn(status: ShopStatus, now: Date): number | null {
  if (status.mode === 'open' || !status.opensAt) return null
  return Math.max(0, Date.parse(status.opensAt) - now.getTime())
}

/** "Monday 28 December at 10 am", in Indian time. */
export function opensAtWords(opensAt: string): string {
  const at = new Date(opensAt)
  return `${formatWeekdayDate(at)} at ${formatTime(at)}`
}

/**
 * The line after the message: "We will accept orders again from Monday 28 December at 10 am.", or for a closed shop,
 * which may never have been open, "We will be open from …". Null when no time is set.
 */
export function opensAgainLine(status: ShopStatus): string | null {
  if (status.mode === 'open' || !status.opensAt) return null
  const when = opensAtWords(status.opensAt)
  return status.mode === 'paused' ? `We will accept orders again from ${when}.` : `We will be open from ${when}.`
}

/** For the office while the shop is still open: "The shop closes on Saturday 26 December at 9 pm." Null when nothing is planned. */
export function plannedLine(status: StatusNow): string | null {
  if (!status.planned || !status.startsAt) return null
  return `The shop ${status.planned === 'closed' ? 'closes' : 'stops taking orders'} on ${opensAtWords(status.startsAt)}.`
}

/** The seconds to say in Retry-After while the shop is closed: until it opens, within an hour and a week; an hour when no time is set. */
export function retryAfterSeconds(status: ShopStatus, now: Date): number {
  const left = opensIn(status, now)
  return left === null ? 3600 : Math.min(7 * 86_400, Math.max(60, Math.ceil(left / 1000)))
}

/**
 * The first parts of the addresses that keep answering while the shop is closed: what a customer
 * needs for an order already placed (its payment, the account, tracking, invoices, sign-in), the
 * help and legal pages those refer to (returns, the terms, the privacy policy), and files and
 * endpoints. Everything else is the closed page.
 */
const OPEN_WHILE_CLOSED = new Set([
  'account',
  'help',
  'invoice',
  'legal',
  'order',
  'pay',
  'sign-in',
  'track',
  // Leaving the newsletter from a link in an email.
  'unsubscribe',
  'admin',
  'api',
  'images',
  'uploads',
  'textures',
  'robots.txt',
  'sitemap.xml',
  'favicon.ico',
  'icon',
  'icon.svg',
  'apple-icon',
  'apple-icon.png',
  'manifest.webmanifest',
])

/** Whether an address keeps answering while the shop is closed ("/checkout/pay/…" does, so a payment already begun can finish; "/checkout" does not). */
export function answersWhileClosed(pathname: string): boolean {
  const [first = '', second] = pathname.split('/').filter(Boolean)
  return OPEN_WHILE_CLOSED.has(first) || (first === 'checkout' && second === 'pay')
}

/* ───────────────────────── The office's date and time field ───────────────────────── */

/** An ISO moment as the field holds it, in Indian time: "2026-12-28T10:00". */
export function istDateTimeValue(iso: string): string {
  const shifted = new Date(Date.parse(iso) + 330 * 60_000)
  return Number.isNaN(shifted.getTime()) ? '' : shifted.toISOString().slice(0, 16)
}

/** "2026-12-28T10:00" in Indian time → its ISO moment; "" → null; anything else as typed, for the schema to refuse. */
export function istDateTimeFrom(value: string): string | null {
  const text = value.trim()
  if (!text) return null
  const at = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(text) ? new Date(`${text.slice(0, 16)}:00+05:30`) : null
  return at && !Number.isNaN(at.getTime()) ? at.toISOString() : text
}
