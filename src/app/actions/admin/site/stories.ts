'use server'

import { refused } from '@/lib/admin-result'
import { authorizeStaff } from '@/server/admin/session'
import type { SiteResult } from '@/server/admin/site/engine'
import { createStory, discardStoryDraft, duplicateStory, publishStory, readStory, removeStory, restoreStory, saveStory, unpublishStory, unscheduleStory } from '@/server/admin/site/stories'
import { lostAnswer } from '@/server/once'
import { done, idAndVersion, idField, publicationOf, RELOAD, versionIn } from './shared'

/*
 * The Server Actions of Site, Journal's stories (the journal's own page words use the documents'
 * actions with key journal.index). Each checks content.edit here; the engine
 * (src/server/admin/site/stories.ts) checks it again, keeps a version, writes the audit entry and
 * expires the shop's cache and the proxy's addresses.
 */

export type StoryActionResult = SiteResult<{ id?: number; slug?: string; value?: unknown }>

/**
 * Saves the story editor's form: `value` is the story as JSON, `intent` = draft, publish or schedule (at `publishAt`).
 * Without `id`, adds a story at /journal/<slug> as a draft (published straight away with intent =
 * publish); the result carries its id so the editor can move to the story's own address.
 */
export async function saveStoryAction(_previous: unknown, form: FormData): Promise<StoryActionResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  let value: unknown
  try {
    value = JSON.parse(String(form.get('value') ?? ''))
  } catch {
    return refused('The form was not submitted completely. Please try again.')
  }
  const asked = publicationOf(form)
  if (!asked.ok) return asked
  const { publication } = asked
  // The form has added its story, and only the answer was lost: what has been typed since is saved to that story.
  const added = form.get('id') ? null : ((await lostAnswer(form)) as { id?: number; slug?: string } | null)
  const rawId = form.get('id') || added?.id

  if (!rawId) {
    return done(form, async (): Promise<StoryActionResult> => {
      const created = await createStory(access.staff, { slug: String(form.get('slug') ?? ''), document: value, publication })
      if (!created.ok || (!publication.publish && !publication.at)) return created
      const published = publication.at
        ? await saveStory(access.staff, created.id, value, created.version, publication)
        : await publishStory(access.staff, created.id, created.version)
      return published.ok
        ? { ...published, id: created.id, slug: created.slug, message: publication.at ? published.message : 'Story added and published.' }
        : { ...created, message: `The story was saved as a draft but could not be published. ${published.message}` }
    })
  }

  const id = idField.safeParse(rawId)
  const at = await versionIn(form)
  if (!id.success || !at.success) return refused(RELOAD)
  return done(form, async (): Promise<StoryActionResult> => {
    const saved = await saveStory(access.staff, id.data, value, at.data, publication)
    return saved.ok && added ? { ...saved, id: id.data, slug: added.slug } : saved
  })
}

/** Sets the story's draft aside: the journal is unchanged and the draft stays in the history. */
export async function discardStoryDraftAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const at = await idAndVersion(form)
  if (!at) return refused(RELOAD)
  return done(form, () => discardStoryDraft(access.staff, at.id, at.version))
}

/** Takes back the time the story was to go on the shop; its draft stays. */
export async function unscheduleStoryAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const at = await idAndVersion(form)
  if (!at) return refused(RELOAD)
  return done(form, () => unscheduleStory(access.staff, at.id, at.version))
}

/** Takes the story off the journal (its address answers 404 at once); its words are kept as a draft. */
export async function unpublishStoryAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const at = await idAndVersion(form)
  if (!at) return refused(RELOAD)
  return done(form, () => unpublishStory(access.staff, at.id, at.version))
}

/** Removes the story (refused while anything links to it or offers it, saying where). */
export async function removeStoryAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const at = await idAndVersion(form)
  if (!at) return refused(RELOAD)
  return done(form, () => removeStory(access.staff, at.id, at.version))
}

/** Restores a kept version (`revision`) as the story's draft; the result carries the restored words. */
export async function restoreStoryAction(_previous: unknown, form: FormData): Promise<StoryActionResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const at = await idAndVersion(form)
  const revision = idField.safeParse(form.get('revision'))
  if (!at || !revision.success) return refused(RELOAD)
  return done(form, async (): Promise<StoryActionResult> => {
    const result = await restoreStory(access.staff, at.id, revision.data, at.version)
    return result.ok ? { ...result, value: (await readStory(at.id))?.value } : result
  })
}

/** Adds a copy of the story as a draft, at an address of its own. */
export async function duplicateStoryAction(_previous: unknown, form: FormData): Promise<StoryActionResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const id = idField.safeParse(form.get('id'))
  if (!id.success) return refused(RELOAD)
  return done(form, () => duplicateStory(access.staff, id.data, form))
}
