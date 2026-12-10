import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { editorialImage } from '@/lib/images'
import { pageMetadata } from '@/lib/metadata'
import { defaultHomeTitle, homeKey } from '@/lib/site/home'
import { getDocument, getSettings } from '@/server/site'
import { homeContent } from '@/server/site/home'
import { getShopScope } from '@/server/site/sides'
import type { Side } from '@/theme/store'
import { HomeView } from './HomeView'

/*
 * The side's home page, at /men (Home board). The shop sells men only and its home is at the bare
 * address (src/app/(shop)/page.tsx): src/proxy.ts moves /men there for good, so this page is drawn
 * only where the proxy did not answer. The published home documents (Site, Home pages: home.men and
 * home.bands), facts filled in from the live settings, drawn by HomeView with the catalogue. Every read is cached ('use cache', tagged with the document, the
 * settings and the catalogue), so the page is prerendered with the static shell, and publishing in
 * the office expires its tags: the next request shows the change. The words are read together with
 * the address so that the route's shared shell carries their tags too (homeContent).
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
  // Men only (MONOCUFF.md §3); Cache Components needs at least one.
  return [{ side: 'men' }]
}

function asSide(value: string): Side | null {
  return value === 'women' || value === 'men' ? value : null
}

export async function generateMetadata({ params }: { params: Promise<{ side: string }> }): Promise<Metadata> {
  const [{ side: value }, scope] = await Promise.all([params, getShopScope()])
  const side = asSide(value)
  if (!side || !scope.open.includes(side)) return {}
  const [home, settings] = await Promise.all([getDocument(homeKey(side)), getSettings()])
  const hero = editorialImage(home.hero)
  return pageMetadata({
    title: home.title ?? defaultHomeTitle(),
    description: home.description,
    path: '/',
    image: { ...hero, alt: home.hero.alt },
    siteName: settings.store.name,
  })
}

export default async function SideHome({ params }: { params: Promise<{ side: string }> }) {
  // The words are read with the address, not after it (homeContent says why): the shell shared by
  // /women and /men must carry their tags, so a change published in the office shows at once.
  const [{ side: value }, content, settings, scope] = await Promise.all([params, homeContent(), getSettings(), getShopScope()])
  // Checked before anything streams, so an unknown first segment (/kids) answers with a 404 status,
  // and a side that is off the ordinary not-found body (the proxy answers it with the closed-side
  // page first; this covers another server within its minute, SIDES.md §18.3).
  const side = asSide(value)
  if (!side || !scope.open.includes(side)) notFound()
  return <HomeView side={side} home={content[side]} bands={content.bands} settings={settings} />
}
