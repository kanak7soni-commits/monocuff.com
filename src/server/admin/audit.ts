import 'server-only'

import { and, desc, eq, lt } from 'drizzle-orm'
import { db, type Tx } from '../db/client'
import { staff, staffActions, type AuditEntity } from '../db/schema'

export type { AuditEntity }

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
  actor: { id: string },
  action: string,
  entity: AuditEntity,
  entityId: string | number,
  detail: Record<string, unknown> = {},
): Promise<void> {
  if (!/^[a-z]+(?:_[a-z]+)*\.[a-z]+(?:_[a-z]+)*$/.test(action)) throw new Error(`Audit action names read entity.past_tense, not "${action}"`)
  await tx.insert(staffActions).values({ staffId: actor.id, action, entity, entityId: String(entityId), detail })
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
  staff: { id: string; name: string }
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
  'refund.issued': 'Refund recorded',
  'refund.processed': 'Refund paid',
  'return.picked_up': 'Marked as picked up',
  'return.received': 'Marked as received',
  'return.refunded': 'Refunded',
  'return.exchanged': 'Marked as exchanged',
  'return.cancelled': 'Return cancelled',
  'product.created': 'Product added',
  'product.duplicated': 'Product added',
  'product.deleted': 'Product deleted',
  'product.updated': 'Details changed',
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
  'document.saved': 'Saved and published',
  'document.draft_saved': 'Draft saved',
  'document.published': 'Published',
  'document.draft_discarded': 'Changes discarded',
  'document.restored': 'Earlier version restored',
  'page.created': 'Page added',
  'page.draft_saved': 'Draft saved',
  'page.published': 'Published',
  'page.unpublished': 'Unpublished',
  'page.draft_discarded': 'Changes discarded',
  'page.restored': 'Earlier version restored',
  'page.removed': 'Page removed',
  'page.moved': 'Pages reordered',
  'story.created': 'Story added',
  'story.draft_saved': 'Draft saved',
  'story.published': 'Published',
  'story.unpublished': 'Unpublished',
  'story.draft_discarded': 'Changes discarded',
  'story.restored': 'Earlier version restored',
  'story.removed': 'Story removed',
  'media.uploaded': 'Photograph uploaded',
  'category.created': 'Category added',
  'category.updated': 'Category changed',
  'category.hidden': 'Category hidden',
  'category.shown': 'Category made visible',
  'category.moved': 'Categories reordered',
  'category.removed': 'Category removed',
  'fabric.created': 'Fabric added',
  'fabric.updated': 'Fabric changed',
  'fabric.moved': 'Fabrics reordered',
  'fabric.removed': 'Fabric removed',
  'discount.created': 'Discount added',
  'discount.updated': 'Discount changed',
  'discount.paused': 'Paused',
  'discount.resumed': 'Resumed',
  'discount.removed': 'Discount removed',
  'message.sent_again': 'Message sent',
  'message.test_sent': 'Test email sent',
  'message.waiting_sent': 'Waiting messages sent',
  'review.published': 'Published',
  'review.rejected': 'Not published',
  'subscriber.removed': 'Subscriber removed',
  'subscriber.exported': 'Subscriber list downloaded',
  'media.changed': 'Photograph details changed',
  'media.removed': 'Photograph removed from the library',
  'sides.turned_off': 'Shop section hidden',
  'sides.turned_on': 'Shop section made visible',
}

export function auditLabel(action: string): string {
  const known = LABELS[action]
  if (known) return known
  const words = (action.split('.')[1] ?? action).replace(/_/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * The audit trail of one thing (an order's, by its number; a staff member's, by id), newest
 * first, with who did it. `before` pages back from an entry's id.
 */
export async function listActions(
  filter: { entity: AuditEntity; entityId: string | number } | { staffId: string },
  options: { limit?: number; before?: number } = {},
): Promise<AuditEntry[]> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200)
  const where =
    'staffId' in filter
      ? eq(staffActions.staffId, filter.staffId)
      : and(eq(staffActions.entity, filter.entity), eq(staffActions.entityId, String(filter.entityId)))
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
    .innerJoin(staff, eq(staff.id, staffActions.staffId))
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
    staff: { id: r.staffId, name: r.staffName },
  }))
}
