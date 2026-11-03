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
  return pageMetadata({ title: page.title, description: page.description, path: page.href, siteName: settings.store.name, sides: settings.sides })
}

export default async function AboutSubPage({ params }: { params: Params }) {
  // The page is read with the address, not after it: Next.js keeps one shell for every page of this
  // part of the site and answers the first visit after a publish from it, so that shell must carry
  // the pages' tag too, or it would show the words of before (src/server/site/README.md,
  // "Publishing shows at once").
  const [{ slug }, pages] = await Promise.all([params, listPages()])
  const page = pages.find((p) => p.href === `${PREFIX}${slug}`)
  if (!page) notFound()
  return <ShopContentPage page={page} />
}
