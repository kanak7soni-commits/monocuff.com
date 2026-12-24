import { describe, expect, it } from 'vitest'
import {
  deliveryHeadline,
  deliveryRow,
  isDispatched,
  isInProgress,
  isInTransit,
  mobileEnding,
  statusName,
  statusSentence,
  timelineFor,
} from '@/lib/order-status'
import { outForDeliveryOn } from '@/lib/parcels'

const ist = (local: string) => new Date(`${local}+05:30`)
const monday = ist('2026-10-26T10:00:00')

describe('order status wording', () => {
  it('names each status in plain words', () => {
    expect(statusName('confirmed')).toBe('Confirmed')
    expect(statusName('shipped')).toBe('On its way')
    expect(statusName('out_for_delivery')).toBe('Out for delivery')
    expect(statusName('delivered')).toBe('Delivered')
    expect(statusName('cancelled')).toBe('Cancelled')
  })

  it('groups statuses for the account', () => {
    expect(isDispatched('packed')).toBe(false)
    expect(isDispatched('shipped')).toBe(true)
    expect(isDispatched('delivered')).toBe(true)
    expect(isInProgress('confirmed')).toBe(true)
    expect(isInProgress('delivered')).toBe(false)
    expect(isInTransit('out_for_delivery')).toBe(true)
    expect(isInTransit('packed')).toBe(false)
  })

  it('dates the delivery, says today when it is today, and says so when it is delayed', () => {
    const shipped = { status: 'shipped' as const, estimatedDelivery: '2026-10-27' }
    expect(deliveryHeadline(shipped, monday)).toBe('Arrives Tuesday 27 October')
    expect(deliveryHeadline(shipped, ist('2026-10-27T21:00:00'))).toBe('Arrives today')
    expect(deliveryHeadline(shipped, ist('2026-10-28T09:00:00'))).toBe('Delivery delayed')
    // Out for delivery, it arrives today on the day it went out, early or late; without another update it reads as before on the next.
    const out = (estimatedDelivery: string, outOn: string) => ({ status: 'out_for_delivery' as const, estimatedDelivery, outOn: ist(outOn) })
    expect(deliveryHeadline(out('2026-10-29', '2026-10-26T08:10:00'), monday)).toBe('Arrives today')
    expect(deliveryHeadline(out('2026-10-23', '2026-10-26T08:10:00'), monday)).toBe('Arrives today')
    expect(deliveryHeadline(out('2026-10-29', '2026-10-25T22:00:00'), monday)).toBe('Arrives Thursday 29 October')
    expect(deliveryHeadline(out('2026-10-24', '2026-10-24T08:10:00'), monday)).toBe('Delivery delayed')
    expect(statusSentence(out('2026-10-24', '2026-10-24T08:10:00'), monday)).toBe('Out for delivery. Delivery was expected on Saturday 24 October and has been delayed.')
    // The day it went out is the last of the parcel's now on its way.
    const at = (day: number, label: string) => ({ at: ist(`2026-10-${day}T09:00:00`).toISOString(), label })
    expect(outForDeliveryOn([at(20, 'Dispatched'), at(22, 'Out for delivery'), at(22, 'Delivery attempted'), at(23, 'Out for delivery')])).toEqual(ist('2026-10-23T09:00:00'))
    expect(outForDeliveryOn([at(20, 'Dispatched'), at(23, 'Out for delivery'), at(22, 'Out for delivery')])).toEqual(ist('2026-10-23T09:00:00'))
    expect(outForDeliveryOn([at(20, 'Dispatched'), at(22, 'Out for delivery'), at(24, 'Returned to us'), at(26, 'Dispatched')])).toBeNull()
    expect(outForDeliveryOn(null)).toBeNull()
    const delivered = { status: 'delivered' as const, estimatedDelivery: '2026-10-06', deliveredAt: ist('2026-10-06T13:22:00') }
    expect(deliveryHeadline(delivered, monday)).toBe('Delivered on Tuesday 6 October')
    expect(deliveryHeadline(delivered, ist('2027-01-02T09:00:00'))).toBe('Delivered on Tuesday 6 October 2026')
    expect(deliveryHeadline({ status: 'cancelled', estimatedDelivery: '2026-10-06' })).toBe('Cancelled')
  })

  it('names the same day in the summary’s row as in the headline', () => {
    const row = (state: Partial<Parameters<typeof deliveryRow>[0]>, now = monday) => deliveryRow({ status: 'confirmed', estimatedDelivery: '2026-10-29', deliveryMethod: 'standard', ...state }, now)
    expect(row({})).toBe('Delivery, arrives Thursday 29 October')
    expect(row({ deliveryMethod: 'express' })).toBe('Express delivery, arrives Thursday 29 October')
    expect(row({ status: 'shipped' }, ist('2026-10-29T08:00:00'))).toBe('Delivery, arrives today')
    // Out for delivery before its date, or after it.
    expect(row({ status: 'out_for_delivery', outOn: ist('2026-10-26T08:10:00') })).toBe('Delivery, arrives today')
    expect(row({ status: 'out_for_delivery', estimatedDelivery: '2026-10-23', outOn: ist('2026-10-26T08:10:00') })).toBe('Delivery, arrives today')
    expect(row({ status: 'out_for_delivery', outOn: ist('2026-10-25T08:10:00') })).toBe('Delivery, arrives Thursday 29 October')
    // With no day to name: late, on its way back, delivered or cancelled.
    expect(row({ status: 'shipped', estimatedDelivery: '2026-10-23' })).toBe('Delivery')
    expect(row({ status: 'shipped', parcel: 'coming_back' })).toBe('Delivery')
    expect(row({ status: 'delivered', deliveryMethod: 'express' })).toBe('Express delivery')
    expect(row({ status: 'cancelled' })).toBe('Delivery')
  })

  it('writes one sentence for an order row', () => {
    expect(statusSentence({ status: 'confirmed', estimatedDelivery: '2026-10-29' }, monday)).toBe('Confirmed. Arrives Thursday 29 October.')
    expect(statusSentence({ status: 'shipped', estimatedDelivery: '2026-10-26' }, monday)).toBe('On its way. Arrives today.')
    expect(statusSentence({ status: 'shipped', estimatedDelivery: '2026-10-23' }, monday)).toBe(
      'On its way. Delivery was expected on Friday 23 October and has been delayed.',
    )
    expect(statusSentence({ status: 'delivered', estimatedDelivery: '2026-10-06', deliveredAt: ist('2026-10-06T13:00:00') }, monday)).toBe('Delivered on Tuesday 6 October.')
  })

  it('gives the last three digits of a mobile number', () => {
    expect(mobileEnding('+919820041873')).toBe('873')
  })
})

describe('the tracking timeline for an order', () => {
  const placed = ist('2026-10-25T11:00:00')
  const base = { placedAt: placed, createdAt: placed, estimatedDelivery: '2026-10-29' }

  it('leads with the order being placed and shows packing and shipping ahead before dispatch', () => {
    const t = timelineFor({ ...base, status: 'confirmed', shipmentEvents: null })!
    expect(t.events).toEqual([{ at: placed.toISOString(), label: 'Order placed' }])
    expect(t.upcoming).toEqual(['Packed', 'Dispatched', 'Out for delivery', 'Delivered'])
    expect(timelineFor({ ...base, status: 'packed', shipmentEvents: [] })!.upcoming).toEqual(['Dispatched', 'Out for delivery', 'Delivered'])
  })

  it('shows a packed order as packed, done, when it knows when it was packed', () => {
    const packedAt = ist('2026-10-26T15:30:00')
    const t = timelineFor({ ...base, status: 'packed', shipmentEvents: null, packedAt })!
    // Packed, with no place: Stitchford has no atelier to name (STITCHFORD.md §8).
    expect(t.events).toEqual([
      { at: placed.toISOString(), label: 'Order placed' },
      { at: packedAt.toISOString(), label: 'Packed' },
    ])
    expect(t.upcoming).toEqual(['Dispatched', 'Out for delivery', 'Delivered'])
    // Only while it is packed: a confirmed order is not packed yet.
    expect(timelineFor({ ...base, status: 'confirmed', shipmentEvents: null, packedAt })!.events).toHaveLength(1)
  })

  it('uses the carrier’s scans once shipped, without repeating the order being placed', () => {
    const scans = [
      { at: placed.toISOString(), label: 'Order placed' },
      { at: ist('2026-10-26T17:00:00').toISOString(), label: 'Dispatched with Delhivery' },
    ]
    const t = timelineFor({ ...base, status: 'shipped', shipmentEvents: scans })!
    expect(t.events).toEqual(scans)
    expect(t.upcoming).toBeUndefined()
  })

  it('leaves the delivery date an update replaced to the office', () => {
    const attempted = { at: ist('2026-10-28T17:00:00').toISOString(), label: 'Delivery attempted', location: 'Bengaluru' }
    const t = timelineFor({ ...base, status: 'shipped', shipmentEvents: [{ ...attempted, moved: { from: '2026-10-28', to: '2026-10-29' } }] })!
    expect(t.events.at(-1)).toEqual(attempted)
  })

  it('ends a delivered order on its delivery day when no delivery scan is on record', () => {
    const t = timelineFor({ ...base, status: 'delivered', estimatedDelivery: '2026-08-18', shipmentEvents: null })!
    expect(t.events.map((e) => e.label)).toEqual(['Order placed', 'Delivered'])
    expect(t.events[1]!.at).toBe(ist('2026-08-18T12:00:00').toISOString())
  })

  it('has no timeline for cancelled or unpaid orders', () => {
    expect(timelineFor({ ...base, status: 'cancelled', shipmentEvents: null })).toBeNull()
    expect(timelineFor({ ...base, status: 'pending_payment', shipmentEvents: null })).toBeNull()
  })
})
