import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { pageMetadata } from '@/lib/metadata'
import { getPage, getSettings, listPages } from '@/server/site'
import { ShopContentPage } from '@/ui/ContentPage/ShopContentPage'

/*
 * Help pages (Site, Pages in the office): delivery, returns, size guide, contact, FAQs and any page
 * added to Help. Each page on the shop is prerendered; a page published later renders on its first
 * visit and is cached from then on (dynamic params), with no rebuild. An address with no page on
 * the shop is a 404, answered by src/proxy.ts before anything streams and, within the proxy's
 * minute, here, so this segment may block a navigation (instant validation off), as the side home
 * does.
 */
export const instant = false

export async function generateStaticParams() {
  const slugs = (await listPages('help')).map((page) => ({ slug: page.slug }))
  // Cache Components needs at least one; an address with no page answers 404.
  return slugs.length ? slugs : [{ slug: 'none' }]
}

type Params = Promise<{ slug: string }>
const pageAt = async (params: Params) => getPage(`/help/${(await params).slug}`)

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const [page, settings] = await Promise.all([pageAt(params), getSettings()])
  if (!page) return {}
  return pageMetadata({ title: page.title, description: page.description, path: page.href, siteName: settings.store.name, sides: settings.sides })
}

export default async function HelpPage({ params }: { params: Params }) {
  // The page is read with the address, not after it: Next.js keeps one shell for every page of this
  // part of the site and answers the first visit after a publish from it, so that shell must carry
  // the pages' tag too, or it would show the words of before (src/server/site/README.md,
  // "Publishing shows at once").
  const [{ slug }, pages] = await Promise.all([params, listPages()])
  const page = pages.find((p) => p.href === `/help/${slug}`)
  if (!page) notFound()
  return <ShopContentPage page={page} />
}
