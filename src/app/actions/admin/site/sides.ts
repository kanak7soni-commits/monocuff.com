'use server'

import { refresh } from 'next/cache'
import { z } from 'zod'
import { refused, type AdminResult } from '@/lib/admin-result'
import { changedNotice, previewHref, sidesFailure, turnOffWords, turnOnWords, type DialogWords } from '@/lib/admin-sides'
import type { ShopState } from '@/lib/sides'
import { authorizeStaff } from '@/server/admin/session'
import { NOTE_MAX, setSideOpen, sideImpact, worthReadingFor } from '@/server/admin/site/sides'
import { RELOAD, versionField } from './shared'

/*
 * Catalogue, Women and Men (spec/SIDES.md §18.1, §20). Only the owner turns a side on or off
 * (settings.edit, checked here and again by the server function); every role reads the screen.
 */

const sideField = z.enum(['women', 'men'])

/**
 * The dialog's words with the numbers as they are now (§20.3, §20.4): read when the owner opens
 * "Turn off Men?" or "Turn on Men?", so they are never a page load old.
 */
export async function sideDialogAction(side: unknown, open: unknown): Promise<{ ok: true; words: DialogWords } | { ok: false; message: string }> {
  const parsed = sideField.safeParse(side)
  if (!parsed.success || typeof open !== 'boolean') return refused(RELOAD)
  const access = await authorizeStaff('settings.edit')
  if (!access.ok) return refused(access.message)
  const impact = await sideImpact(parsed.data)
  if (open) return { ok: true, words: turnOnWords(impact, previewHref(parsed.data, true)) }
  const worth = await worthReadingFor(parsed.data)
  return { ok: true, words: turnOffWords(impact, worth, previewHref(parsed.data, false)) }
}

/**
 * Turns a side on or off: `side` (women | men), `open` (on | off), the `version` the screen was
 * opened at, and an optional `note` for the history. The result carries the new `state` and the
 * numbers kept in the audit entry; the message is the notice the screen shows (§20.5).
 */
export async function turnSideAction(_previous: unknown, form: FormData): Promise<AdminResult<{ state?: ShopState; counts?: Record<string, number> }>> {
  const side = sideField.safeParse(form.get('side'))
  const open = z.enum(['on', 'off']).safeParse(form.get('open'))
  const version = versionField.safeParse(form.get('version'))
  if (!side.success || !open.success || !version.success) return refused(RELOAD)
  const note = form.get('note')
  if (typeof note === 'string' && note.trim().length > NOTE_MAX) return { ok: false, message: 'Keep the note shorter.', fieldErrors: { note: `Keep the note to ${NOTE_MAX} characters.` } }
  const access = await authorizeStaff('settings.edit')
  if (!access.ok) return refused(access.message)
  try {
    const result = await setSideOpen(access.staff, { side: side.data, open: open.data === 'on', version: version.data, note: typeof note === 'string' ? note : null })
    if (!result.ok) return result
    refresh()
    return { ok: true, message: changedNotice(side.data, open.data === 'on'), state: result.state, counts: result.counts }
  } catch (error) {
    console.error('[sides] the change could not be saved', error)
    return refused(sidesFailure(side.data, open.data === 'on'))
  }
}
