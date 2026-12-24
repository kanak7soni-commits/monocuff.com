import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { nameAndCity } from '@/lib/address'
import { formatDate, formatWeekdayDate } from '@/lib/dates'
import { isOrderNumber } from '@/lib/ids'
import { returnAddress } from '@/lib/site/parcels'
import { customerTold } from '@/lib/updates'
import { can } from '@/server/admin/permissions'
import { getBookable } from '@/server/admin/return-changes'
import { requireStaff } from '@/server/admin/session'
import { returnReach } from '@/server/customer-reach'
import { getSettings } from '@/server/site'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Notice } from '@/ui/Notice'
import { Skeleton } from '@/ui/Skeleton'
import { BookReturnForm } from './BookReturnForm'

type Params = Promise<{ number: string }>

/** Named in the browser tab, so several open at once can be told apart. */
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { number } = await params
  return { title: isOrderNumber(number) ? `Book a return for order ${number}` : 'Book a return' }
}

/** /admin/orders/SF-0421/return: a return booked for a customer who called or wrote, with the choices they have in their account. */
export default function BookReturnPage({ params }: { params: Params }) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Book a return" breadcrumbs={[{ label: 'Orders', href: '/admin/orders' }, { label: 'Book a return' }]} />
          <Skeleton lines={10} />
        </>
      }
    >
      <BookReturn params={params} />
    </Suspense>
  )
}

async function BookReturn({ params }: { params: Params }) {
  const { number } = await params
  const staff = await requireStaff('returns.process', `/admin/orders/${encodeURIComponent(number)}/return`)
  const [found, settings] = await Promise.all([getBookable(number), getSettings()])
  if (!found) notFound()
  const mayExcept = can(staff.role, 'returns.cancel')
  const left = found.lines.filter((l) => l.quantity > 0)
  return (
    <>
      <PageHeader
        title="Book a return"
        breadcrumbs={[{ label: 'Orders', href: '/admin/orders' }, { label: found.order.number, href: `/admin/orders/${found.order.number}` }, { label: 'Book a return' }]}
        description={`Order ${found.order.number} for ${nameAndCity(found.order.customer, found.order.city)}, delivered on ${formatDate(found.deliveredOn)}`}
      />
      {found.order.replaces && left.length ? (
        <Notice tone="info" title="This order is a replacement.">
          It was sent free of charge for order <Link href={`/admin/orders/${found.order.replaces}`}>{found.order.replaces}</Link>. If a refund is due, issue it on that order once the items have been received.
        </Notice>
      ) : null}
      {left.length === 0 ? (
        <Notice tone="info" title="No items left to return.">
          Every item in this order has been returned or has a return in progress.
        </Notice>
      ) : !found.open && !mayExcept ? (
        <Notice tone="info" title="The return window has closed.">
          It closed on {formatDate(found.closesOn)}. A manager or owner can still book this return.
        </Notice>
      ) : (
        <BookReturnForm
          number={found.order.number}
          lines={left.map((l) => ({
            id: l.orderLineId,
            name: l.name,
            detail: `${l.colourName}, ${l.sizeLabel.charAt(0).toLowerCase()}${l.sizeLabel.slice(1)}`,
            size: l.size,
            quantity: l.quantity,
            refunds: l.refunds,
            noReturns: l.noReturns,
            exchangeOnly: l.exchangeOnly,
            sizes: l.sizes,
          }))}
          told={customerTold(returnReach(found.order, settings), [], ['the return number'])}
          reasons={found.reasons}
          terms={found.terms}
          refundable={found.refundable}
          firstPickup={found.firstPickup}
          pickupDates={found.pickupDates.map((day) => ({ value: day, label: formatWeekdayDate(new Date(`${day}T12:00:00+05:30`)) }))}
          closedOn={found.open ? null : formatDate(found.closesOn)}
          mayExcept={mayExcept}
          customer={found.order.customer}
          hasAddress={found.order.hasAddress}
          replaces={found.order.replaces}
          returnTo={returnAddress(settings)}
        />
      )}
    </>
  )
}
