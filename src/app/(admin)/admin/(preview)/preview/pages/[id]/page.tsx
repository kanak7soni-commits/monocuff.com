import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { pageFor, pageOnShop } from '@/content/text'
import { productSlugsIn } from '@/lib/site/block-editing'
import { toContentPage, type PageDocument } from '@/lib/site/content'
import { drawablePage } from '@/lib/site/drafts'
import { settingsWithFacts, wordsOnShop } from '@/lib/site/facts'
import { scopeOf } from '@/lib/sides'
import { requireStaff } from '@/server/admin/session'
import { readPage } from '@/server/admin/site/pages'
import { viewedVersion } from '@/server/admin/site/viewed'
import { listProducts } from '@/server/catalog'
import { offShop } from '@/server/site'
import { readStoredSettings } from '@/server/site/stored'
import { ContentPage, sectionFor } from '@/ui/ContentPage'
import { PreviewFrame } from '@/ui/admin/PreviewFrame'
import { Skeleton } from '@/ui/Skeleton'

type SearchParams = Promise<Record<string, string | string[] | undefined>>

export const metadata: Metadata = { title: 'Preview' }

/**
 * /admin/preview/pages/<id>: a written page's draft (or, without one, what it holds) rendered as
 * the shop renders it: the shop's own ContentPage, its section and side list from the live footer,
 * its product cards, the facts filled in from the settings now and shown as the shop sells now
 * (src/content/text.ts pageFor and pageOnShop, so a link to what is not on the shop reads as plain words here too). An unfinished draft shows what there is (drawablePage). `?version=` draws a kept version instead (View in the version history). The worked example of the preview convention (PreviewFrame).
 */
export default function PagePreview({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  return (
    <Suspense fallback={<Skeleton lines={12} />}>
      <Preview params={params} searchParams={searchParams} />
    </Suspense>
  )
}

async function Preview({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params
  await requireStaff('content.view', `/admin/preview/pages/${encodeURIComponent(id)}`)
  const pageId = Number(id)
  if (!Number.isInteger(pageId) || pageId <= 0) notFound()
  const [page, settings] = await Promise.all([readPage(pageId), readStoredSettings()])
  if (!page) notFound()
  const viewed = await viewedVersion<PageDocument>('page', String(pageId), (await searchParams).version)
  const scope = scopeOf(settings.sides)
  const draft = pageOnShop(pageFor(toContentPage(page, wordsOnShop(drawablePage(viewed?.value ?? page.value), settings)), scope.state), await offShop(scope, settings))
  const slugs = productSlugsIn(draft.blocks)
  const cards = slugs.length ? await listProducts({ slugs }) : []
  // A published page with no draft waiting: the preview is what the shop shows.
  const current = !page.info.hasDraft && page.info.isPublished
  return (
    <PreviewFrame
      what={current || viewed ? draft.title : `the draft of ${draft.title}`}
      current={current}
      version={viewed?.version}
      backHref={`/admin/site/pages/${page.id}`}
      shopHref={page.info.isPublished ? page.href : null}
    >
      <ContentPage page={draft} section={sectionFor(page.href, settingsWithFacts(settings).menus.footer.columns)} products={Object.fromEntries(cards.map((card) => [card.slug, card]))} />
    </PreviewFrame>
  )
}
