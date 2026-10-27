import { journalIndex, journalStories } from '@/content'
import { pageMetadata } from '@/lib/metadata'
import { journalLabel, StoryCard } from '@/ui/StoryCard'
import styles from './journal.module.css'

export const metadata = pageMetadata({
  title: journalIndex.title,
  description: journalIndex.description,
  path: '/journal',
})

/** The journal: the newest story at length, then the others, newest first. */
export default function JournalIndexPage() {
  const [lead, ...rest] = journalStories
  return (
    <div className={`page-width ${styles.index}`}>
      <header className={styles.indexHeader}>
        <h1 className={styles.indexTitle}>{journalIndex.title}</h1>
        <p className={styles.indexIntro}>{journalIndex.intro}</p>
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
