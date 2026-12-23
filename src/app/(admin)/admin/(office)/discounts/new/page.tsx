import type { Metadata } from 'next'
import { Suspense } from 'react'
import { NEW_DISCOUNT } from '@/lib/admin-discounts'
import { discountOptions } from '@/server/admin/discounts'
import { requireStaff } from '@/server/admin/session'
import { Skeleton } from '@/ui/Skeleton'
import { FreshVisit } from '@/ui/useWhenHidden'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { DiscountEditor } from '../DiscountEditor'

export const metadata: Metadata = { title: 'Add discount' }

/** /admin/discounts/new: adds a discount code or an automatic offer. Managers and owners. */
export default function NewDiscountScreen() {
  return (
    <>
      <SiteScreenHeader section="discounts" title="Add discount" trail={[{ label: 'Discounts', href: '/admin/discounts' }, { label: 'Add discount' }]} noLastChange />
      <Suspense fallback={<Skeleton lines={14} />}>
        <Screen />
      </Suspense>
    </>
  )
}

async function Screen() {
  await requireStaff('discounts.edit', '/admin/discounts/new')
  const options = await discountOptions()
  return (
    <FreshVisit>
      <DiscountEditor id={null} value={NEW_DISCOUNT} version={0} options={options} readOnly={null} />
    </FreshVisit>
  )
}
