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
  return pageMetadata({ title: page.title, description: page.description, path: page.href, siteName: settings.store.name })
}

export default async function LegalPage({ params }: { params: Params }) {
  const page = await pageAt(params)
  if (!page) notFound()
  return <ShopContentPage page={page} />
}
