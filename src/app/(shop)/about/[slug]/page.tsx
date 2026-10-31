import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { pageMetadata } from '@/lib/metadata'
import { getPage, getSettings, listPages } from '@/server/site'
import { ShopContentPage } from '@/ui/ContentPage/ShopContentPage'

/*
 * The house's pages under /about (Site, Pages in the office): the atelier, careers and any page
 * added to The house. Prerendered; a page published later renders on its first visit (dynamic
 * params); an address with no page on the shop is a 404.
 */
export const instant = false

const PREFIX = '/about/'

export async function generateStaticParams() {
  const slugs = (await listPages('house')).filter((page) => page.href.startsWith(PREFIX)).map((page) => ({ slug: page.href.slice(PREFIX.length) }))
  return slugs.length ? slugs : [{ slug: 'none' }]
}

type Params = Promise<{ slug: string }>
const pageAt = async (params: Params) => getPage(`${PREFIX}${(await params).slug}`)

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const [page, settings] = await Promise.all([pageAt(params), getSettings()])
  if (!page) return {}
  return pageMetadata({ title: page.title, description: page.description, path: page.href, siteName: settings.store.name })
}

export default async function AboutSubPage({ params }: { params: Params }) {
  const page = await pageAt(params)
  if (!page) notFound()
  return <ShopContentPage page={page} />
}
