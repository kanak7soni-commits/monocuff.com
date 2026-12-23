import type { Metadata } from 'next'
import { Suspense } from 'react'
import { checkPinAction } from '@/app/actions/checkout'
import { param, type SearchParamsRecord } from '@/lib/admin-query'
import { shopRules } from '@/lib/shop-rules'
import { replacementStart } from '@/server/admin/new-order'
import { requireStaff } from '@/server/admin/session'
import { getOffers } from '@/server/discounts'
import { byMobile, sendsOnWhatsapp } from '@/server/senders/updates'
import { getSettings } from '@/server/site'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Skeleton } from '@/ui/Skeleton'
import { FreshVisit } from '@/ui/useWhenHidden'
import { TestModeNotice } from '../../_shell/TestModeNotice'
import { NewOrderForm } from './NewOrderForm'

export const metadata: Metadata = { title: 'New order' }

/**
 * /admin/orders/new: an order taken by telephone, on WhatsApp or at a stall; with ?replaces=SF-0421, a
 * replacement for that order, free of charge. Managers and owners.
 */
export default function NewOrderPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <PageHeader title="New order" description="Taken by phone, on WhatsApp or at a stall, or sent as a replacement." breadcrumbs={[{ label: 'Orders', href: '/admin/orders' }, { label: 'New order' }]} />
      <TestModeNotice spaced />
      <Suspense fallback={<Skeleton lines={14} />}>
        <Screen searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function Screen({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  await requireStaff('orders.edit', '/admin/orders/new')
  const replaces = param(await searchParams, 'replaces')?.toUpperCase() ?? null
  const [settings, offers, first] = await Promise.all([getSettings(), getOffers(), replaces ? replacementStart(replaces) : null])
  const place = first?.customer.address.pin ? await checkPinAction(first.customer.address.pin) : null
  return (
    <FreshVisit>
      <NewOrderForm
        key={replaces ?? 'new'}
        rules={shopRules(settings)}
        offers={offers}
        now={new Date()}
        toMobile={byMobile(settings, false) !== null}
        whatsapp={sendsOnWhatsapp(settings)}
        first={first}
        refused={first ? null : replaces}
        place={place?.ok ? place : null}
      />
    </FreshVisit>
  )
}
