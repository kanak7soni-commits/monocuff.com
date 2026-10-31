import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { toContentPage } from '@/lib/site/content'
import { factValues, resolveFacts } from '@/lib/site/facts'
import { requireStaff } from '@/server/admin/session'
import { readPage } from '@/server/admin/site/pages'
import { readStoredSettings } from '@/server/site/stored'
import { ContentPage } from '@/ui/ContentPage'
import { PreviewFrame } from '@/ui/admin/PreviewFrame'
import { Skeleton } from '@/ui/Skeleton'

export const metadata: Metadata = { title: 'Preview' }

/**
 * /admin/preview/pages/<id>: a written page's draft (or, without one, what it holds) rendered as
 * the shop renders it, with the facts filled in from the settings now. The worked example of the
 * preview convention (PreviewFrame); the journal, home pages and collections follow it.
 */
export default function PagePreview({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton lines={12} />}>
      <Preview params={params} />
    </Suspense>
  )
}

async function Preview({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  await requireStaff('content.view', `/admin/preview/pages/${encodeURIComponent(id)}`)
  const pageId = Number(id)
  if (!Number.isInteger(pageId) || pageId <= 0) notFound()
  const [page, settings] = await Promise.all([readPage(pageId), readStoredSettings()])
  if (!page) notFound()
  const draft = toContentPage(page, resolveFacts(page.value, factValues(settings)))
  // A published page with no draft waiting: the preview is what the shop shows.
  const current = !page.info.hasDraft && page.info.isPublished
  return (
    <PreviewFrame
      what={current ? draft.title : `the draft of ${draft.title}`}
      current={current}
      backHref="/admin/site/pages"
      shopHref={page.published ? page.href : null}
    >
      <ContentPage page={draft} />
    </PreviewFrame>
  )
}
