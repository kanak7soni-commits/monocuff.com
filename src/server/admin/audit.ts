import 'server-only'

import { and, desc, eq, inArray, lt, or, sql } from 'drizzle-orm'
import { db, type Tx } from '../db/client'
import { staff, staffActions, type AuditEntity } from '../db/schema'

export type { AuditEntity }

/** Who did it, for what a customer does to their own order. */
export const THE_CUSTOMER = 'the customer'

/**
 * The audit log (staff_actions). Every change made in the office writes one entry, inside the
 * same transaction as the change, so a change is never kept without its entry or the other way
 * round:
 *
 *   await db.transaction(async (tx) => {
 *     await tx.update(orders).set({ status: 'packed' }).where(eq(orders.id, order.id))
 *     await recordAction(tx, staff, 'order.packed', 'order', order.number)
 *   })
 *
 * Actions are named `entity.past_tense` ("order.shipped", "refund.issued", "stock.adjusted",
 * "staff.role_changed"); `entityId` is what staff recognise: the order or return number, the
 * product slug, the variant id, the staff id. `detail` holds what changed ({ from, to }, the
 * amount, the AWB…), never a password or a full card or bank number.
 */
export async function recordAction(
  tx: Tx | typeof db,
  actor: { id: string } | null,
  action: string,
  entity: AuditEntity,
  entityId: string | number,
  detail: Record<string, unknown> = {},
): Promise<void> {
  await recordActions(tx, actor, action, entity, [{ entityId, detail }])
}

/** The same step taken for many at once, an entry for each: written together, as hundreds one after another take long. */
export async function recordActions(
  tx: Tx | typeof db,
  actor: { id: string } | null,
  action: string,
  entity: AuditEntity,
  entries: readonly { entityId: string | number; detail: Record<string, unknown> }[],
): Promise<void> {
  if (!/^[a-z]+(?:_[a-z]+)*\.[a-z]+(?:_[a-z]+)*$/.test(action)) throw new Error(`Audit action names read entity.past_tense, not "${action}"`)
  for (let at = 0; at < entries.length; at += 1000) {
    await tx.insert(staffActions).values(entries.slice(at, at + 1000).map(({ entityId, detail }) => ({ staffId: actor?.id ?? null, action, entity, entityId: String(entityId), detail })))
  }
}

export interface AuditEntry {
  id: number
  action: string
  /** "Marked as dispatched", "Price changed": the action in words for the audit trail. */
  label: string
  entity: AuditEntity
  entityId: string
  detail: Record<string, unknown>
  createdAt: Date
  /** Who did it; a customer who cancelled their own order online has no id. */
  staff: { id: string | null; name: string }
}

/** What an action is called in the audit trail. Unknown actions are written out from their name. */
const LABELS: Record<string, string> = {
  'order.packed': 'Marked as packed',
  'order.shipped': 'Marked as dispatched',
  'order.tracking_added': 'Tracking update added',
  'order.out_for_delivery': 'Out for delivery',
  'order.delivered': 'Marked as delivered',
  'order.cancelled': 'Cancelled',
  'order.released': 'Items released',
  'order.note_added': 'Note added',
  'order.note_removed': 'Note removed',
  'order.created': 'Order taken',
  'order.replacement_sent': 'Replacement ordered',
  'order.details_changed': 'Details corrected',
  'order.item_cancelled': 'Item cancelled',
  'order.size_changed': 'Size changed',
  'order.held': 'Put on hold',
  'order.hold_released': 'Released from hold',
  'order.paid_another_way': 'Marked as paid',
  'order.unpacked': 'Moved back to To pack',
  'order.parcel_changed': 'Courier or AWB changed',
  'order.tracking_removed': 'Tracking update removed',
  'order.delivery_attempted': 'Delivery attempt failed',
  'order.returned_to_us': 'Returned to us',
  'order.lost': 'Lost by the courier',
  'order.delivery_undone': 'Delivered status withdrawn',
  'order.courier_paid': 'Courier’s payment recorded',
  'order.courier_payment_removed': 'Courier’s payment removed',
  'order.exported': 'Orders downloaded',
  'order.gst_exported': 'GST figures downloaded',
  'order.figures_exported': 'Sales figures downloaded',
  'return.exported': 'Returns downloaded',
  'refund.issued': 'Refund recorded',
  'refund.processed': 'Refund paid',
  'refund.withdrawn': 'Refund withdrawn',
  'refund.also_sent': 'Refund also made by the payment provider',
  'return.booked': 'Return booked for the customer',
  'return.item_changed': 'Item changed',
  'return.pickup_changed': 'Pickup changed',
  'return.sent_by_customer': 'Sent by the customer',
  'return.new_size_sent': 'Exchange dispatched',
  'return.sent_back': 'Items sent back to the customer',
  'return.not_sent_back': 'Items not sent back',
  'return.closed': 'Closed without a refund',
  'return.account_saved': 'Refund account saved',
  'return.courier_paid': 'Courier charge reimbursed',
  'return.note_added': 'Note added',
  'return.picked_up': 'Marked as picked up',
  'return.received': 'Marked as received',
  'return.receipt_undone': 'Received status withdrawn',
  'return.refunded': 'Refunded',
  'return.exchanged': 'Marked as exchanged',
  'return.cancelled': 'Return cancelled',
  'product.created': 'Product added',
  'product.duplicated': 'Product added',
  'product.address_changed': 'Web address changed',
  'product.deleted': 'Product deleted',
  'product.updated': 'Details changed',
  'product.added_to_collection': 'Added to a collection',
  'product.sale_scheduled': 'Sale scheduled',
  'product.sale_ended': 'Sale ended',
  'product.sale_cancelled': 'Scheduled sale cancelled',
  'product.sale_end_removed': 'Sale end date removed',
  'product.price_changed': 'Price changed',
  'product.published': 'Published',
  'product.archived': 'Archived',
  'product.unpublished': 'Moved to draft',
  'product.image_added': 'Photograph added',
  'product.image_removed': 'Photograph removed',
  'product.image_changed': 'Photograph changed',
  'product.image_replaced': 'Photograph replaced',
  'product.images_reordered': 'Photographs reordered',
  'product.colour_added': 'Colour added',
  'product.colour_changed': 'Colour changed',
  'product.colours_reordered': 'Colours reordered',
  'product.sizes_reordered': 'Sizes reordered',
  'product.part_shown': 'Shown in the shop',
  'product.part_hidden': 'Hidden from the shop',
  'product.part_deleted': 'Colour or size deleted',
  'variant.created': 'Size added',
  'variant.updated': 'Size changed',
  'stock.adjusted': 'Stock adjusted',
  'staff.created': 'Staff member added',
  'staff.role_changed': 'Role changed',
  'staff.deactivated': 'Deactivated',
  'staff.reactivated': 'Reactivated',
  'staff.password_reset': 'Password reset',
  'staff.password_changed': 'Password changed',
  'staff.signed_in': 'Signed in',
  'staff.updated': 'Name or email address changed',
  'staff.signed_out': 'Signed out by an owner',
  'staff.codes_created': 'Recovery codes created',
  'staff.recovered': 'Password reset with a recovery code',
  'site.notices_changed': 'Office notices changed',
  'site.opening_confirmed': 'Confirmed',
  'site.opening_reopened': 'Confirmation withdrawn',
  'site.opening_hidden': 'Hidden from Overview',
  'site.opening_shown': 'Shown on Overview',
  'document.saved': 'Saved and published',
  'document.scheduled': 'Scheduled',
  'document.unscheduled': 'Schedule cancelled',
  'document.draft_saved': 'Draft saved',
  'document.published': 'Published',
  'document.draft_discarded': 'Changes discarded',
  'document.restored': 'Earlier version restored',
  'document.links_followed': 'Links updated to a new address',
  'document.links_renamed': 'Links renamed',
  'document.photograph_replaced': 'Photograph replaced',
  'page.created': 'Page added',
  'page.scheduled': 'Scheduled',
  'page.unscheduled': 'Schedule cancelled',
  'page.draft_saved': 'Draft saved',
  'page.published': 'Published',
  'page.unpublished': 'Unpublished',
  'page.draft_discarded': 'Changes discarded',
  'page.restored': 'Earlier version restored',
  'page.removed': 'Page removed',
  'page.brought_back': 'Page restored as a draft',
  'page.address_changed': 'Web address changed',
  'page.links_followed': 'Links updated to a new address',
  'page.links_renamed': 'Links renamed',
  'page.photograph_replaced': 'Photograph replaced',
  'story.created': 'Story added',
  'story.scheduled': 'Scheduled',
  'story.unscheduled': 'Schedule cancelled',
  'story.draft_saved': 'Draft saved',
  'story.published': 'Published',
  'story.unpublished': 'Unpublished',
  'story.draft_discarded': 'Changes discarded',
  'story.restored': 'Earlier version restored',
  'story.removed': 'Story removed',
  'story.brought_back': 'Story restored as a draft',
  'story.address_changed': 'Web address changed',
  'story.links_followed': 'Links updated to a new address',
  'story.links_renamed': 'Links renamed',
  'story.photograph_replaced': 'Photograph replaced',
  'media.uploaded': 'Photograph uploaded',
  'category.created': 'Category added',
  'category.updated': 'Category changed',
  'category.hidden': 'Category hidden',
  'category.shown': 'Category made visible',
  'category.moved': 'Categories reordered',
  'category.address_changed': 'Web address changed',
  'category.removed': 'Category removed',
  'category.added_to_menu': 'Added to the menu',
  'category.added_to_footer': 'Added to the footer',
  'category.products_reordered': 'Products reordered',
  'collection.created': 'Collection added',
  'collection.updated': 'Name changed',
  'collection.address_changed': 'Web address changed',
  'collection.products_changed': 'Products changed',
  'collection.moved': 'Collections reordered',
  'collection.removed': 'Collection removed',
  'collection.hidden': 'Hidden from the shop',
  'collection.shown': 'Shown in the shop',
  'collection.products_reordered': 'Products reordered',
  'collection.order_automatic': 'Automatic order restored',
  'fabric.created': 'Fabric added',
  'fabric.updated': 'Fabric changed',
  'fabric.hidden': 'Fabric hidden',
  'fabric.shown': 'Fabric shown',
  'fabric.moved': 'Fabrics reordered',
  'fabric.address_changed': 'Web address changed',
  'fabric.removed': 'Fabric removed',
  'address.added': 'Old address added',
  'address.removed': 'Old address removed',
  'discount.created': 'Discount added',
  'discount.updated': 'Discount changed',
  'discount.paused': 'Paused',
  'discount.resumed': 'Resumed',
  'discount.removed': 'Discount removed',
  'message.sent_again': 'Sending requested',
  'message.test_sent': 'Test email requested',
  'message.waiting_sent': 'Waiting messages sent',
  'review.published': 'Published',
  'review.rejected': 'Not published',
  'subscriber.added': 'Subscriber added',
  'subscriber.left': 'Marked as unsubscribed',
  'subscriber.removed': 'Subscriber removed',
  'subscriber.exported': 'Subscriber list downloaded',
  'customer.updated': 'Customer details changed',
  'customer.cod_stopped': 'Cash on delivery stopped',
  'customer.cod_allowed': 'Cash on delivery offered again',
  'customer.consent_withdrawn': 'Messages stopped at the customer’s request',
  'customer.note_added': 'Note added',
  'customer.order_added': 'Order added to the account',
  'customer.written_to': 'Email written to the customer',
  'customer.downloaded': 'Personal data downloaded',
  'customer.erased': 'Personal data erased',
  'customer.exported': 'Customer list downloaded',
  'customer.samples_cleared': 'Sample orders and customers cleared',
  'order.written_to': 'Email written to the customer',
  'return.written_to': 'Email written to the customer',
  'complaint.written_to': 'Email written to the customer',
  'complaint.recorded': 'Complaint recorded',
  'complaint.updated': 'Complaint details updated',
  'complaint.acknowledged': 'Complaint acknowledged',
  'complaint.acknowledged_again': 'Acknowledged again, with the corrected details',
  'complaint.answered': 'Complaint answered',
  'complaint.note_added': 'Note added',
  'history.exported': 'History downloaded',
  'media.changed': 'Photograph details changed',
  'media.replaced': 'Photograph replaced everywhere',
  'media.removed': 'Photograph removed from the library',
  'invoice.number_changed': 'Next invoice number changed',
  'sides.turned_off': 'Shop section hidden',
  'sides.turned_on': 'Shop section made visible',
}

/**
 * Signing in, and data taken out of the office: entries of who had access, where nothing was changed. They
 * are kept for as long as the privacy policy says (src/server/old-data.ts), and every other entry stays.
 */
export const ACCESS_ACTIONS = [
  'staff.signed_in',
  'staff.signed_out',
  'order.exported',
  'order.gst_exported',
  'order.figures_exported',
  'return.exported',
  'customer.exported',
  'customer.downloaded',
  'subscriber.exported',
  'history.exported',
] as const

export function auditLabel(action: string): string {
  const known = LABELS[action]
  if (known) return known
  const words = (action.split('.')[1] ?? action).replace(/_/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** What the entries of one thing are found by: the id they are kept under, or several for one whose address changed. */
export interface EntriesOf {
  entity: AuditEntity
  entityId: string | number | readonly string[]
  /** The number of one kept under its address, which its entries hold too (`detail.id`): the address may have been another's before, or be another's now. Those without a number are from before they held it. */
  number?: number | null
}

export function entriesOf({ entity, entityId, number }: EntriesOf) {
  const under = inArray(staffActions.entityId, typeof entityId === 'object' ? [...entityId] : [String(entityId)])
  const kept = sql`${staffActions.detail}->>'id'`
  return and(eq(staffActions.entity, entity), number ? or(sql`${kept} = ${String(number)}`, and(under, sql`${kept} is null`)) : under)
}

/**
 * The audit trail of one thing (an order's, by its number; a staff member's, by id), newest
 * first, with who did it. `before` pages back from an entry's id.
 */
export async function listActions(
  filter: EntriesOf | { staffId: string },
  options: { limit?: number; before?: number } = {},
): Promise<AuditEntry[]> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200)
  const where = 'staffId' in filter ? eq(staffActions.staffId, filter.staffId) : entriesOf(filter)
  const rows = await db
    .select({
      id: staffActions.id,
      action: staffActions.action,
      entity: staffActions.entity,
      entityId: staffActions.entityId,
      detail: staffActions.detail,
      createdAt: staffActions.createdAt,
      staffId: staff.id,
      staffName: staff.name,
    })
    .from(staffActions)
    .leftJoin(staff, eq(staff.id, staffActions.staffId))
    .where(and(where, options.before ? lt(staffActions.id, options.before) : undefined))
    .orderBy(desc(staffActions.createdAt), desc(staffActions.id))
    .limit(limit)
  return rows.map((r) => ({
    id: r.id,
    action: r.action,
    label: auditLabel(r.action),
    entity: r.entity,
    entityId: r.entityId,
    detail: r.detail,
    createdAt: r.createdAt,
    staff: { id: r.staffId, name: r.staffName ?? THE_CUSTOMER },
  }))
}
