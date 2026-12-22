import type { Metadata } from 'next'
import { homeMetadata } from '@/lib/metadata'
import { storeWording } from '@/lib/site/settings'
import { getSettings } from '@/server/site'
import { homeContent } from '@/server/site/home'
import { HomeView } from './[side]/HomeView'

/*
 * The home page, at the bare address (STITCHFORD.md §3): the men's home (Home board), from the
 * published home.men and home.bands documents (Site, Home pages), facts filled in from the live
 * settings, drawn by HomeView with the catalogue. Every read is cached ('use cache', tagged with the
 * document, the settings and the catalogue), so the page is prerendered with the static shell, and
 * publishing in the office expires its tags. /men moves here for good (src/proxy.ts), so the men's
 * home has one address.
 */

/*
 * Its title and description for search engines are the store's (Settings, Store details). Shared,
 * the home page shows the brand's share image (the wordmark and "We only make shirts.",
 * STITCHFORD.md §2.2) rather than its photograph: link previews are wide, and the photographs are
 * portrait, so a preview would crop the shirt to a strip.
 */
export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings()
  return homeMetadata({ store: settings.store, ...storeWording(settings) })
}

export default async function Home() {
  const [content, settings] = await Promise.all([homeContent(), getSettings()])
  return <HomeView side="men" home={content.men} bands={content.bands} settings={settings} />
}
