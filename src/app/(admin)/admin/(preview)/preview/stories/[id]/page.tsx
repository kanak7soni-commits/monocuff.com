import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { readingMinutes, storyFor, storyOnShop } from '@/content/text'
import { istDay } from '@/lib/dates'
import { rowIdIn } from '@/lib/ids'
import { toJournalStory, type StoryDocument } from '@/lib/site/content'
import { drawableStory } from '@/lib/site/drafts'
import { wordsOnShop } from '@/lib/site/facts'
import { scopeOf } from '@/lib/sides'
import { requireStaff } from '@/server/admin/session'
import { currentFacts, readableTitle } from '@/server/admin/site/engine'
import { readStory } from '@/server/admin/site/stories'
import { viewedVersion } from '@/server/admin/site/viewed'
import { listStories, offShop } from '@/server/site'
import { readStoredSettings } from '@/server/site/stored'
import { readNextFor } from '@/app/(shop)/journal/read-next'
import { StoryArticle } from '@/app/(shop)/journal/StoryArticle'
import { offWithoutWhatsapp, PreviewFrame } from '@/ui/admin/PreviewFrame'
import { Skeleton } from '@/ui/Skeleton'

type SearchParams = Promise<Record<string, string | string[] | undefined>>

export const metadata: Metadata = { title: 'Preview' }

/**
 * /admin/preview/stories/<id>: a journal story's draft (or, without one, what it holds) as the
 * journal shows it: the shop's own article (StoryArticle), Shop the story and Read next, with the
 * facts filled in from the settings now and shown as the shop sells now. An unfinished draft shows
 * what there is (drawableStory). `?version=` draws a kept version
 * instead. Staff only, noindex.
 */
export default function StoryPreview({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  return (
    <Suspense fallback={<Skeleton lines={12} />}>
      <Preview params={params} searchParams={searchParams} />
    </Suspense>
  )
}

async function Preview({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params
  await requireStaff('content.view', `/admin/preview/stories/${encodeURIComponent(id)}`)
  const storyId = rowIdIn(id)
  if (storyId === null) notFound()
  const [row, settings, stories] = await Promise.all([readStory(storyId), readStoredSettings(), listStories({ whileOff: true })])
  if (!row) notFound()
  const viewed = await viewedVersion<StoryDocument>('story', String(storyId), (await searchParams).version)
  const resolved = wordsOnShop(drawableStory(viewed?.value ?? row.value, istDay()), settings)
  const scope = scopeOf(settings.sides)
  const draft = storyOnShop(storyFor(toJournalStory(row.slug, resolved, readingMinutes(resolved.blocks)), scope.state), await offShop(scope, settings))
  const current = !row.info.hasDraft && row.info.isPublished
  // As for a page: no title, and off the shop, while it is about WhatsApp and the shop does not offer it.
  const name = draft.title || readableTitle(viewed?.value ?? row.value, await currentFacts()) || draft.href
  return (
    <PreviewFrame what={current || viewed ? name : `the draft of ${name}`} current={current} version={viewed?.version} backHref={`/admin/site/journal/${row.id}`} shopHref={row.info.isPublished && draft.title ? draft.href : null} text={draft.title ? undefined : offWithoutWhatsapp(name)}>
      <StoryArticle story={draft} next={readNextFor(draft, stories)} />
    </PreviewFrame>
  )
}
