/**
 * The couriers (Settings, Delivery): which one an order goes with, and what customers read of it.
 * Pure and without the settings' schema, so client components can use it.
 */

import { isCurrentParcel, type ParcelState } from './parcels'
import type { DeliveryCodeKind } from './site/settings'

/** An order the shop delivers itself, chosen in place of a courier when it is dispatched: it needs no tracking number. */
export const OWN_DELIVERY = 'Own delivery'

/** Where the tracking number goes in a courier's tracking address. */
export const TRACKING_PLACE = '{number}'

export interface Courier {
  name: string
  /** "https://example.in/track/{number}", or empty when the courier has no tracking page. */
  trackingUrl: string
  on: boolean
}

/** The usual courier's name, for sentences before an order is dispatched: the first in the list that is on. */
export function usualCourier(delivery: { couriers: readonly Courier[] }): string {
  return (delivery.couriers.find((c) => c.on) ?? delivery.couriers[0])?.name ?? 'the courier'
}

/** The names of the couriers that are on, in their order: whom orders may be sent with (the {{couriers}} detail of the pages). */
export function couriersOn(delivery: { couriers: readonly Courier[] }): string[] {
  const on = delivery.couriers.filter((c) => c.on).map((c) => c.name)
  return on.length ? on : [usualCourier(delivery)]
}

/**
 * The tracking address of a courier, kept with a parcel given to it, so that the parcel's links go on
 * working once the courier has been renamed or removed. One already so keeps what the parcel had.
 */
export function trackingAddressOf(couriers: readonly Courier[], carrier: string | null, before?: { carrier: string | null; trackingAddress: string | null }): string | null {
  const listed = couriers.find((c) => c.name === carrier)
  if (listed) return listed.trackingUrl || null
  return carrier && before?.carrier === carrier ? before.trackingAddress : null
}

/**
 * The courier's own tracking page for a parcel, when there is an address for it: the list's, by the
 * courier's name (one turned off keeps its links, and one corrected corrects them); for a courier
 * renamed or removed since, `dispatched`, the address the parcel was sent with.
 */
export function courierTrackingUrl(couriers: readonly Courier[], carrier: string | null, number: string | null, dispatched: string | null = null): string | null {
  const listed = couriers.find((c) => c.name === carrier)
  const address = listed ? listed.trackingUrl : dispatched
  return address && number ? withTrackingNumber(address, number) : null
}

const withTrackingNumber = (address: string, number: string) => address.replaceAll(TRACKING_PLACE, encodeURIComponent(number))

/** The page a tracking address being typed opens for a parcel ("Test address", Settings, Delivery), or null while the address or the number is not one to open. */
export function triedTrackingUrl(address: string, number: string): string | null {
  const [url, parcel] = [address.trim(), number.trim()]
  return parcel && url.includes(TRACKING_PLACE) && /^https:\/\/[^\s/]+\.\S+$/i.test(url) ? withTrackingNumber(url, parcel) : null
}

/**
 * What applies to one parcel, whatever Settings, Delivery says since: an order already dispatched keeps
 * its own delivery code, which the shop has sent (its own, or the courier's as typed at dispatch), and
 * one dispatched without a code will not be sent one by the shop.
 */
export function parcelCodeKind(shipment: { deliveryCode: string | null; state?: ParcelState } | null | undefined, kind: DeliveryCodeKind): DeliveryCodeKind {
  if (!shipment || !isCurrentParcel(shipment)) return kind
  if (shipment.deliveryCode) return 'shop'
  return kind === 'courier' ? 'courier' : 'none'
}

/** What a customer reads of a parcel's courier, wherever the parcel is shown (src/ui/ParcelWords). */
export interface ParcelCourier {
  /** Null until the order is dispatched. */
  carrier: string | null
  /** Null until then, and always for the shop's own delivery. */
  awb: string | null
  /** The courier's own tracking page for this parcel, when Settings, Delivery has its address. */
  trackingUrl: string | null
}

export function parcelCourier(
  shipment: { carrier: string; awb: string | null; trackingAddress?: string | null; state?: ParcelState } | null | undefined,
  delivery: { couriers: readonly Courier[] },
): ParcelCourier {
  // A parcel that came back or was lost is no longer the order's: the next one has its own courier and number.
  if (!shipment || !isCurrentParcel(shipment)) return { carrier: null, awb: null, trackingUrl: null }
  return { carrier: shipment.carrier, awb: shipment.awb, trackingUrl: courierTrackingUrl(delivery.couriers, shipment.carrier, shipment.awb, shipment.trackingAddress) }
}

/** The courier inside a sentence, after "with" or "by": "Blue Dart", or "our own delivery team". */
export function courierInSentence(carrier: string): string {
  return carrier === OWN_DELIVERY ? 'our own delivery team' : carrier
}

/** "with Blue Dart (AWB 77312045881)", "with our own delivery team": how messages name the courier. */
export function withCourier(carrier: string, awb: string | null): string {
  return `with ${courierInSentence(carrier)}${awb ? ` (AWB ${awb})` : ''}`
}
