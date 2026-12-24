import type { Metadata } from 'next'
import { Suspense } from 'react'
import { JournalIndexView } from '@/app/(shop)/journal/JournalIndexView'
import { wordsOnShop } from '@/lib/site/facts'
import { scopeOf } from '@/lib/sides'
import { requireStaff } from '@/server/admin/session'
import { readDocument } from '@/server/admin/site/documents'
import { viewedVersion } from '@/server/admin/site/viewed'
import type { JournalIndexDocument } from '@/lib/site/content'
import { listStories } from '@/server/site'
import { readStoredSettings } from '@/server/site/stored'
import { shopLink } from '@/server/standing-collections'
import { PreviewFrame } from '@/ui/admin/PreviewFrame'
import { Skeleton } from '@/ui/Skeleton'

type SearchParams = Promise<Record<string, string | string[] | undefined>>

export const metadata: Metadata = { title: 'Preview' }

/** /admin/preview/journal: the journal page with its words' draft (journal.index) and the stories on the journal now. */
export default function JournalPreview({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<Skeleton lines={12} />}>
      <Preview searchParams={searchParams} />
    </Suspense>
  )
}

async function Preview({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff('content.view', '/admin/preview/journal')
  const [document, settings, stories] = await Promise.all([readDocument('journal.index'), readStoredSettings(), listStories({ whileOff: true })])
  const viewed = await viewedVersion<JournalIndexDocument>('document', 'journal.index', (await searchParams).version)
  const index = wordsOnShop(viewed?.value ?? document.value, settings)
  const current = !document.info.hasDraft
  const live = document.published.shown
  const scope = scopeOf(settings.sides)
  return (
    <PreviewFrame what={current || viewed ? 'the journal page' : 'the draft of the journal page'} current={current} version={viewed?.version} backHref="/admin/site/journal/intro" shopHref={live ? '/journal' : null} text={live ? undefined : 'You are viewing the journal page. Customers cannot see it while the journal is hidden from the shop.'}>
      <JournalIndexView index={index} stories={stories} only={scope.only} shop={await shopLink(scope.only ?? 'men', scope)} />
    </PreviewFrame>
  )
}
