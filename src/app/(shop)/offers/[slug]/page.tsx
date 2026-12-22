import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { editorialImage } from '@/lib/images'
import { pageMetadata } from '@/lib/metadata'
import { slugParams } from '@/lib/static-params'
import { getPage, getSettings, listPages } from '@/server/site'
import { ShopContentPage } from '@/ui/ContentPage/ShopContentPage'

/*
 * The campaign pages under /offers (Site, Pages in the office): a festival, a launch, a sale. The
 * shop starts with none. Prerendered; a page published later renders on its first visit (dynamic
 * params); an address with no page on the shop is a 404.
 */
export const instant = false

const PREFIX = '/offers/'

export async function generateStaticParams() {
  return slugParams((await listPages('offers')).map((page) => page.slug))
}

type Params = Promise<{ slug: string }>
const pageAt = async (params: Params) => getPage(`${PREFIX}${(await params).slug}`)

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const [page, settings] = await Promise.all([pageAt(params), getSettings()])
  if (!page) return {}
  // Shared links show the campaign's own photograph.
  const image = page.hero ? { ...editorialImage(page.hero), alt: page.hero.alt } : undefined
  return pageMetadata({ title: page.title, description: page.description, path: page.href, image, store: settings.store })
}

export default async function CampaignRoute({ params }: { params: Params }) {
  // The page is read with the address, not after it, so the shell every campaign shares carries the
  // pages' tag too (src/server/site/README.md, "Publishing shows at once").
  const [{ slug }, pages] = await Promise.all([params, listPages()])
  const page = pages.find((p) => p.href === `${PREFIX}${slug}`)
  if (!page) notFound()
  return <ShopContentPage page={page} />
}
