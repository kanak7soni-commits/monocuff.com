import type { JournalStory } from '@/content/types'

/**
 * "Read next": the story chosen for it, or, when none was or it is not on the journal (taken off, or
 * hidden while the shop sells one side), the newest other story, so the band never stands empty.
 * `stories` are the stories on the journal, newest first (listStories()).
 */
export function readNextFor(story: Pick<JournalStory, 'slug' | 'readNext'>, stories: readonly JournalStory[]): JournalStory | null {
  return stories.find((s) => s.slug === story.readNext && s.slug !== story.slug) ?? stories.find((s) => s.slug !== story.slug) ?? null
}
