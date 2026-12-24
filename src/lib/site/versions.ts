/**
 * How the office describes versions in words (CONTENT.md, Safe editing): who saved what and when,
 * whether a draft is waiting, and the refusal when someone else saved first. Pure: pass `now`.
 *
 *   draftLine(…)     "Draft saved at 3:40 pm by Arjun Shah, not yet published.", or "Scheduled by Arjun
 *                    Shah to be published on Thursday 29 October at 10 am."
 *   changedLine(…)   "Last changed today at 3:40 pm by Priya Nair."
 *   conflictMessage  "Priya Nair saved this at 3:40 pm. Open the latest version to see their changes.", or
 *                    "You saved this at 3:40 pm. …" when it was the same person, in another tab
 */

import { formatStamp } from '@/lib/admin-format'
import { formatFullDate, formatMoment, formatShortDate, formatTime, formatWeekdayDate, istParts } from '@/lib/dates'

function sameDay(a: Date, b: Date): boolean {
  const x = istParts(a)
  const y = istParts(b)
  return x.year === y.year && x.month === y.month && x.day === y.day
}

/**
 * When, as part of a sentence: "at 3:40 pm" (today), "yesterday at 9 am", "on Tuesday 27 October
 * at 3:40 pm" (this week), "on 21 October at 6 pm" (this year), "on 3 June 2025 at 11 am".
 */
export function whenPhrase(date: Date, now: Date = new Date()): string {
  const time = formatTime(date)
  if (sameDay(date, now)) return `at ${time}`
  if (sameDay(date, new Date(now.getTime() - 86_400_000))) return `yesterday at ${time}`
  const age = now.getTime() - date.getTime()
  if (age > 0 && age < 6 * 86_400_000) return `on ${formatWeekdayDate(date)} at ${time}`
  return `on ${formatShortDate(date, now)} at ${time}`
}

/** "today at 3:40 pm" for a line of its own (whenPhrase reads "at 3:40 pm" inside a sentence). */
export function whenStandalone(date: Date, now: Date): string {
  const phrase = whenPhrase(date, now)
  return phrase.startsWith('at ') ? `today ${phrase}` : phrase
}

/** The refusal when the version on screen is no longer the latest; `own` when the person refused saved that one too, in another tab. */
export function conflictMessage(by: string | null, at: Date, now: Date = new Date(), own = false): string {
  const who = own ? 'You' : (by ?? 'Another member of staff')
  return `${who} saved this ${whenPhrase(at, now)}. Open the latest version to see ${own ? 'your' : 'their'} changes.`
}

/** The note on version 1 of everything loaded from the starting content (src/server/site/load.ts). */
export const STARTING_CONTENT_NOTE = 'Starting content'

/** The refusal when the thing being changed has been removed, by whomever. */
export const GONE_MESSAGE = 'This has been removed since you opened it. Please go back to the list.'

export interface VersionState {
  /** A draft is waiting to be published. */
  hasDraft: boolean
  /** Whether anything is on the shop (a page or story may never have been published). */
  isPublished: boolean
  updatedAt: Date
  updatedBy: string | null
  publishedAt: Date | null
  publishedBy: string | null
  /** When the draft goes on the shop by itself, and who asked for it. */
  scheduledAt: Date | null
  scheduledBy: string | null
}

/**
 * The line beside the editor's buttons: "Draft saved at 3:40 pm by Arjun Shah, not yet
 * published.", "Published today at 9 am by Priya Nair.", "Not published yet."
 */
export function draftLine(state: VersionState, now: Date = new Date()): string {
  if (state.scheduledAt) return `Scheduled${state.scheduledBy ? ` by ${state.scheduledBy}` : ''} to be published on ${formatMoment(state.scheduledAt, now)}.`
  if (state.hasDraft) {
    const by = state.updatedBy ? ` by ${state.updatedBy}` : ''
    return `Draft saved ${whenPhrase(state.updatedAt, now)}${by}, not yet published.`
  }
  if (!state.isPublished) return 'Not published yet.'
  if (!state.publishedAt) return 'Published.'
  const by = state.publishedBy ? ` by ${state.publishedBy}` : ''
  return `Published ${whenStandalone(state.publishedAt, now)}${by}.`
}

/** "Last changed today at 3:40 pm by Priya Nair.", or the starting content's line. */
export function changedLine(at: Date | null, by: string | null, now: Date = new Date()): string {
  if (!at || !by) return 'Not changed yet.'
  return `Last changed ${whenStandalone(at, now)} by ${by}.`
}

export type RevisionState = 'draft' | 'published'

/** Where a page or story stands, as the lists and the editor's chip say it. */
export function contentState(row: { isPublished: boolean; hasDraft: boolean; scheduledAt: Date | null }): { label: string; tone: 'positive' | 'attention' | 'neutral' } {
  if (row.scheduledAt) return { label: 'Scheduled', tone: 'attention' }
  if (!row.isPublished) return { label: 'Draft', tone: 'neutral' }
  return row.hasDraft ? { label: 'Unpublished changes', tone: 'attention' } : { label: 'Published', tone: 'positive' }
}

/** What a version in the history was: "Published", "Draft", with its note ("Starting content"). */
export function revisionLabel(revision: { state: RevisionState; note: string | null }): string {
  const state = revision.state === 'published' ? 'Published' : 'Draft'
  return revision.note ? `${state}: ${revision.note}` : state
}

/** The note on a restored version, kept with it: "Restored from version 3, saved 29 October 2026 at 3:40 pm". */
export function restoredNote(from: { createdAt: Date; version: number }): string {
  return `Restored from version ${from.version}, saved ${formatFullDate(from.createdAt)} at ${formatTime(from.createdAt)}`
}

/** A version as the history lists it, in words worked out on the server (so the browser shows the same). */
export interface HistoryRow {
  /** The kept version's id (content_revisions.id), sent as `revision` to restore it. */
  id: number
  version: number
  /** "Published", "Draft", "Published: Starting content". */
  label: string
  /** "Today, 3:40 pm" */
  when: string
  /** Who saved it; "Initial setup" for the starting content. */
  by: string
  /**
   * The version in a sentence, for the question before restoring it: "Version 2, published today at
   * 10:46 am by Priya Nair", "Version 1, published yesterday at 10:34 pm during initial setup".
   */
  sentence: string
  /** "In the shop" or "Current draft", when its words are the ones held now. */
  mark: string | null
  /** It is what the editor holds now: it has no Restore. */
  current: boolean
}

/** How many versions a history is read at a time (Show older versions reads the next). */
export const HISTORY_PAGE = 50

const MARKS = { shop: 'In the shop', draft: 'Current draft' } as const

/** A kept version in a sentence (HistoryRow.sentence). */
export function versionSentence(revision: { version: number; state: RevisionState; note: string | null; createdAt: Date; staffName: string | null }, now: Date = new Date()): string {
  const what = revision.state === 'published' ? 'published' : 'a draft saved'
  const who = revision.staffName ? `by ${revision.staffName}` : 'during initial setup'
  return `Version ${revision.version}, ${what} ${whenStandalone(revision.createdAt, now)} ${who}`
}

/** The history's rows, newest first, from the versions kept (revisionsOf in src/server/admin/site/engine.ts). */
export function historyRows(
  revisions: readonly { id: number; version: number; state: RevisionState; note: string | null; createdAt: Date; staffName: string | null; holds: 'shop' | 'draft' | null; current: boolean }[],
  now: Date = new Date(),
): HistoryRow[] {
  return revisions.map((r) => ({
    id: r.id,
    version: r.version,
    label: revisionLabel(r),
    when: formatStamp(r.createdAt, now),
    by: r.staffName ?? 'Initial setup',
    sentence: versionSentence(r, now),
    mark: r.holds ? MARKS[r.holds] : null,
    current: r.current,
  }))
}
