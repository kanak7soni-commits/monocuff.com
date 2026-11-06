/**
 * How the office describes versions in words (CONTENT.md, Safe editing): who saved what and when,
 * whether a draft is waiting, and the refusal when someone else saved first. Pure: pass `now`.
 *
 *   draftLine(…)     "Draft saved at 3:40 pm by Arjun Shah, not yet on the shop."
 *   changedLine(…)   "Last changed today at 3:40 pm by Priya Nair."
 *   conflictMessage  "Priya Nair saved this at 3:40 pm. Open the latest version to see their changes."
 */

import { formatStamp } from '@/lib/admin-format'
import { formatDayMonth, formatFullDate, formatTime, formatWeekdayDate, istParts } from '@/lib/dates'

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
  if (istParts(date).year === istParts(now).year) return `on ${formatDayMonth(date)} at ${time}`
  return `on ${formatFullDate(date)} at ${time}`
}

/** "today at 3:40 pm" for a line of its own (whenPhrase reads "at 3:40 pm" inside a sentence). */
function whenStandalone(date: Date, now: Date): string {
  const phrase = whenPhrase(date, now)
  return phrase.startsWith('at ') ? `today ${phrase}` : phrase
}

/** The refusal when the version on screen is no longer the latest. */
export function conflictMessage(by: string | null, at: Date, now: Date = new Date()): string {
  const who = by ?? 'Someone'
  return `${who} saved this ${whenPhrase(at, now)}. Open the latest version to see their changes.`
}

/** The note on version 1 of everything loaded from the starting content (src/server/site/load.ts). */
export const STARTING_CONTENT_NOTE = 'Starting content'

/** The refusal when the thing being changed was removed by someone else. */
export const GONE_MESSAGE = 'This was removed by someone else. Go back to the list to see what is there now.'

export interface VersionState {
  /** A draft is waiting to be published. */
  hasDraft: boolean
  /** Whether anything is on the shop (a page or story may never have been published). */
  isPublished: boolean
  updatedAt: Date
  updatedBy: string | null
  publishedAt: Date | null
  publishedBy: string | null
}

/**
 * The line beside the editor's buttons: "Draft saved at 3:40 pm by Arjun Shah, not yet on the
 * shop.", "On the shop. Published today at 9 am by Priya Nair.", "Not on the shop yet."
 */
export function draftLine(state: VersionState, now: Date = new Date()): string {
  if (state.hasDraft) {
    const by = state.updatedBy ? ` by ${state.updatedBy}` : ''
    return `Draft saved ${whenPhrase(state.updatedAt, now)}${by}, not yet on the shop.`
  }
  if (!state.isPublished) return 'Not on the shop yet.'
  if (!state.publishedAt) return 'On the shop.'
  const by = state.publishedBy ? ` by ${state.publishedBy}` : ''
  return `On the shop. Published ${whenStandalone(state.publishedAt, now)}${by}.`
}

/** "Last changed today at 3:40 pm by Priya Nair.", or the starting content's line. */
export function changedLine(at: Date | null, by: string | null, now: Date = new Date()): string {
  if (!at || !by) return 'Not changed in the office yet.'
  return `Last changed ${whenStandalone(at, now)} by ${by}.`
}

export type RevisionState = 'draft' | 'published'

/** What a version in the history was: "Published", "Draft", with its note ("Starting content"). */
export function revisionLabel(revision: { state: RevisionState; note: string | null }): string {
  const state = revision.state === 'published' ? 'Published' : 'Draft'
  return revision.note ? `${state}: ${revision.note}` : state
}

/** The note on a restored version: "Restored from the version of 29 October, 3:40 pm". */
export function restoredNote(from: { createdAt: Date; version: number }): string {
  return `Restored from version ${from.version}, saved ${formatDayMonth(from.createdAt)} at ${formatTime(from.createdAt)}`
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
  /** Who saved it; "Loaded with the shop" for the starting content. */
  by: string
  /**
   * The version in a sentence, for the question before restoring it: "Version 2, published today at
   * 10:46 am by Priya Nair", "Version 1, published yesterday at 10:34 pm when the shop was loaded".
   */
  sentence: string
  /** It is what the editor holds now: it has no Restore. */
  current: boolean
}

/** A kept version in a sentence (HistoryRow.sentence). */
export function versionSentence(revision: { version: number; state: RevisionState; note: string | null; createdAt: Date; staffName: string | null }, now: Date = new Date()): string {
  const what = revision.state === 'published' ? 'published' : 'a draft saved'
  const who = revision.staffName ? `by ${revision.staffName}` : 'when the shop was loaded'
  return `Version ${revision.version}, ${what} ${whenStandalone(revision.createdAt, now)} ${who}`
}

/** The history's rows, newest first, from the versions kept (revisionsOf in src/server/admin/site/engine.ts). */
export function historyRows(
  revisions: readonly { id: number; version: number; state: RevisionState; note: string | null; createdAt: Date; staffName: string | null }[],
  currentVersion: number,
  now: Date = new Date(),
): HistoryRow[] {
  return revisions.map((r) => ({
    id: r.id,
    version: r.version,
    label: revisionLabel(r),
    when: formatStamp(r.createdAt, now),
    by: r.staffName ?? 'Loaded with the shop',
    sentence: versionSentence(r, now),
    current: r.version === currentVersion,
  }))
}
