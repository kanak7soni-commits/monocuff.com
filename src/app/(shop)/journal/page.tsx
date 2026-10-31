import type { Metadata } from 'next'
import { pageMetadata } from '@/lib/metadata'
import { getDocument, getSettings, listStories } from '@/server/site'
import { journalLabel, StoryCard } from '@/ui/StoryCard'
import styles from './journal.module.css'

export async function generateMetadata(): Promise<Metadata> {
  const [index, settings] = await Promise.all([getDocument('journal.index'), getSettings()])
  return pageMetadata({ title: index.title, description: index.description, path: '/journal', siteName: settings.store.name })
}

/**
 * The journal (Site, Journal in the office): its title and introduction, the newest story at
 * length, then the others, newest first. Every story published is here at once.
 */
export default async function JournalIndexPage() {
  const [index, stories] = await Promise.all([getDocument('journal.index'), listStories()])
  const [lead, ...rest] = stories
  return (
    <div className={`page-width ${styles.index}`}>
      <header className={styles.indexHeader}>
        <h1 className={styles.indexTitle}>{index.title}</h1>
        <p className={styles.indexIntro}>{index.intro}</p>
      </header>
      {lead ? (
        <StoryCard story={lead} variant="lead" kicker={journalLabel(lead)} headingLevel={2} standfirst preload className={styles.indexLead} />
      ) : null}
      {rest.length ? (
        <ul role="list" className={styles.indexGrid} aria-label="More stories">
          {rest.map((story) => (
            <li key={story.slug}>
              <StoryCard story={story} variant="tile" kicker={journalLabel(story)} headingLevel={2} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
