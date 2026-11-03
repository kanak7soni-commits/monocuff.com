import type { Metadata } from 'next'
import { pageMetadata } from '@/lib/metadata'
import { getDocument, getSettings, listStories } from '@/server/site'
import { getShopScope } from '@/server/site/sides'
import { JournalIndexView } from './JournalIndexView'

export async function generateMetadata(): Promise<Metadata> {
  const [index, settings] = await Promise.all([getDocument('journal.index'), getSettings()])
  return pageMetadata({ title: index.title, description: index.description, path: '/journal', siteName: settings.store.name, sides: settings.sides })
}

/**
 * The journal (Site, Journal in the office): its title and introduction, the newest story at
 * length, then the others, newest first. Every story published is here at once.
 */
export default async function JournalIndexPage() {
  const [index, stories, scope] = await Promise.all([getDocument('journal.index'), listStories(), getShopScope()])
  return <JournalIndexView index={index} stories={stories} only={scope.only} />
}
