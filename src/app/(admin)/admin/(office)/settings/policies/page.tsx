import type { Metadata } from 'next'
import { Suspense } from 'react'
import { POLICY_AMOUNTS, POLICY_CHOICES, POLICY_COUNTS, POLICY_OPTIONAL_AMOUNTS, POLICY_SWITCHES, POLICY_WORDS, PROMISE_COUNTS, PROMISE_WORDS, policiesToForm } from '@/lib/site/settings-forms'

import { Skeleton } from '@/ui/Skeleton'
import { TestModeNotice } from '../../_shell/TestModeNotice'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { loadSettingsScreen } from '../_form/load'
import { SectionLinks } from '../_form/SectionLinks'
import { PoliciesEditor } from './PoliciesEditor'

export const metadata: Metadata = { title: 'Policies' }

/** Every value of the screen, for "Pages that use this value". */
const STATED = [
  ...POLICY_AMOUNTS,
  ...POLICY_OPTIONAL_AMOUNTS,
  ...POLICY_COUNTS,
  ...POLICY_SWITCHES,
  ...POLICY_CHOICES,
  ...POLICY_WORDS,
  'payMethods',
  'codExcludedPins',
  'promises.selfShipCap',
  ...PROMISE_COUNTS.map((name) => `promises.${name}`),
  ...PROMISE_WORDS.map((name) => `promises.${name}`),
]

const PARTS = [
  { href: '#policies-returns', label: 'Returns' },
  { href: '#policies-sale', label: 'Sale prices' },
  { href: '#policies-delivery', label: 'Delivery fees' },
  { href: '#policies-paying', label: 'Payment' },
  { href: '#policies-cod', label: 'Cash on delivery' },
  { href: '#policies-orders', label: 'Orders and stock' },
  { href: '#policies-cancelling', label: 'Cancelling an order' },
  { href: '#policies-checkout', label: 'Checkout' },
  { href: '#policies-reviews', label: 'Customer reviews' },
  { href: '#policies-service', label: 'Customer care' },
  { href: '#policies-accounts', label: 'Accounts' },
]

const RELATED = [
  { href: '/admin/settings/delivery#delivery-days', label: 'Working days and holidays' },
  { href: '/admin/settings/delivery#delivery-areas', label: 'PIN codes not served' },
  { href: '/admin/settings/delivery#delivery-couriers', label: 'Couriers' },
  { href: '/admin/settings/contact', label: 'UPI ID' },
  { href: '/admin/settings/status', label: 'Shop status' },
]

/**
 * /admin/settings/policies: the return window, how items come back and what a return costs, exchanges, Sale items and the reasons for a return, the delivery and cash on delivery
 * fees, free delivery, express, the payment methods and their limits, the limits of an order, stock
 * messages, checkout's optional parts and every service promise the site states. Under
 * each value, the pages whose words state it. Owners and managers change it; everyone in the office
 * can see it. Saved, the shop states and follows the new values at once (checkout and order
 * placement included); orders already placed keep their fees.
 */
export default function PoliciesPage() {
  return (
    <>
      <SiteScreenHeader section="settings-policies" />
      <SectionLinks parts={PARTS} related={RELATED} />
      <TestModeNotice spaced />
      <Suspense fallback={<Skeleton lines={24} />}>
        <Editor />
      </Suspense>
    </>
  )
}

async function Editor() {
  const screen = await loadSettingsScreen('policies', '/admin/settings/policies', STATED)
  return (
    <PoliciesEditor
      fields={policiesToForm(screen.document.value)}
      version={screen.document.info.version}
      state={screen.state}
      history={screen.history}
      readOnly={screen.readOnly}
      stated={screen.stated}
    />
  )
}
