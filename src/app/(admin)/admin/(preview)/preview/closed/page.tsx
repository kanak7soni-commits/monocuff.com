import type { Metadata } from 'next'
import { Suspense } from 'react'
import type { SearchParamsRecord } from '@/lib/admin-query'
import { statusSettingsSchema } from '@/lib/site/settings'
import { statusFromForm, statusToForm } from '@/lib/site/settings-forms'
import type { ShopStatus } from '@/lib/site/shop-status'
import { requireStaff } from '@/server/admin/session'
import { readDocument } from '@/server/admin/site/documents'
import { PreviewFrame } from '@/ui/admin/PreviewFrame'
import { ClosedPage } from '@/ui/ClosedPage'
import { Skeleton } from '@/ui/Skeleton'

export const metadata: Metadata = { title: 'Preview' }

/**
 * /admin/preview/closed: the page customers see while the shop is closed, with the words and the time in the
 * address (Preview on Settings, Shop status sends what is typed there, saved or not); what is saved for any
 * part left out or that cannot be saved as it is.
 */
export default function ClosedPreview({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <Suspense fallback={<Skeleton lines={8} />}>
      <Preview searchParams={searchParams} />
    </Suspense>
  )
}

async function Preview({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  await requireStaff('content.view', '/admin/preview/closed')
  const [params, { value: saved }] = await Promise.all([searchParams, readDocument('settings.status')])
  // One by one, so that a message still too short does not hide the heading typed above it.
  let status: ShopStatus = { ...saved, mode: 'closed', startsAt: null }
  for (const name of ['heading', 'message', 'opensAt']) {
    const typed = params[name]
    if (typeof typed !== 'string') continue
    const asked = statusSettingsSchema.safeParse(statusFromForm({ ...statusToForm(status), [name]: typed }))
    if (asked.success) status = asked.data
  }
  return (
    <PreviewFrame alone what="the closed page" text="This is what customers see while the shop is closed." backHref="/admin/settings/status" backLabel="Back to Shop status">
      <ClosedPage status={status} />
    </PreviewFrame>
  )
}
