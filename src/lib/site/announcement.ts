/**
 * When the announcement is on the shop: from its first day to the end of its last (Indian time),
 * each of them optional. Pure: the header's cached read (getAnnouncement() in src/server/site), the
 * office's screen and the unit tests share it.
 */

import type { AnnouncementSettings } from './settings'

type Days = Pick<AnnouncementSettings, 'from' | 'until'>

/** The moment a day begins in India. */
const startOf = (day: string) => new Date(`${day}T00:00:00+05:30`)

/** Where an announcement stands on its days: waiting for the first, on now, or past the last. */
export function announcementStage(days: Days, now: Date): 'waiting' | 'now' | 'ended' {
  if (days.from && now < startOf(days.from)) return 'waiting'
  if (days.until && now >= endOf(days.until)) return 'ended'
  return 'now'
}

/** The moment a day ends in India: the start of the next one. */
function endOf(day: string): Date {
  return new Date(startOf(day).getTime() + 86_400_000)
}

/** The next moment its days bring it to the shop or take it off, or null when they never will again. */
export function announcementChangesAt(days: Days, now: Date): Date | null {
  const moments = [days.from ? startOf(days.from) : null, days.until ? endOf(days.until) : null]
  return moments.find((moment) => moment && moment > now) ?? null
}

/**
 * How long a page may keep the announcement (seconds, for cacheLife): the 'hours' profile, cut short
 * to end with the day that changes it, so a notice comes and goes by itself. Five minutes at the
 * least, because Next.js leaves anything shorter out of the static shell.
 */
export function announcementLife(changesAt: Date, now: Date): { stale: number; revalidate: number; expire: number } {
  const left = Math.max(1, Math.ceil((changesAt.getTime() - now.getTime()) / 1000))
  return { stale: 300, revalidate: Math.min(3_600, left), expire: Math.min(86_400, Math.max(300, left + 1)) }
}
