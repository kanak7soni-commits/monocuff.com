import 'server-only'

import { randomUUID } from 'node:crypto'
import { desc, eq } from 'drizzle-orm'
import { refused, type AdminResult } from '@/lib/admin-result'
import { MEDIA_TAG } from '@/lib/site/documents'
import { builtInPhotos, matchesSearch, mediaKey, type LibraryPhoto, type MediaDetails } from '@/lib/site/media'
import { stringsIn } from '@/lib/site/checks'
import { db } from '../../db/client'
import { media, siteDocuments, contentPages, journalStories } from '../../db/schema'
import { fileStorage } from '../../storage'
import { recordAction } from '../audit'
import { processPhotograph } from '../images'
import { can } from '../permissions'
import { refusalFor } from '../session'
import { expireSiteContent } from '../shop-cache'
import { staffNames, type Actor } from './engine'
import { photographUsage, placesSentence, type Place } from './usage'

/*
 * The photographs library (Site, Photographs; CONTENT.md, Photographs): the built-in photographs
 * (src/data/images.json, read only) and those uploaded in the office (`media`). Uploads are made
 * a 2,000 px-wide JPEG by `processPhotograph` (as product photographs are) and stored through
 * src/server/storage. A photograph in use (in any document, page or story, published or in a draft)
 * cannot be removed; removing one keeps its file, so an older version that used it can still be
 * restored. Uploading, changing and removing need content.edit; reading needs content.view.
 */

export interface LibraryEntry extends LibraryPhoto {
  /** Where it is used, published or in a draft. */
  usedIn: Place[]
  createdAt: Date | null
  uploadedBy: string | null
}

/** Descriptions already written for each photograph in the site's content (the first one found), offered as a start when it is chosen. */
async function describedAlts(): Promise<Map<string, string>> {
  const [documents, pages, stories] = await Promise.all([
    db.select({ v: siteDocuments.published }).from(siteDocuments),
    db.select({ v: contentPages.published }).from(contentPages),
    db.select({ v: journalStories.published }).from(journalStories),
  ])
  const alts = new Map<string, string>()
  for (const { v } of [...documents, ...pages, ...stories]) {
    const strings = stringsIn(v)
    for (const { path, text } of strings) {
      if (!path.endsWith('.src') && path !== 'src') continue
      const alt = strings.find((s) => s.path === `${path.slice(0, -3)}alt`)?.text
      if (alt && !alts.has(text)) alts.set(text, alt)
    }
  }
  return alts
}

/** The library: uploaded photographs (newest first), then the built-in ones; `q` searches names, descriptions and credits. */
export async function listLibrary({ q = '', kind = 'all' }: { q?: string; kind?: 'all' | 'uploaded' | 'built-in' } = {}): Promise<LibraryEntry[]> {
  const [rows, usage, alts] = await Promise.all([
    db
      .select({ id: media.id, src: media.url, width: media.width, height: media.height, name: media.name, alt: media.alt, credit: media.credit, createdAt: media.createdAt, uploadedBy: media.uploadedBy })
      .from(media)
      .orderBy(desc(media.createdAt), desc(media.id)),
    photographUsage(),
    describedAlts(),
  ])
  const names = await staffNamesFor(rows.map((r) => r.uploadedBy))
  const uploaded: LibraryEntry[] = rows.map((r) => ({
    kind: 'uploaded',
    id: r.id,
    src: r.src,
    width: r.width,
    height: r.height,
    name: r.name,
    alt: r.alt,
    credit: r.credit,
    usedIn: usage.get(r.src) ?? [],
    createdAt: r.createdAt,
    uploadedBy: r.uploadedBy ? (names.get(r.uploadedBy) ?? null) : null,
  }))
  const builtIn: LibraryEntry[] = builtInPhotos(alts).map((p) => ({ ...p, usedIn: usage.get(p.src) ?? [], createdAt: null, uploadedBy: null }))
  const all = kind === 'uploaded' ? uploaded : kind === 'built-in' ? builtIn : [...uploaded, ...builtIn]
  return all.filter((p) => matchesSearch(p, q))
}

const staffNamesFor = (ids: (string | null)[]) => staffNames(ids)

/** One uploaded photograph with where it is used, or null. */
export async function getUploadedPhotograph(id: number): Promise<LibraryEntry | null> {
  const [row] = await db.select().from(media).where(eq(media.id, id))
  if (!row) return null
  const [usage, names] = await Promise.all([photographUsage(), staffNamesFor([row.uploadedBy])])
  return {
    kind: 'uploaded',
    id: row.id,
    src: row.url,
    width: row.width,
    height: row.height,
    name: row.name,
    alt: row.alt,
    credit: row.credit,
    usedIn: usage.get(row.url) ?? [],
    createdAt: row.createdAt,
    uploadedBy: row.uploadedBy ? (names.get(row.uploadedBy) ?? null) : null,
  }
}

/** One built-in photograph with where it is used, or null. */
export async function getBuiltInPhotograph(src: string): Promise<LibraryEntry | null> {
  const [usage, alts] = await Promise.all([photographUsage(), describedAlts()])
  const photo = builtInPhotos(alts).find((p) => p.src === src)
  return photo ? { ...photo, usedIn: usage.get(src) ?? [], createdAt: null, uploadedBy: null } : null
}

export type UploadResult = AdminResult<{ photo: LibraryPhoto }>

/** Uploads a photograph to the library: checked, made 2,000 px wide, stored, recorded. Needs content.edit. */
export async function uploadPhotograph(actor: Actor, bytes: Uint8Array, details: MediaDetails): Promise<UploadResult> {
  if (!can(actor.role, 'content.edit')) return refused(refusalFor('content.edit'))
  const processed = await processPhotograph(bytes)
  if (!processed.ok) return { ok: false, message: processed.message, fieldErrors: { file: processed.message } }
  const key = mediaKey(randomUUID())
  const { url } = await fileStorage().put(key, processed.photo.data, 'image/jpeg')
  try {
    const photo = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(media)
        .values({ key, url, width: processed.photo.width, height: processed.photo.height, bytes: processed.photo.data.byteLength, name: details.name, alt: details.alt, credit: details.credit, uploadedBy: actor.id })
        .returning()
      await recordAction(tx, actor, 'media.uploaded', 'media', row!.id, { name: details.name, src: url })
      return row!
    })
    expireSiteContent([MEDIA_TAG])
    return {
      ok: true,
      message: `${details.name} is in the library.`,
      photo: { kind: 'uploaded', id: photo.id, src: photo.url, width: photo.width, height: photo.height, name: photo.name, alt: photo.alt, credit: photo.credit },
    }
  } catch (error) {
    // Nothing points at the file unless it is recorded: take it away again.
    await fileStorage()
      .remove(key)
      .catch(() => {})
    throw error
  }
}

/** Changes an uploaded photograph's name, suggested description or credit (each use keeps its own description). */
export async function updatePhotograph(actor: Actor, id: number, details: MediaDetails): Promise<AdminResult> {
  if (!can(actor.role, 'content.edit')) return refused(refusalFor('content.edit'))
  const result = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(media).where(eq(media.id, id)).for('update')
    if (!row) return refused('We could not find that photograph. It may have been removed: go back to Photographs.')
    await tx.update(media).set({ name: details.name, alt: details.alt, credit: details.credit, updatedAt: new Date() }).where(eq(media.id, id))
    await recordAction(tx, actor, 'media.changed', 'media', id, {
      ...(row.name !== details.name ? { name: { from: row.name, to: details.name } } : {}),
      ...(row.alt !== details.alt ? { alt: true } : {}),
      ...(row.credit !== details.credit ? { credit: { from: row.credit, to: details.credit } } : {}),
    })
    return { ok: true as const, message: 'The photograph’s details are saved.' }
  })
  if (result.ok) expireSiteContent([MEDIA_TAG])
  return result
}

/**
 * Removes an uploaded photograph from the library, refused while it is used anywhere (the refusal
 * says where). The file is kept, so an older version that used it can still be restored, and a use
 * saved by someone else at the same moment still shows (its size is kept with it).
 */
export async function removePhotograph(actor: Actor, id: number): Promise<AdminResult> {
  if (!can(actor.role, 'content.edit')) return refused(refusalFor('content.edit'))
  const [row] = await db.select().from(media).where(eq(media.id, id))
  if (!row) return refused('We could not find that photograph. It may have been removed already.')
  const usedIn = (await photographUsage()).get(row.url) ?? []
  if (usedIn.length) return refused(`${row.name} is used in ${placesSentence(usedIn)}. Choose another photograph there first.`)
  const result = await db.transaction(async (tx) => {
    const deleted = await tx.delete(media).where(eq(media.id, id)).returning({ id: media.id })
    if (!deleted.length) return refused('We could not find that photograph. It may have been removed already.')
    await recordAction(tx, actor, 'media.removed', 'media', id, { name: row.name, src: row.url })
    return { ok: true as const, message: `${row.name} is removed from the library.` }
  })
  if (result.ok) expireSiteContent([MEDIA_TAG])
  return result
}
