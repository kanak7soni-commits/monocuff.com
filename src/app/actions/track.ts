'use server'

import { trackOrder, type TrackResult } from '@/server/track'

export type { TrackedOrder, TrackResult } from '@/server/track'

/** Guest order tracking: the order number and the mobile number given at checkout. */
export async function trackOrderAction(orderNumber: string, mobile: string): Promise<TrackResult> {
  return trackOrder(orderNumber, mobile)
}
