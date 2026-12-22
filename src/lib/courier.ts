/**
 * The couriers (Settings, Delivery): which one an order goes with, and what customers read of it.
 * Pure and without the settings' schema, so client components can use it.
 */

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

/** The courier's own tracking page for a parcel, when the list gives it an address (one turned off keeps its links). */
export function courierTrackingUrl(couriers: readonly Courier[], carrier: string | null, number: string | null): string | null {
  const address = couriers.find((c) => c.name === carrier)?.trackingUrl
  return address && number ? address.replaceAll(TRACKING_PLACE, encodeURIComponent(number)) : null
}

/** The hint of a delivery address's mobile number: the shop's delivery code comes to it, where it makes one. */
export function deliveryMobileHint(codeUsed: boolean): string {
  return codeUsed ? 'For delivery updates and your one-time delivery code' : 'For delivery updates'
}

/**
 * What applies to one parcel, whatever Settings, Delivery says since: an order already dispatched keeps
 * its own delivery code, and one dispatched without the shop's code will not be sent one.
 */
export function parcelCodeKind(shipment: { deliveryCode: string | null } | null | undefined, kind: DeliveryCodeKind): DeliveryCodeKind {
  if (!shipment) return kind
  if (shipment.deliveryCode) return kind === 'courier' ? 'courier' : 'shop'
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

export function parcelCourier(shipment: { carrier: string; awb: string | null } | null | undefined, delivery: { couriers: readonly Courier[] }): ParcelCourier {
  if (!shipment) return { carrier: null, awb: null, trackingUrl: null }
  return { carrier: shipment.carrier, awb: shipment.awb, trackingUrl: courierTrackingUrl(delivery.couriers, shipment.carrier, shipment.awb) }
}

/** The courier inside a sentence, after "with" or "by": "Blue Dart", or "our own delivery team". */
export function courierInSentence(carrier: string): string {
  return carrier === OWN_DELIVERY ? 'our own delivery team' : carrier
}

/** "with Blue Dart (AWB 77312045881)", "with our own delivery team": how messages name the courier. */
export function withCourier(carrier: string, awb: string | null): string {
  return `with ${courierInSentence(carrier)}${awb ? ` (AWB ${awb})` : ''}`
}
