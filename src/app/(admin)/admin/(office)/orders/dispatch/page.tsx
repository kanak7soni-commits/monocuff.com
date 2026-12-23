import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { carriers, istDateValue } from '@/lib/admin-orders'
import type { SearchParamsRecord } from '@/lib/admin-query'
import { numbersFrom } from '@/lib/office-orders'
import { customersTold } from '@/lib/updates'
import { ordersToDispatch } from '@/server/admin/orders-together'
import { requireStaff } from '@/server/admin/session'
import { getSettings } from '@/server/site'
import { DispatchTable } from '@/ui/admin/DispatchTable'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Skeleton } from '@/ui/Skeleton'

export const metadata: Metadata = { title: 'Dispatch orders' }

const PATH = '/admin/orders/dispatch'

/**
 * /admin/orders/dispatch: the packed orders the courier has collected, marked as dispatched together
 * with an AWB for each. `?orders=SF-0419,SF-0421` shows those ticked on the list; without it, every
 * packed order. Those on hold, and parcels that came back, are dispatched from their own page.
 */
export default function DispatchPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'Orders', href: '/admin/orders' }, { label: 'Dispatch' }]} title="Dispatch orders" description="Enter the AWB of each parcel the courier has collected." />
      <Suspense fallback={<Skeleton lines={10} />}>
        <Dispatch searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function Dispatch({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  await requireStaff('orders.fulfil', PATH)
  const numbers = numbersFrom((await searchParams).orders)
  const [orders, { delivery }] = await Promise.all([ordersToDispatch(numbers), getSettings()])
  if (!orders.length) {
    return (
      <p>
        {numbers ? 'These orders are no longer awaiting dispatch.' : 'No packed orders are awaiting dispatch.'} <Link href="/admin/orders">View all orders</Link>
      </p>
    )
  }
  const unreached = orders.filter((o) => !o.reached).map((o) => o.number)
  const told = customersTold(orders.length, unreached, ['the tracking number', ...(delivery.deliveryCode === 'none' ? [] : ['the delivery code'])])
  return <DispatchTable orders={orders} carriers={carriers(delivery.couriers)} askCode={delivery.deliveryCode === 'courier'} today={istDateValue(new Date())} told={told} />
}
