import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { HomeView } from '@/app/(shop)/[side]/HomeView'
import { factValues, settingsWithFacts, wordsOnShop } from '@/lib/site/facts'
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
 * /admin/preview/home/men: the real home page (the shop's HomeView) with the drafts of the home page
 * and of its bands, where they have one, facts filled in from the settings now and shown as the
 * shop sells now. `?from=bands` returns to the bands' editor. The shop sells men only, so the
 * women's home page (dormant) has no preview.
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
  if (raw !== 'men') notFound()
  const side = raw
  const fromBands = (await searchParams).from === 'bands'
  const [home, bands, stored] = await Promise.all([readDocument(homeKey(side)), readDocument('home.bands'), readStoredSettings()])
  const facts = factValues(stored)
  const current = !home.info.hasDraft && !bands.info.hasDraft
  const page = 'the home page'
  const what = current ? page : home.info.hasDraft && bands.info.hasDraft ? `the drafts of ${page} and of Why choose us and services` : home.info.hasDraft ? `the draft of ${page}` : `${page} with the draft of Why choose us and services`
  return (
    <PreviewFrame what={what} current={current} backHref={fromBands ? '/admin/site/home/bands' : `/admin/site/home/${side}`} shopHref="/">
      <HomeView side={side} home={wordsOnShop(home.value, stored, facts)} bands={wordsOnShop(bands.value, stored, facts)} settings={settingsWithFacts(stored, facts)} />
    </PreviewFrame>
  )
}
