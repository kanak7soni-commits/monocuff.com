import type { CSSProperties } from 'react'
import type { JournalStory } from '@/content/types'
import { journalGrid } from '@/lib/journal-grid'
import type { JournalIndexDocument } from '@/lib/site/content'
import type { Side } from '@/lib/sides'
import { Button } from '@/ui/Button'
import { EmptyView } from '@/ui/EmptyView'
import { journalLabel, StoryCard } from '@/ui/StoryCard'
import { Typeset } from '@/ui/Typeset'
import styles from './journal.module.css'

/**
 * The journal as the shop shows it: its title and introduction, the newest story at length, then
 * the others, newest first. Used by /journal and by the office's preview of the journal page's
 * draft (/admin/preview/journal).
 *
 * The tiles' grid follows how many there are (spec/SIDES.md §11.1, `journalGrid`): no row is left
 * with an empty column, and from 1080 px no tile's photograph is taller than the lead's. Four tiles,
 * the journal with both sides open, are as built. `only`: the side the shop sells, when it sells
 * one; every kicker is then the story's category. With no story published there is nothing to
 * introduce: the page says so and leads on to the `shop`.
 */
export function JournalIndexView({
  index,
  stories,
  only = null,
  shop,
}: {
  index: Pick<JournalIndexDocument, 'title' | 'intro'>
  stories: readonly JournalStory[]
  only?: Side | null
  shop: { href: string; label: string }
}) {
  const [lead, ...rest] = stories
  const grid = journalGrid(rest.length)
  return (
    <div className={`page-width ${styles.index}`}>
      <header className={styles.indexHeader}>
        <h1 className={styles.indexTitle}>
          <Typeset text={index.title} />
        </h1>
        {lead ? (
          <p className={styles.indexIntro}>
            <Typeset text={index.intro} />
          </p>
        ) : null}
      </header>
      {lead ? <StoryCard story={lead} variant="lead" kicker={journalLabel(lead, only)} headingLevel={2} standfirst preload className={styles.indexLead} /> : (
        <EmptyView id="no-stories" title="No stories available" text="There are currently no stories in the journal. Please check back soon, or explore our collections.">
          <Button href={shop.href} className={styles.wayOn}>
            <Typeset text={shop.label} />
          </Button>
        </EmptyView>
      )}
      {rest.length ? (
        <ul
          role="list"
          className={[styles.indexGrid, ...grid.classes.map((name) => styles[name])].filter(Boolean).join(' ')}
          style={grid.classes.length ? ({ '--journal-columns': grid.desktopColumns } as CSSProperties) : undefined}
          aria-label="More stories"
        >
          {rest.map((story, position) => (
            <li key={story.slug}>
              <StoryCard
                story={story}
                variant="tile"
                kicker={journalLabel(story, only)}
                headingLevel={2}
                sizes={grid.sizesFor(position)}
                frames={grid.framesFor(position)}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
