/**
 * Customers as the office finds, lists and downloads them (Shop, Customers), and the file of a
 * customer's own data. Pure: the pages, the download routes and the unit tests share it.
 */

import { csvFile, mobileCell } from './admin-newsletter'
import { istDateValue } from './admin-orders'
import type { Paise } from './money'

/* ───────────────────────── Who a page is about ───────────────────────── */

/**
 * A customer's place in the office's addresses: an account by its id, a guest by their mobile number
 * without the plus ("919900100001"). `/admin/customers/<this>`, and the entity id in History.
 */
export type CustomerRef = { kind: 'account'; id: string } | { kind: 'guest'; mobile: string }

export function customerRef(raw: unknown): CustomerRef | null {
  if (typeof raw !== 'string') return null
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) return { kind: 'account', id: raw.toLowerCase() }
  if (/^91[6-9]\d{9}$/.test(raw)) return { kind: 'guest', mobile: `+${raw}` }
  return null
}

export const guestRef = (mobile: string) => mobile.replace(/^\+/, '')

/** "+91 98••• ••873": a number no longer kept, for History. */
export function maskedMobile(mobile: string): string {
  const digits = mobile.replace(/^\+91/, '')
  return `+91 ${digits.slice(0, 2)}••• ••${digits.slice(-3)}`
}

/** How an account signs in, in words: a one-time code to its mobile number, to its email address once that was confirmed, or either. */
export function signInWays({ mobile, emailSignsIn }: { mobile: string | null; emailSignsIn: boolean }): string {
  if (mobile && emailSignsIn) return 'Code by SMS or email'
  if (emailSignsIn) return 'Code by email'
  return mobile ? 'Code by SMS' : 'Not set up'
}

/* ───────────────────────── Filters ───────────────────────── */

export const CUSTOMER_KINDS = [
  { value: 'account', label: 'With an account' },
  { value: 'guest', label: 'Guests' },
] as const

export const ORDER_COUNTS = [
  { value: '0', label: 'No orders', from: 0, to: 0 },
  { value: '1', label: '1 order', from: 1, to: 1 },
  { value: '2', label: '2 or more', from: 2, to: null },
  { value: '5', label: '5 or more', from: 5, to: null },
] as const

/** Amounts spent, in whole rupees, as an "at least" filter; the label is given its amount by the page. */
export const SPENT_FROM = ['1000', '2500', '5000', '10000', '25000'] as const

export const LAST_ORDERS = [
  { value: '30', label: 'In the last 30 days', within: 30, before: null },
  { value: '90', label: 'In the last 90 days', within: 90, before: null },
  { value: '365', label: 'In the last 12 months', within: 365, before: null },
  { value: 'over-180', label: 'More than 6 months ago', within: null, before: 180 },
  { value: 'over-365', label: 'More than 12 months ago', within: null, before: 365 },
] as const

export const NEWSLETTER_CHOICES = [
  { value: 'yes', label: 'Subscribed' },
  { value: 'no', label: 'Not subscribed' },
] as const

const values = <T extends string>(list: readonly { value: T }[]) => list.map((entry) => entry.value)
export const CUSTOMER_FILTER_VALUES = {
  kind: values(CUSTOMER_KINDS),
  orders: values(ORDER_COUNTS),
  spent: SPENT_FROM,
  last: values(LAST_ORDERS),
  newsletter: values(NEWSLETTER_CHOICES),
} as const

/* ───────────────────────── The list, downloaded ───────────────────────── */

export interface CustomerExportRow {
  kind: 'account' | 'guest'
  name: string | null
  mobile: string | null
  email: string | null
  city: string | null
  orders: number
  spent: Paise
  lastOrderAt: Date | null
  joinedAt: Date
  newsletter: boolean
}

/** `spent`: with what each customer spent. */
export function customersCsv(rows: readonly CustomerExportRow[], { spent }: { spent: boolean }): string {
  return csvFile([
    ['Name', 'Mobile', 'Email address', 'City', 'Customer', 'Orders', ...(spent ? ['Amount spent (₹)'] : []), 'Last order', 'Customer since', 'Newsletter'],
    ...rows.map((r) => [
      r.name,
      mobileCell(r.mobile),
      r.email,
      r.city,
      r.kind === 'account' ? 'Account' : 'Guest',
      r.orders,
      ...(spent ? [r.spent / 100] : []),
      r.lastOrderAt ? istDateValue(r.lastOrderAt) : '',
      istDateValue(r.joinedAt),
      r.newsletter ? 'Subscribed' : 'Not subscribed',
    ]),
  ])
}

export const customersFileName = (now: Date = new Date()) => `customers-${istDateValue(now)}.csv`

/* ───────────────────────── A customer's own data, as one file ───────────────────────── */

/** One part of the file: facts, or a table. An empty table says `empty`. */
export type DataSection =
  | { title: string; facts: readonly (readonly [label: string, value: string])[] }
  | { title: string; head: readonly string[]; rows: readonly (readonly string[])[]; empty: string }

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** The file as a page any browser opens and prints, with nothing loaded from elsewhere. */
export function customerDataPage(input: { shop: string; name: string; prepared: string; contact: string; sections: readonly DataSection[] }): string {
  const e = escapeHtml
  // In a table a very long word may be divided, so that every column stays on the paper: an address of a page, a number. Between the letters of an Indian script it would part a letter from its sign.
  const cellText = (text: string) => e(text.replace(/[!-~]{24}(?=[!-~])/g, '$&\0')).replaceAll('\0', '<wbr>')
  const section = (s: DataSection) => {
    if ('facts' in s) return `<h2>${e(s.title)}</h2>\n<dl>${s.facts.map(([label, value]) => `<dt>${e(label)}</dt><dd>${e(value)}</dd>`).join('')}</dl>`
    if (!s.rows.length) return `<h2>${e(s.title)}</h2>\n<p>${e(s.empty)}</p>`
    return `<h2>${e(s.title)}</h2>\n<table><thead><tr>${s.head.map((h) => `<th scope="col">${e(h)}</th>`).join('')}</tr></thead><tbody>${s.rows
      .map((row) => `<tr>${row.map((cell) => `<td>${cellText(cell)}</td>`).join('')}</tr>`)
      .join('')}</tbody></table>`
  }
  return `<!DOCTYPE html>
<html lang="en-IN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(input.shop)}: personal data of ${e(input.name)}</title>
<style>
body{font:16px/1.5 system-ui,sans-serif;max-width:60rem;margin:2rem auto;padding:0 1rem}
h1{font-size:1.6rem}h2{font-size:1.15rem;margin-top:2rem;border-top:1px solid;padding-top:1rem}
dl{display:grid;grid-template-columns:minmax(8rem,14rem) 1fr;gap:.35rem 1rem}dd{margin:0;overflow-wrap:anywhere}
table{border-collapse:collapse;width:100%;font-size:.9rem}th,td{text-align:left;vertical-align:top;padding:.4rem .6rem .4rem 0;border-bottom:1px solid;white-space:pre-line}
</style>
</head>
<body>
<h1>Your personal data at ${e(input.shop)}</h1>
<p>Prepared for ${e(input.name)} on ${e(input.prepared)}. If you have any questions, please contact ${e(input.contact)}.</p>
${input.sections.map(section).join('\n')}
</body>
</html>
`
}
