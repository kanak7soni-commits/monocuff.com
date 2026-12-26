/**
 * The newsletter's subscribers as the office lists and exports them (Shop, Newsletter): where each
 * signed up, in words, and the list as a CSV file that opens safely in a spreadsheet. Pure, so the
 * page, the export route and the unit tests share it.
 */

import { istDateValue } from './admin-orders'

/** How a person agreed when staff add them to the list (Add a subscriber), kept as the subscriber's source. */
export const CONSENT_WAYS = [
  { value: 'phone', label: 'By phone' },
  { value: 'email', label: 'By email' },
  { value: 'whatsapp', label: 'On WhatsApp' },
  { value: 'in-person', label: 'In person' },
] as const

/** Where a subscriber signed up, as the office says it ("Footer", "Checkout"). Unknown sources read as stored. */
export function subscriberSource(source: string): string {
  switch (source) {
    case 'footer':
      return 'Footer'
    case 'checkout':
      return 'Checkout'
    case 'account':
      return 'Account'
    default:
      return CONSENT_WAYS.find((way) => way.value === source)?.label ?? source.charAt(0).toUpperCase() + source.slice(1)
  }
}

/**
 * One cell of a CSV file, safe to open in a spreadsheet. A cell that starts with =, +, - or @ (or a
 * tab or carriage return) would be read as a formula there, so it is kept as text with a leading
 * apostrophe, except an amount below zero ("-250.00"), which a column's sum must count; a cell with a
 * comma, quote or line break is quoted, its quotes doubled. A tracking number that a spreadsheet would
 * change (it drops the noughts in front, and rounds after 15 figures) is written as the text it is.
 */
export function csvCell(value: string | number | null | undefined): string {
  let text = value == null ? '' : String(value)
  if (typeof value === 'string' && /^(0\d+|\d{16,})$/.test(text)) text = `="${text}"`
  else if (/^[=+\-@\t\r]/.test(text) && !/^-\d+(\.\d+)?$/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** "+919820041873" as "9820041873", in every download: a number that starts with + would be read as a formula. */
export const mobileCell = (e164: string | null | undefined) => e164?.replace(/^\+91/, '') ?? ''

type CsvRow = readonly (string | number | null | undefined)[]

/** Rows of cells as a CSV file (CRLF line ends, as spreadsheets expect). */
export function csvFile(rows: readonly CsvRow[]): string {
  return `${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`
}

/** A list as a spreadsheet: its headings, and the rows of one of its entries. */
export interface CsvSheet<Entry> {
  headings: CsvRow
  rowsOf: (entry: Entry) => readonly CsvRow[]
}

/** The whole sheet as a CSV file. */
export function sheetCsv<Entry>(sheet: CsvSheet<Entry>, entries: readonly Entry[]): string {
  return csvFile([sheet.headings, ...entries.flatMap(sheet.rowsOf)])
}

/** The same file in parts, each written once its entries have been read: for a list of any length. */
export async function* sheetAsRead<Entry>(sheet: CsvSheet<Entry>, read: AsyncIterable<readonly Entry[]>): AsyncGenerator<string> {
  yield csvFile([sheet.headings])
  for await (const entries of read) {
    const rows = entries.flatMap(sheet.rowsOf)
    if (rows.length) yield csvFile(rows)
  }
}

export interface SubscriberRow {
  email: string
  consentAt: Date
  source: string
  unsubscribedAt: Date | null
}

/**
 * The subscribers as a CSV file: email address, the day they signed up (India) and where, and the
 * unsubscribe address the mailing service puts in each email. Those who have left are listed with the
 * day they left.
 */
export function subscribersCsv(rows: readonly (SubscriberRow & { unsubscribeUrl: string })[]): string {
  return csvFile([
    ['Email address', 'Signed up', 'Source', 'Unsubscribed', 'Unsubscribe link'],
    ...rows.map((row) => [row.email, istDateValue(row.consentAt), subscriberSource(row.source), row.unsubscribedAt ? istDateValue(row.unsubscribedAt) : '', row.unsubscribeUrl]),
  ])
}

/** The export's file name: "newsletter-subscribers-2026-11-01.csv". */
export function subscribersFileName(now: Date = new Date()): string {
  return `newsletter-subscribers-${istDateValue(now)}.csv`
}

/** An email address shown in the audit log once its subscriber is removed: "pr•••@example.in", so the log keeps no address the person asked to be forgotten by. */
export function maskedEmail(email: string): string {
  const [name = '', domain = ''] = email.split('@')
  return `${name.slice(0, 2)}•••@${domain}`
}

/** Which subscribers a list shows: those who receive the newsletter (default), those who have left it, or everyone. */
export const SUBSCRIBER_STATES = ['subscribed', 'left', 'all'] as const
export type SubscriberState = (typeof SUBSCRIBER_STATES)[number]
