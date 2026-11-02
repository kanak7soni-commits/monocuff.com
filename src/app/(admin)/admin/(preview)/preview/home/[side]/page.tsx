import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { HomeView } from '@/app/(shop)/[side]/HomeView'
import { factValues, resolveFacts, settingsWithFacts } from '@/lib/site/facts'
import { homeKey } from '@/lib/site/home'
import { requireStaff } from '@/server/admin/session'
import { readDocument } from '@/server/admin/site/documents'
import { readStoredSettings } from '@/server/site/stored'
import { PreviewFrame } from '@/ui/admin/PreviewFrame'
import { Skeleton } from '@/ui/Skeleton'

export const metadata: Metadata = { title: 'Preview' }

type Params = Promise<{ side: string }>
type SearchParams = Promise<Record<string, string | string[] | undefined>>

/**
 * /admin/preview/home/women (and /men): the real home page (the shop's HomeView) with the drafts of
 * the side's home page and of the bands both pages share, where they have one, facts filled in from
 * the settings now and shown as the shop sells now. `?from=bands` returns to the bands' editor.
 */
export default function HomePreview({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <Suspense fallback={<Skeleton lines={14} />}>
      <Preview params={params} searchParams={searchParams} />
    </Suspense>
  )
}

async function Preview({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const { side: raw } = await params
  await requireStaff('content.view', `/admin/preview/home/${encodeURIComponent(raw)}`)
  if (raw !== 'women' && raw !== 'men') notFound()
  const side = raw
  const fromBands = (await searchParams).from === 'bands'
  const [home, bands, stored] = await Promise.all([readDocument(homeKey(side)), readDocument('home.bands'), readStoredSettings()])
  const facts = factValues(stored)
  const current = !home.info.hasDraft && !bands.info.hasDraft
  const page = side === 'men' ? 'the Men home page' : 'the Women home page'
  const what = current ? page : home.info.hasDraft && bands.info.hasDraft ? `the drafts of ${page} and of the gifting and atelier bands` : home.info.hasDraft ? `the draft of ${page}` : `${page} with the draft of the gifting and atelier bands`
  return (
    <PreviewFrame what={what} current={current} backHref={fromBands ? '/admin/site/home/bands' : `/admin/site/home/${side}`} shopHref={`/${side}`}>
      <HomeView side={side} home={resolveFacts(home.value, facts)} bands={resolveFacts(bands.value, facts)} settings={settingsWithFacts(stored, facts)} />
    </PreviewFrame>
  )
}
