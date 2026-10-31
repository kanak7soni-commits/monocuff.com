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
  return pageMetadata({ title: page.title, description: page.description, path: page.href, siteName: settings.store.name })
}

export default async function HelpPage({ params }: { params: Params }) {
  const page = await pageAt(params)
  if (!page) notFound()
  return <ShopContentPage page={page} />
}
