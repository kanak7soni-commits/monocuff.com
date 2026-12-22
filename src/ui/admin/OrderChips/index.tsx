import { orderSourceLabel, type OrderSource } from '@/lib/office-orders'
import type { OrderStatus } from '@/lib/order-status'
import type { ParcelState } from '@/lib/parcels'
import { Chip, StatusChip } from '@/ui/admin/StatusChip'

export interface OrderChipsProps {
  order: { status: OrderStatus; held: boolean; parcel: ParcelState | null; source: OrderSource; deliveryMethod: 'standard' | 'express' }
}

/** What sets an order apart, beside its status: on hold, its parcel coming back or back with us, express, and how it came when that was not through the shop. */
export function OrderChips({ order }: OrderChipsProps) {
  const comingBack = order.parcel === 'coming_back' && (order.status === 'shipped' || order.status === 'out_for_delivery')
  const back = order.parcel === 'back' && order.status === 'packed'
  return (
    <>
      {order.held ? <Chip tone="attention">On hold</Chip> : null}
      {comingBack ? <Chip tone="attention">Returning to us</Chip> : null}
      {back ? <Chip tone="attention">Returned to us</Chip> : null}
      {order.deliveryMethod === 'express' ? <Chip tone="attention">Express</Chip> : null}
      {order.source !== 'shop' ? <Chip>{orderSourceLabel(order.source)}</Chip> : null}
    </>
  )
}

/** The payment's status; a replacement is sent free of charge, so it has none. */
export function OrderPaymentChip({ source, status }: { source: OrderSource; status: string }) {
  return source === 'replacement' ? <Chip>Free of charge</Chip> : <StatusChip kind="payment" status={status} />
}
