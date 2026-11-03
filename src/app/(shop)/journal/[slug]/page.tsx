import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { editorialImage } from '@/lib/images'
import { pageMetadata } from '@/lib/metadata'
import { getSettings, getStory, listStories } from '@/server/site'
import { readNextFor } from '../read-next'
import { StoryArticle } from '../StoryArticle'

/*
 * A journal story (Journal board): the full-bleed photograph under the title and byline, the
 * text at 21 px with a drop cap, captioned photographs, the pull quote with the chalk bracket,
 * "Shop the story" and "Read next". The stories are the ones published in the office (Site,
 * Journal), each prerendered; one published later renders on its first visit and is cached from
 * then on (dynamic params). An address with no story on the journal is a 404, answered by
 * src/proxy.ts before anything streams and, within the proxy's minute, here.
 */
export const instant = false

export async function generateStaticParams() {
  // Every published story's address, whatever the sides open (SIDES.md §2.5, §18.3).
  const slugs = (await listStories({ everySide: true })).map((story) => ({ slug: story.slug }))
  // Cache Components needs at least one; an address with no story answers 404.
  return slugs.length ? slugs : [{ slug: 'none' }]
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const [story, settings] = await Promise.all([getStory((await params).slug), getSettings()])
  if (!story) return {}
  const hero = editorialImage(story.hero)
  return pageMetadata({
    title: story.title,
    description: story.description,
    path: story.href,
    type: 'article',
    image: { ...hero, alt: story.hero.alt },
    article: { publishedTime: story.date, authors: [story.author], section: story.category },
    siteName: settings.store.name,
    sides: settings.sides,
  })
}

export default async function JournalStoryPage({ params }: { params: Promise<{ slug: string }> }) {
  // The stories are read with the address, not after it: Next.js keeps one shell for every story
  // and answers the first visit after a publish from it, so that shell must carry the stories' tag
  // too, or it would show the words of before (src/server/site/README.md, "Publishing shows at once").
  const [{ slug }, stories] = await Promise.all([params, listStories()])
  const story = stories.find((s) => s.slug === slug)
  if (!story) notFound()
  return <StoryArticle story={story} next={readNextFor(story, stories)} />
}
