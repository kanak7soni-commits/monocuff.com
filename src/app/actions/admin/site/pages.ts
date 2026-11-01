'use server'

import { z } from 'zod'
import { refused } from '@/lib/admin-result'
import { authorizeStaff } from '@/server/admin/session'
import type { SiteResult } from '@/server/admin/site/engine'
import { createPage, discardPageDraft, publishPage, readPage, removePage, restorePage, savePage, unpublishPage } from '@/server/admin/site/pages'
import { done, idField, RELOAD, versionField, wantsPublish } from './shared'

/*
 * The Server Actions of Site, Pages (src/server/site/README.md): every one checks content.edit here
 * and the engine (src/server/admin/site/pages.ts) checks it again, writes in one transaction with an
 * audit entry and a version kept, and expires the shop's cache and the proxy's addresses.
 */

export type PageActionResult = SiteResult<{ id?: number; href?: string; value?: unknown }>

function parseValue(form: FormData): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(String(form.get('value') ?? '')) }
  } catch {
    return { ok: false }
  }
}

/**
 * Saves the page editor's form: `value` is the page's words as JSON, `intent` = draft (kept as the
 * draft) or publish (on the shop at once). Without `id`, adds a page to `section` at `slug` as a
 * draft (and publishes it straight away with intent = publish); the result carries its id so the
 * editor can move to the page's own address.
 */
export async function savePageAction(_previous: unknown, form: FormData): Promise<PageActionResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const parsed = parseValue(form)
  if (!parsed.ok) return refused('The form did not arrive whole. Please try again.')
  const publish = wantsPublish(form)
  const rawId = form.get('id')

  if (!rawId) {
    const created = await createPage(access.staff, { section: String(form.get('section') ?? ''), slug: String(form.get('slug') ?? ''), document: parsed.value })
    if (!created.ok || !publish) return done(created)
    const published = await publishPage(access.staff, created.id, created.version)
    // Added either way, so the editor moves to it; say so when publishing it did not follow.
    return done(
      published.ok
        ? { ...published, id: created.id, href: created.href, message: `${created.href} is added and on the shop now.` }
        : { ...created, message: `The page is added as a draft, but it is not on the shop yet: ${published.message}` },
    )
  }

  const id = idField.safeParse(rawId)
  const at = versionField.safeParse(form.get('version'))
  if (!id.success || !at.success) return refused(RELOAD)
  return done(await savePage(access.staff, id.data, parsed.value, at.data, { publish }))
}

const ids = z.object({ id: idField, version: versionField })

function idsOf(form: FormData) {
  return ids.safeParse({ id: form.get('id'), version: form.get('version') })
}

/** Publishes the page's waiting draft as it was saved. */
export async function publishPageAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const parsed = idsOf(form)
  if (!parsed.success) return refused(RELOAD)
  return done(await publishPage(access.staff, parsed.data.id, parsed.data.version))
}

/** Sets the page's draft aside: the shop is unchanged and the draft stays in the history. */
export async function discardPageDraftAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const parsed = idsOf(form)
  if (!parsed.success) return refused(RELOAD)
  return done(await discardPageDraft(access.staff, parsed.data.id, parsed.data.version))
}

/** Takes the page off the shop (its address answers 404 at once); its words are kept as a draft. */
export async function unpublishPageAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const parsed = idsOf(form)
  if (!parsed.success) return refused(RELOAD)
  return done(await unpublishPage(access.staff, parsed.data.id, parsed.data.version))
}

/** Removes the page (refused for the fixed pages and while anything links to it, saying where). */
export async function removePageAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const parsed = idsOf(form)
  if (!parsed.success) return refused(RELOAD)
  return done(await removePage(access.staff, parsed.data.id, parsed.data.version))
}

/** Restores a kept version (`revision`) as the page's draft; the result carries the restored words for the editor. */
export async function restorePageAction(_previous: unknown, form: FormData): Promise<PageActionResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const parsed = idsOf(form)
  const revision = idField.safeParse(form.get('revision'))
  if (!parsed.success || !revision.success) return refused(RELOAD)
  const result = await restorePage(access.staff, parsed.data.id, revision.data, parsed.data.version)
  if (!result.ok) return result
  const page = await readPage(parsed.data.id)
  return done({ ...result, value: page?.value })
}
