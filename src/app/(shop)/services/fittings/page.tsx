import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { pageMetadata } from '@/lib/metadata'
import { getPage, getSettings } from '@/server/site'
import { ShopContentPage } from '@/ui/ContentPage/ShopContentPage'

const HREF = '/services/fittings'

export async function generateMetadata(): Promise<Metadata> {
  const [page, settings] = await Promise.all([getPage(HREF), getSettings()])
  if (!page) return {}
  return pageMetadata({ title: page.title, description: page.description, path: page.href, siteName: settings.store.name, sides: settings.sides })
}

/** Fittings, alterations and repairs (Site, Pages in the office): one of the fixed pages, editable but never removed. */
export default async function FittingsPage() {
  const page = await getPage(HREF)
  if (!page) notFound()
  return <ShopContentPage page={page} />
}
