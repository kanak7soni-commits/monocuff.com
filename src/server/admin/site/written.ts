import 'server-only'

import { asc, desc, eq } from 'drizzle-orm'
import type { ContentSection } from '@/content/types'
import { productSlugsIn } from '@/lib/site/block-editing'
import { FIXED_PAGES, type PageDocument, type StoryDocument } from '@/lib/site/content'
import { scopeOf, type ShopState } from '@/lib/sides'
import { db } from '../../db/client'
import { journalStories } from '../../db/schema'
import { readStoredSettings } from '../../site/stored'
import { editorContext, type EditorContext } from './editor'
import { currentFacts, readableTitle, type Revision } from './engine'
import { pageHistory, readPage, type EditablePage } from './pages'
import { pickedProducts, type PickedProduct } from './products'
import { readStory, storyHistory, type EditableStory } from './stories'
import { placesSentence, whereLinked, whereStoryChosen, type Place } from './usage'

/*
 * What the office's page and story editors read before they render (Site, Pages and Site,
 * Journal), at request time inside Suspense: the page or story (its draft when there is one), its
 * versions, the facts and the site's addresses, the products its sections show (for their cards),
 * where it is linked from (it cannot be unpublished or removed while anything links to it), and
 * the state of the shop (so the editor's reading time and checks match what the shop shows).
 */

export interface WrittenEditorBase {
  context: EditorContext
  /** The products its sections (and Shop the story) show, by address. */
  products: Record<string, PickedProduct>
  /** What the shop sells now ('both' today): the shop shows the words in this state. */
  state: ShopState
}

export interface PageEditorData extends WrittenEditorBase {
  page: EditablePage
  history: Revision[]
  /** What links to it, for the Unpublish and Remove refusal shown before anyone tries. */
  linkedFrom: Place[]
  linkedSentence: string | null
}

async function productsFor(slugs: readonly string[]): Promise<Record<string, PickedProduct>> {
  return Object.fromEntries((await pickedProducts(slugs)).map((p) => [p.slug, p]))
}

async function shopState(): Promise<ShopState> {
  return scopeOf((await readStoredSettings()).sides).state
}

/** A written page for its editor, or null when there is no such page. */
export async function loadPageEditor(id: number): Promise<PageEditorData | null> {
  const page = await readPage(id)
  if (!page) return null
  const [history, context, products, linkedFrom, state] = await Promise.all([
    pageHistory(id),
    editorContext(),
    productsFor(productSlugsIn(page.value.blocks)),
    page.fixed ? Promise.resolve([] as Place[]) : whereLinked(page.href, { kind: 'page', ref: String(id) }),
    shopState(),
  ])
  return { page, history, context, products, linkedFrom, linkedSentence: linkedFrom.length ? placesSentence(linkedFrom) : null, state }
}

/** A new page's starting words: a title to replace and one empty paragraph. */
export function blankPage(): PageDocument {
  return { title: '', description: '', blocks: [{ type: 'p', text: '' }] } as PageDocument
}

/** What the "Add a page" editor reads: the facts, the addresses and the shop's state. */
export async function loadNewPageEditor(): Promise<WrittenEditorBase> {
  const [context, state] = await Promise.all([editorContext(), shopState()])
  return { context, products: {}, state }
}

/** A story Read next can offer: on the journal, not this one. */
export interface StoryOption {
  slug: string
  title: string
  date: string
}

export interface StoryEditorData extends WrittenEditorBase {
  story: EditableStory
  history: Revision[]
  /** The stories on the journal it can offer as Read next (not itself). */
  stories: StoryOption[]
  linkedFrom: Place[]
  linkedSentence: string | null
}

/** The stories on the journal, newest first, with their titles as staff read them. */
export async function journalStoryOptions(except?: number): Promise<StoryOption[]> {
  const [rows, facts] = await Promise.all([
    db
      .select({ id: journalStories.id, slug: journalStories.slug, date: journalStories.storyDate, published: journalStories.published })
      .from(journalStories)
      .where(eq(journalStories.status, 'published'))
      .orderBy(desc(journalStories.storyDate), asc(journalStories.id)),
    currentFacts(),
  ])
  return rows.filter((r) => r.id !== except).map((r) => ({ slug: r.slug, title: readableTitle(r.published, facts) ?? r.slug, date: r.date }))
}

/** A journal story for its editor, or null. */
export async function loadStoryEditor(id: number): Promise<StoryEditorData | null> {
  const story = await readStory(id)
  if (!story) return null
  const slugs = [...story.value.productSlugs, ...productSlugsIn(story.value.blocks)]
  const [history, context, products, stories, linked, chosen, state] = await Promise.all([
    storyHistory(id),
    editorContext(),
    productsFor(slugs),
    journalStoryOptions(id),
    whereLinked(`/journal/${story.slug}`, { kind: 'story', ref: String(id) }),
    whereStoryChosen(story.slug, id),
    shopState(),
  ])
  const linkedFrom = [...linked, ...chosen]
  return { story, history, context, products, stories, linkedFrom, linkedSentence: linkedFrom.length ? placesSentence(linkedFrom) : null, state }
}

/** A new story's starting words (today's date, the newest story as Read next). */
export function blankStory(today: string, readNext: string): StoryDocument {
  return {
    title: '',
    description: '',
    standfirst: '',
    category: 'Making',
    side: 'both',
    author: '',
    date: today,
    hero: { src: '', alt: '' },
    blocks: [{ type: 'p', text: '' }],
    productSlugs: [],
    readNext,
  } as unknown as StoryDocument
}

/** What the "Add a story" editor reads. */
export async function loadNewStoryEditor(): Promise<WrittenEditorBase & { stories: StoryOption[] }> {
  const [context, stories, state] = await Promise.all([editorContext(), journalStoryOptions(), shopState()])
  return { context, products: {}, stories, state }
}

/** Whether an address is one of the four fixed pages. */
export function isFixedPage(href: string): boolean {
  return (FIXED_PAGES as readonly string[]).includes(href)
}

export type { ContentSection }
