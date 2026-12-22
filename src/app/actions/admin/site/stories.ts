'use server'

import { z } from 'zod'
import { refused } from '@/lib/admin-result'
import { authorizeStaff } from '@/server/admin/session'
import type { SiteResult } from '@/server/admin/site/engine'
import { createStory, discardStoryDraft, duplicateStory, publishStory, readStory, removeStory, restoreStory, saveStory, unpublishStory, unscheduleStory } from '@/server/admin/site/stories'
import { done, idField, publicationOf, RELOAD, versionField } from './shared'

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
  const rawId = form.get('id')

  if (!rawId) {
    const created = await createStory(access.staff, { slug: String(form.get('slug') ?? ''), document: value, publication })
    if (!created.ok || (!publication.publish && !publication.at)) return done(created)
    const published = publication.at
      ? await saveStory(access.staff, created.id, value, created.version, publication)
      : await publishStory(access.staff, created.id, created.version)
    return done(
      published.ok
        ? { ...published, id: created.id, slug: created.slug, message: publication.at ? published.message : 'Story added and published.' }
        : { ...created, message: `The story was saved as a draft but could not be published. ${published.message}` },
    )
  }

  const id = idField.safeParse(rawId)
  const at = versionField.safeParse(form.get('version'))
  if (!id.success || !at.success) return refused(RELOAD)
  return done(await saveStory(access.staff, id.data, value, at.data, publication))
}

const ids = z.object({ id: idField, version: versionField })
const idsOf = (form: FormData) => ids.safeParse({ id: form.get('id'), version: form.get('version') })

/** Sets the story's draft aside: the journal is unchanged and the draft stays in the history. */
export async function discardStoryDraftAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const parsed = idsOf(form)
  if (!parsed.success) return refused(RELOAD)
  return done(await discardStoryDraft(access.staff, parsed.data.id, parsed.data.version))
}

/** Takes back the time the story was to go on the shop; its draft stays. */
export async function unscheduleStoryAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const parsed = idsOf(form)
  if (!parsed.success) return refused(RELOAD)
  return done(await unscheduleStory(access.staff, parsed.data.id, parsed.data.version))
}

/** Takes the story off the journal (its address answers 404 at once); its words are kept as a draft. */
export async function unpublishStoryAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const parsed = idsOf(form)
  if (!parsed.success) return refused(RELOAD)
  return done(await unpublishStory(access.staff, parsed.data.id, parsed.data.version))
}

/** Removes the story (refused while anything links to it or offers it, saying where). */
export async function removeStoryAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const parsed = idsOf(form)
  if (!parsed.success) return refused(RELOAD)
  return done(await removeStory(access.staff, parsed.data.id, parsed.data.version))
}

/** Restores a kept version (`revision`) as the story's draft; the result carries the restored words. */
export async function restoreStoryAction(_previous: unknown, form: FormData): Promise<StoryActionResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const parsed = idsOf(form)
  const revision = idField.safeParse(form.get('revision'))
  if (!parsed.success || !revision.success) return refused(RELOAD)
  const result = await restoreStory(access.staff, parsed.data.id, revision.data, parsed.data.version)
  if (!result.ok) return result
  const story = await readStory(parsed.data.id)
  return done({ ...result, value: story?.value })
}

/** Adds a copy of the story as a draft, at an address of its own. */
export async function duplicateStoryAction(_previous: unknown, form: FormData): Promise<StoryActionResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const id = idField.safeParse(form.get('id'))
  if (!id.success) return refused(RELOAD)
  return done(await duplicateStory(access.staff, id.data))
}
