import type { Metadata } from 'next'
import { Suspense } from 'react'
import { POLICY_AMOUNTS, POLICY_COUNTS, PROMISE_COUNTS, PROMISE_WORDS, policiesToForm } from '@/lib/site/settings-forms'
import { EMI_BANKS } from '@/server/payments/types'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { loadSettingsScreen } from '../_form/load'
import { PoliciesEditor } from './PoliciesEditor'

export const metadata: Metadata = { title: 'Policies' }

/** Every value of the screen, for "Pages that state this". */
const STATED = [
  ...POLICY_AMOUNTS,
  ...POLICY_COUNTS,
  'emiNoCostMonths',
  'emiInterestMonths',
  'emiAnnualInterestRate',
  'promises.selfShipCap',
  ...PROMISE_COUNTS.map((name) => `promises.${name}`),
  ...PROMISE_WORDS.map((name) => `promises.${name}`),
]

/**
 * /admin/settings/policies: the return and alteration windows, express delivery, the payment limits
 * and EMI, gift cards and every service promise the site states. Under each value, the pages whose
 * words state it. Owners change it; everyone in the office can see it. Saved, the shop states and
 * follows the new values at once (checkout and order placement included).
 */
export default function PoliciesPage() {
  return (
    <>
      <SiteScreenHeader section="settings-policies" />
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
      emiBanks={[...EMI_BANKS]}
    />
  )
}
