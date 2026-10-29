import type { Metadata } from 'next'
import { Suspense } from 'react'
import { requireStaff } from '@/server/admin/session'
import { PageHeader } from '@/ui/admin/PageHeader'

export const metadata: Metadata = { title: 'Overview' }

/**
 * /admin: the overview. Provisional: the heading only, until the overview (today and the last
 * seven days, and what needs doing) is built in its place.
 */
export default function OverviewPage() {
  return (
    <>
      <PageHeader title="Overview" />
      <Suspense fallback={null}>
        <Checked />
      </Suspense>
    </>
  )
}

async function Checked() {
  await requireStaff('overview.view', '/admin')
  return null
}
