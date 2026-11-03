import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { pageMetadata } from '@/lib/metadata'
import { getPage, getSettings, listPages } from '@/server/site'
import { ShopContentPage } from '@/ui/ContentPage/ShopContentPage'

/*
 * Terms of sale, privacy, cookies, accessibility, grievance redressal and any page added to Legal
 * (Site, Pages in the office), each with its "Last updated" date. Prerendered; a page published
 * later renders on its first visit (dynamic params); an address with no page on the shop is a 404.
 */
export const instant = false

export async function generateStaticParams() {
  const slugs = (await listPages('legal')).map((page) => ({ slug: page.slug }))
  return slugs.length ? slugs : [{ slug: 'none' }]
}

type Params = Promise<{ slug: string }>
const pageAt = async (params: Params) => getPage(`/legal/${(await params).slug}`)

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const [page, settings] = await Promise.all([pageAt(params), getSettings()])
  if (!page) return {}
  return pageMetadata({ title: page.title, description: page.description, path: page.href, siteName: settings.store.name, sides: settings.sides })
}

export default async function LegalPage({ params }: { params: Params }) {
  // The page is read with the address, not after it: Next.js keeps one shell for every page of this
  // part of the site and answers the first visit after a publish from it, so that shell must carry
  // the pages' tag too, or it would show the words of before (src/server/site/README.md,
  // "Publishing shows at once").
  const [{ slug }, pages] = await Promise.all([params, listPages()])
  const page = pages.find((p) => p.href === `/legal/${slug}`)
  if (!page) notFound()
  return <ShopContentPage page={page} />
}
