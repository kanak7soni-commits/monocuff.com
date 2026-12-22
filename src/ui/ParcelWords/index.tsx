import type { ReactNode } from 'react'
import { courierInSentence, type ParcelCourier } from '@/lib/courier'
import type { OrderStatus } from '@/lib/order-status'
import type { DeliveryCodeKind } from '@/lib/site/settings'

/** "Shipped with Blue Dart, AWB 77312045881", with a link to the courier's own tracking page when it has one. */
export function CourierLine({ parcel, status, className }: { parcel: ParcelCourier; status: OrderStatus; className?: string }) {
  if (!parcel.carrier) return null
  const verb = status === 'delivered' ? 'Delivered by' : status === 'out_for_delivery' ? 'Out for delivery with' : 'Shipped with'
  return (
    <p className={className}>
      {verb} {courierInSentence(parcel.carrier)}
      {parcel.awb ? (
        <>
          , AWB <span className="num">{parcel.awb}</span>
        </>
      ) : null}
      {parcel.trackingUrl && status !== 'delivered' ? (
        <>
          . <a href={parcel.trackingUrl}>Track with {parcel.carrier}</a>
        </>
      ) : null}
    </p>
  )
}

/**
 * What a parcel's customer reads of its delivery code (Settings, Delivery): the code once it is
 * known, or who sends it and when; null where none is used. `kind` is the parcel's (parcelCodeKind);
 * `ending` when only the last digits of the mobile number are shown.
 */
export function deliveryCodeWords({ kind, code, mobile, ending }: { kind: DeliveryCodeKind; code: string | null; mobile: string | null; ending?: boolean }): ReactNode {
  const to = mobile ? (
    <>
      {' '}
      to {ending ? 'the mobile number ending ' : ''}
      <span className="num">{mobile}</span>
    </>
  ) : null
  if (code) {
    return (
      <>
        Your delivery code is <strong className="num">{code}</strong>. Please share it with the courier only when your parcel arrives.
        {to ? <> We will also send it{to} on the day of delivery.</> : null}
      </>
    )
  }
  if (kind === 'none') return null
  if (kind === 'courier') return <>The courier may send a delivery code{to}. Please share it only when your parcel arrives.</>
  return <>On the day of delivery, we will send a one-time code{to}. Please share it with the courier to receive your parcel.</>
}
