/**
 * Settings, History: the sections its entries belong to, how an entry reads, and the download. Pure:
 * the page, the download route and the tests share it.
 */

import type { AuditEntity } from '@/server/db/schema'
import { countLabel } from './admin-format'
import { csvFile } from './admin-newsletter'
import { auditDetail, istDateValue } from './admin-orders'
import { STOCK_REASON_LABELS } from './admin-products'
import { staffAuditDetail } from './admin-staff'
import { isOpeningKey, openingItem } from './before-opening'
import { formatTime } from './dates'
import { monthLabel } from './office-downloads'
import { productHistoryDetail } from './product-history'
import { periodLabel } from './sales-figures'
import { wordChanges } from './site/word-history'

/** What each section of the office is recorded as (staff_actions.entity). Document keys go with the site or the settings. */
export const HISTORY_SECTIONS = [
  { value: 'orders', label: 'Orders', entities: ['order', 'refund'] },
  { value: 'returns', label: 'Returns', entities: ['return'] },
  { value: 'customers', label: 'Customers', entities: ['customer'] },
  { value: 'complaints', label: 'Complaints', entities: ['complaint'] },
  { value: 'messages', label: 'Messages', entities: ['message'] },
  { value: 'discounts', label: 'Discounts', entities: ['discount'] },
  { value: 'newsletter', label: 'Newsletter', entities: ['subscriber'] },
  { value: 'products', label: 'Products and stock', entities: ['product', 'variant'] },
  { value: 'reviews', label: 'Reviews', entities: ['review'] },
  { value: 'catalogue', label: 'Categories, collections and fabrics', entities: ['category', 'collection', 'fabric'] },
  { value: 'site', label: 'Site', entities: ['page', 'story', 'media', 'address'], documents: 'site' },
  { value: 'settings', label: 'Settings', entities: ['site'], documents: 'settings' },
  { value: 'staff', label: 'Staff and signing in', entities: ['staff', 'history'] },
] as const satisfies readonly { value: string; label: string; entities: readonly AuditEntity[]; documents?: 'site' | 'settings' }[]
export type HistorySection = (typeof HISTORY_SECTIONS)[number]['value']

/** What no section takes yet: the type check fails when a new kind of entry is filed nowhere. */
type Unfiled = Exclude<AuditEntity, (typeof HISTORY_SECTIONS)[number]['entities'][number] | 'document'>
export const EVERY_ENTRY_IS_FILED: [Unfiled] extends [never] ? true : Unfiled = true

const text = (value: unknown) => (typeof value === 'string' && value ? value : null)
const ended = (line: string | null | undefined) => (line ? (/[.?]$/.test(line) ? line : `${line}.`) : null)

/** A line of detail for an entry, or null when its label says it all. */
export function historyDetail(entity: string, action: string, detail: Record<string, unknown>, at?: Date): string | null {
  if (entity === 'staff') return staffAuditDetail(action, detail)
  if (entity === 'product' || (entity === 'variant' && action !== 'stock.adjusted')) return ended(productHistoryDetail({ action, detail, createdAt: at }))
  if (entity === 'category' || entity === 'collection' || entity === 'fabric') {
    const { words, others } = wordChanges(detail)
    const changed = [...words.map((word) => word.label), ...others]
    return changed.length ? `Changed: ${changed.map((label) => label.toLowerCase()).join(', ')}.` : null
  }
  const count = typeof detail.count === 'number' ? detail.count : null
  switch (action) {
    case 'stock.adjusted':
      return [`${STOCK_REASON_LABELS[String(detail.reason)] ?? 'Adjusted'}: ${detail.from} to ${detail.to}.`, ended(text(detail.note))].filter(Boolean).join(' ')
    case 'message.sent_again':
    case 'message.test_sent':
      return detail.sent === false ? 'It could not be sent.' : null
    case 'message.waiting_sent':
      return `${countLabel(Number(detail.sent), 'message')} sent, ${Number(detail.waiting)} still waiting.`
    case 'address.added':
      return text(detail.to) && `Opens ${detail.to}.`
    case 'customer.updated': {
      const words: Record<string, string> = { name: 'name', mobile: 'mobile number', email: 'email address' }
      const changed = Array.isArray(detail.changed) ? (detail.changed as string[]).map((field) => words[field] ?? field).join(', ') : ''
      return [changed && `Changed: ${changed}.`, text(detail.reason) && `Reason: ${detail.reason}`].filter(Boolean).join(' ') || null
    }
    case 'customer.consent_withdrawn':
      return detail.which === 'whatsapp' ? 'Order updates on WhatsApp.' : 'Newsletter.'
    case 'customer.order_added':
      return `Order ${detail.number}.`
    case 'order.exported':
      return count === null ? null : `${countLabel(count, 'order')}.`
    case 'return.exported':
      return count === null ? null : `${countLabel(count, 'return')}.`
    case 'order.gst_exported':
      return `${detail.part === 'credit-notes' ? 'Credit notes' : 'Invoices'} for ${monthLabel(String(detail.month))}.`
    case 'order.figures_exported':
      return `By ${detail.part}, ${periodLabel({ from: String(detail.from), to: String(detail.to) })}.`
    case 'customer.exported':
      return count === null ? null : `${countLabel(count, 'customer')}.`
    case 'customer.samples_cleared':
      return `${countLabel(Number(detail.orders), 'order')} and ${countLabel(Number(detail.customers), 'customer')}.`
    case 'subscriber.exported':
    case 'subscriber.left':
      return count === null ? null : `${countLabel(count, 'address', 'addresses')}.`
    case 'history.exported':
      return count === null ? null : `${countLabel(count, 'entry', 'entries')}.`
    case 'site.notices_changed':
      return [text(detail.email), text(detail.change)].filter(Boolean).join(' ') || null
    case 'site.opening_confirmed':
    case 'site.opening_reopened':
      return isOpeningKey(detail.line) ? `${openingItem(detail.line).title}.` : null
    case 'invoice.number_changed':
      return `From ${detail.from} to ${detail.to}.`
    case 'review.rejected':
      return text(detail.reason) && `${detail.reason}.`
    default:
      return auditDetail(action, detail)
  }
}

export interface HistoryExportRow {
  at: Date
  person: string
  what: string
  subject: string | null
  detail: string | null
}

export function historyCsv(rows: readonly HistoryExportRow[]): string {
  return csvFile([['Date', 'Time', 'Staff member', 'Change', 'Made to', 'Details'], ...rows.map((r) => [istDateValue(r.at), formatTime(r.at), r.person, r.what, r.subject, r.detail])])
}

export const historyFileName = (now: Date = new Date()) => `history-${istDateValue(now)}.csv`
