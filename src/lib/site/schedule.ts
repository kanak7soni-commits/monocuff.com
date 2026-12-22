/**
 * "Publish on": a draft can be given a date and time to go on the shop by itself. Nothing runs at
 * that moment. Every read of a stored row goes through `settled`, which reads a row whose time has
 * come as published, and the shop's cached reads end at the next such moment (`lifeUntil`).
 *
 * Pure: the shop's reads, the office's engine and the unit tests share it.
 */

/** The parts of a stored document, page or story that publishing changes. */
export interface ScheduledRow {
  published: unknown
  draft: unknown
  scheduledAt: Date | null
  scheduledBy: string | null
  publishedAt: Date | null
  publishedBy: string | null
}

/** Whether the row's draft is due on the shop. */
export function isDue(row: Pick<ScheduledRow, 'draft' | 'scheduledAt'>, now: Date): boolean {
  return row.draft != null && row.scheduledAt != null && row.scheduledAt <= now
}

/**
 * The row as it stands at a moment: unchanged until its time, and from then as if somebody had
 * pressed Publish at that time (a story also takes its date from the words published).
 */
export function settled<Row extends ScheduledRow>(row: Row, now: Date = new Date()): Row {
  if (!isDue(row, now)) return row
  const story = 'storyDate' in row
  const date = story ? (row.draft as { date?: string }).date : undefined
  return {
    ...row,
    published: row.draft,
    draft: null,
    ...('status' in row ? { status: 'published' } : {}),
    ...(date ? { storyDate: date } : {}),
    // A story keeps the day it was first published; a page or document, its last.
    publishedAt: (story ? row.publishedAt : null) ?? row.scheduledAt,
    publishedBy: row.scheduledBy,
    scheduledAt: null,
    scheduledBy: null,
  }
}

/** The next of these moments still to come, or null. */
export function nextMoment(moments: readonly (Date | null | undefined)[], now: Date): Date | null {
  const ahead = moments.filter((at): at is Date => Boolean(at && at > now)).map((at) => at.getTime())
  return ahead.length ? new Date(Math.min(...ahead)) : null
}

/**
 * How long a page may keep what it read (seconds, for cacheLife) when something changes at a known
 * moment: the 'hours' profile, cut short to end with it. Five minutes at the least, because Next.js
 * leaves anything shorter out of the static shell.
 */
export function lifeUntil(changesAt: Date, now: Date): { stale: number; revalidate: number; expire: number } {
  const left = Math.max(1, Math.ceil((changesAt.getTime() - now.getTime()) / 1000))
  return { stale: 300, revalidate: Math.min(3_600, left), expire: Math.min(86_400, Math.max(300, left + 1)) }
}
