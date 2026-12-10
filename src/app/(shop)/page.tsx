import type { Metadata } from 'next'
import { editorialImage } from '@/lib/images'
import { pageMetadata } from '@/lib/metadata'
import { defaultHomeTitle } from '@/lib/site/home'
import { getDocument, getSettings } from '@/server/site'
import { homeContent } from '@/server/site/home'
import { HomeView } from './[side]/HomeView'

/*
 * The home page, at the bare address (MONOCUFF.md §3): the men's home (Home board), from the
 * published home.men and home.bands documents (Site, Home pages), facts filled in from the live
 * settings, drawn by HomeView with the catalogue. Every read is cached ('use cache', tagged with the
 * document, the settings and the catalogue), so the page is prerendered with the static shell, and
 * publishing in the office expires its tags. /men moves here for good (src/proxy.ts), so the men's
 * home has one address.
 */

export async function generateMetadata(): Promise<Metadata> {
  const [home, settings] = await Promise.all([getDocument('home.men'), getSettings()])
  const hero = editorialImage(home.hero)
  return pageMetadata({
    title: home.title ?? defaultHomeTitle(),
    description: home.description,
    path: '/',
    image: { ...hero, alt: home.hero.alt },
    siteName: settings.store.name,
  })
}

export default async function Home() {
  const [content, settings] = await Promise.all([homeContent(), getSettings()])
  return <HomeView side="men" home={content.men} bands={content.bands} settings={settings} />
}
