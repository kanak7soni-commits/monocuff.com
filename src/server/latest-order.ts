import 'server-only'

import { latestOrderNote, pickLatestOrder, type LatestOrderNote } from '@/lib/latest-order'
import { outForDeliveryOn } from '@/lib/parcels'
import { listOrdersForUser } from './orders'
import { deliveredOn } from './returns'
import { getSignedInUser } from './session'

/** The signed-in customer's newest order (not cancelled), as "Your latest order" shows it; null without one. Request-time. */
export async function getLatestOrderNote(now = new Date()): Promise<LatestOrderNote | null> {
  const user = await getSignedInUser()
  if (!user) return null
  const order = pickLatestOrder(await listOrdersForUser(user.id))
  if (!order) return null
  return latestOrderNote(
    {
      number: order.number,
      status: order.status,
      placedAt: order.placedAt,
      createdAt: order.createdAt,
      estimatedDelivery: order.estimatedDelivery,
      deliveredAt: deliveredOn(order),
      outOn: outForDeliveryOn(order.shipment?.events),
      parcel: order.shipment?.state,
      lines: order.lines,
    },
    now,
  )
}
