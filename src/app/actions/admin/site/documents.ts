'use server'

import { refused } from '@/lib/admin-result'
import { DOCUMENTS } from '@/lib/site/documents'
import { discardDocumentDraft, publishDocument, restoreDocument, saveDocument, unscheduleDocument } from '@/server/admin/site/documents'
import type { SiteResult } from '@/server/admin/site/engine'
import { authorizeStaff } from '@/server/admin/session'
import { documentKeyField, done, idField, publicationOf, RELOAD, versionField } from './shared'

/*
 * The generic Server Actions for site documents (src/lib/site/documents.ts), for any editor:
 * every one takes `key` and `version` (the version the form was opened at) and checks the
 * document's own permission here (content.edit, settings.policies for the Shop status, Policies and
 * Delivery screens, or settings.edit for the owner's other settings); the server function checks it
 * again. See src/server/site/README.md.
 */

/**
 * Saves a document sent whole as JSON in `value`: `intent` = publish (or a document without
 * drafts) puts it on the shop, `intent` = draft keeps it as the draft, `intent` = schedule puts it on the
 * shop at `publishAt`. Problems come back by the
 * document's field paths ("headline.text", "lookRows.0.title"), with house-style `notes`.
 */
export async function saveDocumentAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const key = documentKeyField.safeParse(form.get('key'))
  const at = versionField.safeParse(form.get('version'))
  if (!key.success || !at.success) return refused(RELOAD)
  const access = await authorizeStaff(DOCUMENTS[key.data].edit)
  if (!access.ok) return refused(access.message)
  let value: unknown
  try {
    value = JSON.parse(String(form.get('value') ?? ''))
  } catch {
    return refused('The form was not submitted completely. Please try again.')
  }
  const asked = publicationOf(form)
  if (!asked.ok) return asked
  return done(await saveDocument(access.staff, key.data, value, at.data, asked.publication))
}

/** Takes back the time a document's draft was to go on the shop. */
export async function unscheduleDocumentAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const key = documentKeyField.safeParse(form.get('key'))
  const at = versionField.safeParse(form.get('version'))
  if (!key.success || !at.success) return refused(RELOAD)
  const access = await authorizeStaff(DOCUMENTS[key.data].edit)
  if (!access.ok) return refused(access.message)
  return done(await unscheduleDocument(access.staff, key.data, at.data))
}

/** Publishes a document's waiting draft as it was saved. */
export async function publishDocumentAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const key = documentKeyField.safeParse(form.get('key'))
  const at = versionField.safeParse(form.get('version'))
  if (!key.success || !at.success) return refused(RELOAD)
  const access = await authorizeStaff(DOCUMENTS[key.data].edit)
  if (!access.ok) return refused(access.message)
  return done(await publishDocument(access.staff, key.data, at.data))
}

/** Sets a document's waiting draft aside; the shop is unchanged and the draft stays in the history. */
export async function discardDocumentDraftAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const key = documentKeyField.safeParse(form.get('key'))
  const at = versionField.safeParse(form.get('version'))
  if (!key.success || !at.success) return refused(RELOAD)
  const access = await authorizeStaff(DOCUMENTS[key.data].edit)
  if (!access.ok) return refused(access.message)
  return done(await discardDocumentDraft(access.staff, key.data, at.data))
}

/** Restores a kept version (`revision`) of a document as a new version. */
export async function restoreDocumentAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const key = documentKeyField.safeParse(form.get('key'))
  const at = versionField.safeParse(form.get('version'))
  const revision = idField.safeParse(form.get('revision'))
  if (!key.success || !at.success || !revision.success) return refused(RELOAD)
  const access = await authorizeStaff(DOCUMENTS[key.data].edit)
  if (!access.ok) return refused(access.message)
  return done(await restoreDocument(access.staff, key.data, revision.data, at.data))
}
