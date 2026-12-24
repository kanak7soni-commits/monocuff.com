import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { pageMetadata } from '@/lib/metadata'
import { getDocument, getSettings, listStories } from '@/server/site'
import { getShopScope } from '@/server/site/sides'
import { shopLink } from '@/server/standing-collections'
import { JournalIndexView } from './JournalIndexView'

export async function generateMetadata(): Promise<Metadata> {
  const [index, stories, settings] = await Promise.all([getDocument('journal.index'), listStories(), getSettings()])
  // With no story published it has nothing to offer a search engine yet, like the Fabrics page without a fabric.
  return pageMetadata({ title: index.title, description: index.description, path: '/journal', noIndex: stories.length === 0, store: settings.store })
}

/**
 * The journal (Site, Journal in the office): its title and introduction, the newest story at
 * length, then the others, newest first. Every story published is here at once. Before the first, or
 * while each is unpublished, it says so and leads to what the shop sells.
 */
export default async function JournalIndexPage() {
  const [index, stories, scope] = await Promise.all([getDocument('journal.index'), listStories(), getShopScope()])
  // Off the shop (Site, Journal, Journal page): src/proxy.ts answers 404 before this, within its minute.
  if (!index.shown) notFound()
  return <JournalIndexView index={index} stories={stories} only={scope.only} shop={await shopLink(scope.only ?? 'men', scope)} />
}
