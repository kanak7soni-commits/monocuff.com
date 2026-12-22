import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { HomeView } from '@/app/(shop)/[side]/HomeView'
import { factValues, settingsWithFacts, wordsOnShop } from '@/lib/site/facts'
import { homeKey } from '@/lib/site/home'
import { homeWithDefaults } from '@/lib/site/home-defaults'
import { requireStaff } from '@/server/admin/session'
import { readDocument } from '@/server/admin/site/documents'
import { readStoredSettings } from '@/server/site/stored'
import { PreviewFrame } from '@/ui/admin/PreviewFrame'
import { Skeleton } from '@/ui/Skeleton'

export const metadata: Metadata = { title: 'Preview' }

type Params = Promise<{ side: string }>
/**
 * /admin/preview/home/men: the real home page (the shop's HomeView) with its draft, where it has one,
 * facts filled in from the settings now and shown as the shop sells now. The shop sells men only, so
 * the women's home page (dormant) has no preview.
 */
export default function HomePreview({ params }: { params: Params }) {
  return (
    <Suspense fallback={<Skeleton lines={14} />}>
      <Preview params={params} />
    </Suspense>
  )
}

async function Preview({ params }: { params: Params }) {
  const { side: raw } = await params
  await requireStaff('content.view', `/admin/preview/home/${encodeURIComponent(raw)}`)
  if (raw !== 'men') notFound()
  const side = raw
  const [home, stored] = await Promise.all([readDocument(homeKey(side)), readStoredSettings()])
  const facts = factValues(stored)
  const current = !home.info.hasDraft
  return (
    <PreviewFrame what={current ? 'the home page' : 'the draft of the home page'} current={current} backHref="/admin/site/home" shopHref="/">
      {/* A draft is as it was stored, so one from before a field was editable is completed as its editor completes it. */}
      <HomeView side={side} home={wordsOnShop(homeWithDefaults(home.value), stored, facts)} settings={settingsWithFacts(stored, facts)} />
    </PreviewFrame>
  )
}
