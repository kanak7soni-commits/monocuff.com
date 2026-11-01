import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { readingMinutes, storyFor } from '@/content/text'
import { toJournalStory } from '@/lib/site/content'
import { factValues, resolveFacts } from '@/lib/site/facts'
import { scopeOf } from '@/lib/sides'
import { requireStaff } from '@/server/admin/session'
import { readStory } from '@/server/admin/site/stories'
import { listStories } from '@/server/site'
import { readStoredSettings } from '@/server/site/stored'
import { readNextFor } from '@/app/(shop)/journal/read-next'
import { StoryArticle } from '@/app/(shop)/journal/StoryArticle'
import { PreviewFrame } from '@/ui/admin/PreviewFrame'
import { Skeleton } from '@/ui/Skeleton'

export const metadata: Metadata = { title: 'Preview' }

/**
 * /admin/preview/stories/<id>: a journal story's draft (or, without one, what it holds) as the
 * journal shows it: the shop's own article (StoryArticle), Shop the story and Read next, with the
 * facts filled in from the settings now and shown as the shop sells now. Staff only, noindex.
 */
export default function StoryPreview({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton lines={12} />}>
      <Preview params={params} />
    </Suspense>
  )
}

async function Preview({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  await requireStaff('content.view', `/admin/preview/stories/${encodeURIComponent(id)}`)
  const storyId = Number(id)
  if (!Number.isInteger(storyId) || storyId <= 0) notFound()
  const [row, settings, stories] = await Promise.all([readStory(storyId), readStoredSettings(), listStories()])
  if (!row) notFound()
  const resolved = resolveFacts(row.value, factValues(settings))
  const draft = storyFor(toJournalStory(row.slug, resolved, readingMinutes(resolved.blocks)), scopeOf(settings.sides).state)
  const current = !row.info.hasDraft && row.info.isPublished
  return (
    <PreviewFrame what={current ? draft.title : `the draft of ${draft.title}`} current={current} backHref={`/admin/site/journal/${row.id}`} shopHref={row.info.isPublished ? draft.href : null}>
      <StoryArticle story={draft} next={readNextFor(draft, stories)} />
    </PreviewFrame>
  )
}
