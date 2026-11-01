import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { pageFor } from '@/content/text'
import { productSlugsIn } from '@/lib/site/block-editing'
import { toContentPage } from '@/lib/site/content'
import { factValues, resolveFacts, settingsWithFacts } from '@/lib/site/facts'
import { scopeOf } from '@/lib/sides'
import { requireStaff } from '@/server/admin/session'
import { readPage } from '@/server/admin/site/pages'
import { listProducts } from '@/server/catalog'
import { readStoredSettings } from '@/server/site/stored'
import { ContentPage, sectionFor } from '@/ui/ContentPage'
import { PreviewFrame } from '@/ui/admin/PreviewFrame'
import { Skeleton } from '@/ui/Skeleton'

export const metadata: Metadata = { title: 'Preview' }

/**
 * /admin/preview/pages/<id>: a written page's draft (or, without one, what it holds) rendered as
 * the shop renders it: the shop's own ContentPage, its section and side list from the live footer,
 * its product cards, the facts filled in from the settings now and shown as the shop sells now
 * (src/content/text.ts pageFor). The worked example of the preview convention (PreviewFrame).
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
  const draft = pageFor(toContentPage(page, resolveFacts(page.value, factValues(settings))), scopeOf(settings.sides).state)
  const slugs = productSlugsIn(draft.blocks)
  const cards = slugs.length ? await listProducts({ slugs }) : []
  // A published page with no draft waiting: the preview is what the shop shows.
  const current = !page.info.hasDraft && page.info.isPublished
  return (
    <PreviewFrame
      what={current ? draft.title : `the draft of ${draft.title}`}
      current={current}
      backHref={`/admin/site/pages/${page.id}`}
      shopHref={page.info.isPublished ? page.href : null}
    >
      <ContentPage page={draft} section={sectionFor(page.href, settingsWithFacts(settings).menus.footer.columns)} products={Object.fromEntries(cards.map((card) => [card.slug, card]))} />
    </PreviewFrame>
  )
}
