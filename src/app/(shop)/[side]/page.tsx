import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { editorialImage } from '@/lib/images'
import { pageMetadata } from '@/lib/metadata'
import { defaultHomeTitle, homeKey } from '@/lib/site/home'
import { getDocument, getSettings } from '@/server/site'
import type { Side } from '@/theme/store'
import { HomeView } from './HomeView'

/*
 * The Women and Men home pages (Home and MHome boards): the published home documents (Site, Home
 * pages: home.women or home.men, and home.bands), facts filled in from the live settings, drawn by
 * HomeView with the catalogue. Every read is cached ('use cache', tagged with the document, the
 * settings and the catalogue), so the page is prerendered with the static shell, and publishing in
 * the office expires its tags: the next request shows the change.
 */

/**
 * The side is checked before anything streams so that an unknown first segment answers with a real
 * 404 status; that read of params blocks a navigation by design, so instant validation is off here.
 * Both real sides are prerendered, so navigations to them are served from the static shell anyway.
 * (`dynamicParams = false` is not allowed with Cache Components, so an unknown first segment such
 * as /kids reaches this page and is answered with notFound().)
 */
export const instant = false

export function generateStaticParams(): { side: Side }[] {
  return [{ side: 'women' }, { side: 'men' }]
}

function asSide(value: string): Side | null {
  return value === 'women' || value === 'men' ? value : null
}

export async function generateMetadata({ params }: { params: Promise<{ side: string }> }): Promise<Metadata> {
  const side = asSide((await params).side)
  if (!side) return {}
  const [home, settings] = await Promise.all([getDocument(homeKey(side)), getSettings()])
  const hero = editorialImage(home.hero)
  return pageMetadata({
    title: home.title ?? defaultHomeTitle(side),
    description: home.description,
    path: `/${side}`,
    image: { ...hero, alt: home.hero.alt },
    siteName: settings.store.name,
  })
}

export default async function SideHome({ params }: { params: Promise<{ side: string }> }) {
  // Checked before anything streams, so an unknown first segment (/kids) answers with a 404 status.
  const side = asSide((await params).side)
  if (!side) notFound()
  const [home, bands, settings] = await Promise.all([getDocument(homeKey(side)), getDocument('home.bands'), getSettings()])
  return <HomeView side={side} home={home} bands={bands} settings={settings} />
}
