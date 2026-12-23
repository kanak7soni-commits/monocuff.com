'use server'

import { z } from 'zod'
import { refused } from '@/lib/admin-result'
import { istDay } from '@/lib/dates'
import { authorizeStaff } from '@/server/admin/session'
import type { SiteResult } from '@/server/admin/site/engine'
import { linkPageInMenus } from '@/server/admin/site/menu-links'
import { createPage, discardPageDraft, duplicatePage, publishPage, readPage, removePage, restorePage, savePage, unpublishPage, unschedulePage } from '@/server/admin/site/pages'
import { done, idField, publicationOf, RELOAD, versionField } from './shared'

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
 * draft), publish (on the shop at once) or schedule (on the shop at `publishAt`). Without `id`, adds a page to `section` at `slug` as a
 * draft (and publishes it straight away with intent = publish); the result carries its id so the
 * editor can move to the page's own address. `dateToday` = on sets Last updated to the day it is
 * published; the result then carries the words as saved, as it does when the engine moved the date.
 */
export async function savePageAction(_previous: unknown, form: FormData): Promise<PageActionResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const parsed = parseValue(form)
  if (!parsed.ok) return refused('The form was not submitted completely. Please try again.')
  const asked = publicationOf(form)
  if (!asked.ok) return asked
  const { publication } = asked
  // "Set Last updated to today": the day it is published, today or the day it is scheduled for.
  const dated = form.get('dateToday') === 'on' && (publication.publish || publication.at) ? { ...(parsed.value as Record<string, unknown>), updated: istDay(publication.at ?? new Date()) } : null
  const value = dated ?? parsed.value
  const rawId = form.get('id')

  if (!rawId) {
    const created = await createPage(access.staff, { section: String(form.get('section') ?? ''), slug: String(form.get('slug') ?? ''), document: value, publication })
    if (!created.ok || (!publication.publish && !publication.at)) return done(created)
    const published = publication.at
      ? await savePage(access.staff, created.id, value, created.version, publication)
      : await publishPage(access.staff, created.id, created.version)
    // Added either way, so the editor moves to it; say so when publishing it did not follow.
    return done(
      published.ok
        ? { ...published, id: created.id, href: created.href, message: publication.at ? published.message : `Page ${created.href} added and published.` }
        : { ...created, message: `The page was saved as a draft but could not be published. ${published.message}` },
    )
  }

  const id = idField.safeParse(rawId)
  const at = versionField.safeParse(form.get('version'))
  if (!id.success || !at.success) return refused(RELOAD)
  const saved = await savePage(access.staff, id.data, value, at.data, publication)
  return done(saved.ok && dated ? { ...saved, value: dated } : saved)
}

const ids = z.object({ id: idField, version: versionField })

function idsOf(form: FormData) {
  return ids.safeParse({ id: form.get('id'), version: form.get('version') })
}

/** Sets the page's draft aside: the shop is unchanged and the draft stays in the history. */
export async function discardPageDraftAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const parsed = idsOf(form)
  if (!parsed.success) return refused(RELOAD)
  return done(await discardPageDraft(access.staff, parsed.data.id, parsed.data.version))
}

/** Takes back the time the page was to go on the shop; its draft stays. */
export async function unschedulePageAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const parsed = idsOf(form)
  if (!parsed.success) return refused(RELOAD)
  return done(await unschedulePage(access.staff, parsed.data.id, parsed.data.version))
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

/** Adds a link to the published page in the menu or the footer (`place`), under its title. */
export async function linkPageAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const parsed = z.object({ id: idField, place: z.enum(['menu', 'footer']) }).safeParse({ id: form.get('id'), place: form.get('place') })
  if (!parsed.success) return refused(RELOAD)
  return done(await linkPageInMenus(access.staff, parsed.data.id, parsed.data.place))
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

/** Adds a copy of the page as a draft, at an address of its own. */
export async function duplicatePageAction(_previous: unknown, form: FormData): Promise<PageActionResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const id = idField.safeParse(form.get('id'))
  if (!id.success) return refused(RELOAD)
  return done(await duplicatePage(access.staff, id.data))
}
