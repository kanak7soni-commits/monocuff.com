import type { JournalStory } from '@/content/types'
import type { JournalIndexDocument } from '@/lib/site/content'
import { journalLabel, StoryCard } from '@/ui/StoryCard'
import styles from './journal.module.css'

/**
 * The journal as the shop shows it: its title and introduction, the newest story at length, then
 * the others, newest first. Used by /journal and by the office's preview of the journal page's
 * draft (/admin/preview/journal).
 */
export function JournalIndexView({ index, stories }: { index: Pick<JournalIndexDocument, 'title' | 'intro'>; stories: readonly JournalStory[] }) {
  const [lead, ...rest] = stories
  return (
    <div className={`page-width ${styles.index}`}>
      <header className={styles.indexHeader}>
        <h1 className={styles.indexTitle}>{index.title}</h1>
        <p className={styles.indexIntro}>{index.intro}</p>
      </header>
      {lead ? <StoryCard story={lead} variant="lead" kicker={journalLabel(lead)} headingLevel={2} standfirst preload className={styles.indexLead} /> : null}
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
