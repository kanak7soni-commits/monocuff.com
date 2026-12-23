import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { rowIdIn } from '@/lib/ids'
import { productSlugsIn } from '@/lib/site/block-editing'
import type { PageDocument } from '@/lib/site/content'
import { drawablePage } from '@/lib/site/drafts'
import { requireStaff } from '@/server/admin/session'
import { currentFacts, readableTitle } from '@/server/admin/site/engine'
import { readPage } from '@/server/admin/site/pages'
import { viewedVersion } from '@/server/admin/site/viewed'
import { listProducts } from '@/server/catalog'
import { getSettings, pageAsShown } from '@/server/site'
import { ContentPage, sectionFor } from '@/ui/ContentPage'
import { offWithoutWhatsapp, PreviewFrame } from '@/ui/admin/PreviewFrame'
import { Skeleton } from '@/ui/Skeleton'

type SearchParams = Promise<Record<string, string | string[] | undefined>>

export const metadata: Metadata = { title: 'Preview' }

/**
 * /admin/preview/pages/<id>: a written page's draft (or, without one, what it holds) rendered as
 * the shop renders it: the shop's own ContentPage, its section and side list from the live footer,
 * its product cards, and its words as the shop would show them now (`pageAsShown`: the facts filled
 * in, a link to what is not on the shop as plain words). An unfinished draft shows what there is
 * (drawablePage). `?version=` draws a kept version instead (View in the version history). The worked
 * example of the preview convention (PreviewFrame).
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
  const pageId = rowIdIn(id)
  if (pageId === null) notFound()
  const [page, settings] = await Promise.all([readPage(pageId), getSettings()])
  if (!page) notFound()
  const viewed = await viewedVersion<PageDocument>('page', String(pageId), (await searchParams).version)
  const draft = await pageAsShown(page, drawablePage(viewed?.value ?? page.value))
  const slugs = productSlugsIn(draft.blocks)
  const cards = slugs.length ? await listProducts({ slugs }) : []
  // A published page with no draft waiting: the preview is what the shop shows.
  const current = !page.info.hasDraft && page.info.isPublished
  // One with a title about WhatsApp has none while the shop does not offer it, and is off the shop until it does (src/server/site).
  const name = draft.title || readableTitle(viewed?.value ?? page.value, await currentFacts()) || page.href
  return (
    <PreviewFrame
      what={current || viewed ? name : `the draft of ${name}`}
      current={current}
      version={viewed?.version}
      backHref={`/admin/site/pages/${page.id}`}
      shopHref={page.info.isPublished && draft.title ? page.href : null}
      text={draft.title ? undefined : offWithoutWhatsapp(name)}
    >
      <ContentPage page={draft} section={sectionFor(page.href, settings.menus.footer.columns)} products={Object.fromEntries(cards.map((card) => [card.slug, card]))} />
    </PreviewFrame>
  )
}
