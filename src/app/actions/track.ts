'use server'

import { revalidateTag } from 'next/cache'
import { cancelTrackedOrder } from '@/server/cancel-online'
import { trackOrder, type TrackResult } from '@/server/track'

export type { TrackedOrder, TrackResult } from '@/server/track'

/** Guest order tracking: the order number and the mobile number given at checkout. */
export async function trackOrderAction(orderNumber: string, mobile: string): Promise<TrackResult> {
  return trackOrder(orderNumber, mobile)
}

/** Cancel the order being tracked, while the shop allows it (Settings, Policies): the order number and mobile number are checked again. */
export async function cancelTrackedOrderAction(orderNumber: string, mobile: string): Promise<TrackResult> {
  const result = await cancelTrackedOrder(orderNumber, mobile)
  if (result.ok) revalidateTag('stock', 'max')
  return result
}
