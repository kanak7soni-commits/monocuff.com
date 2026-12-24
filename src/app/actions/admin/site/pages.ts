'use server'

import { z } from 'zod'
import { refused } from '@/lib/admin-result'
import { istDay } from '@/lib/dates'
import { authorizeStaff } from '@/server/admin/session'
import type { SiteResult } from '@/server/admin/site/engine'
import { linkPageInMenus } from '@/server/admin/site/menu-links'
import { createPage, discardPageDraft, duplicatePage, publishPage, readPage, removePage, restorePage, savePage, unpublishPage, unschedulePage } from '@/server/admin/site/pages'
import { lostAnswer } from '@/server/once'
import { done, idAndVersion, idField, publicationOf, RELOAD, versionIn } from './shared'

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
  // The form has added its page, and only the answer was lost: what has been typed since is saved to that page.
  const added = form.get('id') ? null : ((await lostAnswer(form)) as { id?: number; href?: string } | null)
  const rawId = form.get('id') || added?.id

  if (!rawId) {
    return done(form, async (): Promise<PageActionResult> => {
      const created = await createPage(access.staff, { section: String(form.get('section') ?? ''), slug: String(form.get('slug') ?? ''), document: value, publication })
      if (!created.ok || (!publication.publish && !publication.at)) return created
      const published = publication.at
        ? await savePage(access.staff, created.id, value, created.version, publication)
        : await publishPage(access.staff, created.id, created.version)
      // Added either way, so the editor moves to it; say so when publishing it did not follow.
      return published.ok
        ? { ...published, id: created.id, href: created.href, message: publication.at ? published.message : `Page ${created.href} added and published.` }
        : { ...created, message: `The page was saved as a draft but could not be published. ${published.message}` }
    })
  }

  const id = idField.safeParse(rawId)
  const at = await versionIn(form)
  if (!id.success || !at.success) return refused(RELOAD)
  return done(form, async (): Promise<PageActionResult> => {
    const saved = await savePage(access.staff, id.data, value, at.data, publication)
    return saved.ok ? { ...saved, ...(dated ? { value: dated } : {}), ...(added ? { id: id.data, href: added.href } : {}) } : saved
  })
}

/** Sets the page's draft aside: the shop is unchanged and the draft stays in the history. */
export async function discardPageDraftAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const at = await idAndVersion(form)
  if (!at) return refused(RELOAD)
  return done(form, () => discardPageDraft(access.staff, at.id, at.version))
}

/** Takes back the time the page was to go on the shop; its draft stays. */
export async function unschedulePageAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const at = await idAndVersion(form)
  if (!at) return refused(RELOAD)
  return done(form, () => unschedulePage(access.staff, at.id, at.version))
}

/** Takes the page off the shop (its address answers 404 at once); its words are kept as a draft. */
export async function unpublishPageAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const at = await idAndVersion(form)
  if (!at) return refused(RELOAD)
  return done(form, () => unpublishPage(access.staff, at.id, at.version))
}

/** Removes the page (refused for the fixed pages and while anything links to it, saying where). */
export async function removePageAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const at = await idAndVersion(form)
  if (!at) return refused(RELOAD)
  return done(form, () => removePage(access.staff, at.id, at.version))
}

/** Adds a link to the published page in the menu or the footer (`place`), under its title. */
export async function linkPageAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const parsed = z.object({ id: idField, place: z.enum(['menu', 'footer']) }).safeParse({ id: form.get('id'), place: form.get('place') })
  if (!parsed.success) return refused(RELOAD)
  return done(form, () => linkPageInMenus(access.staff, parsed.data.id, parsed.data.place))
}

/** Restores a kept version (`revision`) as the page's draft; the result carries the restored words for the editor. */
export async function restorePageAction(_previous: unknown, form: FormData): Promise<PageActionResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const at = await idAndVersion(form)
  const revision = idField.safeParse(form.get('revision'))
  if (!at || !revision.success) return refused(RELOAD)
  return done(form, async (): Promise<PageActionResult> => {
    const result = await restorePage(access.staff, at.id, revision.data, at.version)
    return result.ok ? { ...result, value: (await readPage(at.id))?.value } : result
  })
}

/** Adds a copy of the page as a draft, at an address of its own. */
export async function duplicatePageAction(_previous: unknown, form: FormData): Promise<PageActionResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const id = idField.safeParse(form.get('id'))
  if (!id.success) return refused(RELOAD)
  return done(form, () => duplicatePage(access.staff, id.data, form))
}
