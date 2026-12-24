import type { ReactNode } from 'react'
import { courierInSentence, type ParcelCourier } from '@/lib/courier'
import type { OrderStatus } from '@/lib/order-status'
import type { DeliveryCodeKind } from '@/lib/site/settings'
import { isReached, type Reach } from '@/lib/updates'

/** "Dispatched with Blue Dart, AWB 77312045881", with a link to the courier's own tracking page when it has one. */
export function CourierLine({ parcel, status, className }: { parcel: ParcelCourier; status: OrderStatus; className?: string }) {
  if (!parcel.carrier) return null
  const verb = status === 'delivered' ? 'Delivered by' : status === 'out_for_delivery' ? 'Out for delivery with' : 'Dispatched with'
  return (
    <p className={className}>
      {verb} {courierInSentence(parcel.carrier)}
      {parcel.awb ? (
        <>
          , AWB{' '}
          <span className="num" translate="no">
            {parcel.awb}
          </span>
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
 * known, or that it has been sent (the shop's goes out as the parcel is dispatched); null where none
 * is used. `kind` is the parcel's (parcelCodeKind); `ending` when only the last digits of the mobile
 * number are shown. The shop's code goes to the mobile number, to the order's email address while no
 * message reaches that, and is given by phone when none reaches the customer at all (`reach`); `again`
 * while it is sent a second time, with the message Out for delivery. A courier sends its own to the
 * mobile number, whatever the shop sends.
 */
export function deliveryCodeWords({ kind, code, reach, mobile, ending, again }: { kind: DeliveryCodeKind; code: string | null; reach: Reach; mobile: string | null; ending?: boolean; again: boolean }): ReactNode {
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
        Your delivery code is <strong className="num" translate="no">{code}</strong>. Please share it with the courier only when your parcel arrives.
        {again && isReached(reach) ? <> We will also send it{reach.mobile ? to : ' by email'} on the day of delivery.</> : null}
      </>
    )
  }
  if (kind === 'none') return null
  if (kind === 'courier') return <>The courier may send a delivery code{to}. Please share it only when your parcel arrives.</>
  if (!isReached(reach)) return <>Customer care will give you a delivery code by phone. Please share it with the courier only when your parcel arrives.</>
  return <>We have sent a delivery code{reach.mobile ? to : ' by email'}. Please share it with the courier only when your parcel arrives.</>
}
