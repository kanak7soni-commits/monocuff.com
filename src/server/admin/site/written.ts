import 'server-only'

import { creditedPhotographs } from '@/content/about'
import type { ContentSection } from '@/content/types'
import { rowIdIn } from '@/lib/ids'
import { productSlugsIn } from '@/lib/site/block-editing'
import { CREDITS_PAGE, type PageDocument, type StoryDocument } from '@/lib/site/content'
import { pageFields, storyFields } from '@/lib/site/copy-fields'
import { scopeOf, type ShopState } from '@/lib/sides'
import { pageRow, storyRow, storyRows } from '../../site/rows'
import { readStoredSettings } from '../../site/stored'
import { authorizeStaff } from '../session'
import { editorContext, type EditorContext } from './editor'
import { currentFacts, readableTitle, type Revision } from './engine'
import { pageHistory, readPage, type EditablePage } from './pages'
import { pickedProducts, type PickedProduct } from './products'
import { readStory, storyHistory, type EditableStory } from './stories'
import { readDocument } from './documents'
import { menusWithoutPage, type MenuPlace } from './menu-links'
import { photographUsage, whereLinked, whereStoryChosen, type Place } from './usage'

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
  /** What links to it: said before it is unpublished, and what must change before it can be removed. */
  linkedFrom: Place[]
  /** The menus it can be added to with one press: empty unless it is published. */
  addTo: MenuPlace[]
  /** On Credits: the photographs it names that are still in use, by what they show. */
  credited: string[]
}

async function creditedInUse(): Promise<string[]> {
  const usage = await photographUsage()
  return creditedPhotographs.filter((photograph) => usage.has(photograph.src)).map((photograph) => photograph.label)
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
  const [history, context, products, linkedFrom, addTo, state, credited] = await Promise.all([
    pageHistory(id),
    editorContext(page.published ? pageFields(page.published) : []),
    productsFor(productSlugsIn(page.value.blocks)),
    whereLinked(page.href, { kind: 'page', ref: String(id) }),
    page.info.isPublished ? menusWithoutPage(page.href) : [],
    shopState(),
    page.href === CREDITS_PAGE ? creditedInUse() : [],
  ])
  return { page, history, context, products, linkedFrom, addTo, state, credited }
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
  /** The kinds of story to choose from (Journal page). */
  kinds: readonly string[]
  /** Whether the journal is on the shop. */
  journalShown: boolean
  linkedFrom: Place[]
}

/** The stories on the journal, newest first, with their titles as staff read them. */
export async function journalStoryOptions(except?: number): Promise<StoryOption[]> {
  const [rows, facts] = await Promise.all([
    storyRows(),
    currentFacts(),
  ])
  return rows.filter((r) => r.status === 'published' && r.id !== except).map((r) => ({ slug: r.slug, title: readableTitle(r.published, facts) ?? r.slug, date: r.storyDate }))
}

/** A journal story for its editor, or null. */
export async function loadStoryEditor(id: number): Promise<StoryEditorData | null> {
  const story = await readStory(id)
  if (!story) return null
  const slugs = [...story.value.productSlugs, ...productSlugsIn(story.value.blocks)]
  const [history, context, products, stories, linked, chosen, state, journal] = await Promise.all([
    storyHistory(id),
    editorContext(story.published ? storyFields(story.published) : []),
    productsFor(slugs),
    journalStoryOptions(id),
    whereLinked(`/journal/${story.slug}`, { kind: 'story', ref: String(id) }),
    whereStoryChosen(story.slug),
    shopState(),
    readDocument('journal.index'),
  ])
  const linkedFrom = [...linked, ...chosen]
  return { story, history, context, products, stories, linkedFrom, state, kinds: journal.published.kinds, journalShown: journal.published.shown }
}

/** A new story's starting words: today's date and the first kind of the list. */
export function blankStory(today: string, category: string): StoryDocument {
  return {
    title: '',
    description: '',
    standfirst: '',
    category,
    side: 'both',
    author: '',
    date: today,
    hero: { src: '', alt: '' },
    blocks: [{ type: 'p', text: '' }],
    productSlugs: [],
  } as unknown as StoryDocument
}

/** What the "Add a story" editor reads. */
export async function loadNewStoryEditor(): Promise<WrittenEditorBase & Pick<StoryEditorData, 'stories' | 'kinds'>> {
  const [context, stories, state, journal] = await Promise.all([editorContext(), journalStoryOptions(), shopState(), readDocument('journal.index')])
  return { context, products: {}, stories, state, kinds: journal.published.kinds }
}

export type { ContentSection }

/** The title a page or story has now, for its editor's browser tab; null without one, or for someone not signed in. */
export async function editorTitle(kind: 'page' | 'story', id: string): Promise<string | null> {
  const number = rowIdIn(id)
  if (number === null || !(await authorizeStaff('content.view')).ok) return null
  const [row, facts] = await Promise.all([kind === 'page' ? pageRow(number) : storyRow(number), currentFacts()])
  return row ? readableTitle(row.draft, facts) || readableTitle(row.published, facts) || null : null
}
