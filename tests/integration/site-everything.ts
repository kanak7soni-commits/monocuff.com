import { DOCUMENT_KEYS } from '@/lib/site/documents'
import { readDocument, saveDocument } from '@/server/admin/site/documents'
import type { Actor } from '@/server/admin/site/engine'
import { listOfficePages, readPage, savePage } from '@/server/admin/site/pages'
import { listOfficeStories, readStory, saveStory } from '@/server/admin/site/stories'

/**
 * Publishes every document, page and story as it stands, as an owner who changed one word of each would,
 * and answers what was refused: nothing, if no one has to put right what they did not touch. Pages and
 * stories in `left` are passed over.
 */
export async function publishEverything(actor: Actor, left: readonly string[] = []): Promise<string[]> {
  const refused: string[] = []
  const report = (what: string, result: { ok: boolean; message?: string; fieldErrors?: Record<string, string> }) => {
    if (!result.ok) refused.push(`${what}: ${JSON.stringify(result.fieldErrors ?? result.message)}`)
  }
  // The sides are pinned: the shop sells men's clothing only (STITCHFORD.md §3).
  for (const key of DOCUMENT_KEYS.filter((key) => key !== 'settings.sides')) {
    const { value, info } = await readDocument(key)
    report(key, await saveDocument(actor, key, value, info.version, { publish: true }))
  }
  for (const { id, href } of (await listOfficePages()).filter((page) => !left.includes(page.href))) {
    const page = (await readPage(id))!
    report(href, await savePage(actor, id, page.value, page.info.version, { publish: true }))
  }
  for (const { id, slug } of (await listOfficeStories()).filter((story) => !left.includes(story.slug))) {
    const story = (await readStory(id))!
    report(`/journal/${slug}`, await saveStory(actor, id, story.value, story.info.version, { publish: true }))
  }
  return refused
}
