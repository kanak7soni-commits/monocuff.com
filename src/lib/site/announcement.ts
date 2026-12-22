/**
 * Which announcement is on the shop: the one for certain days from its first day to the end of its
 * last (Indian time), and the usual one on every other day. Pure: the header's cached read
 * (getAnnouncement() in src/server/site), the office's screen and the unit tests share it.
 */

import { formatWeekdayDate } from '@/lib/dates'
import type { AnnouncementSettings } from './settings'

type Days = Pick<AnnouncementSettings['days'], 'from' | 'until'>

/** Which of the two announcements the bar shows. */
export type AnnouncementPart = 'usual' | 'days'

const DAY = 86_400_000

/** The moment a day begins in India. */
const startOf = (day: string) => new Date(`${day}T00:00:00+05:30`)

/** The moment a day ends in India: the start of the next one. */
const endOf = (day: string) => new Date(startOf(day).getTime() + DAY)

/** Where the announcement for certain days stands: waiting for its first day, on now, or past its last. */
export function announcementStage(days: Days, now: Date): 'waiting' | 'now' | 'ended' {
  if (days.from && now < startOf(days.from)) return 'waiting'
  if (days.until && now >= endOf(days.until)) return 'ended'
  return 'now'
}

/**
 * The announcement the bar shows at this moment, or null for no bar. One without words is passed
 * over: words about WhatsApp are left out while the shop does not offer it.
 */
export function announcementDue(announcement: AnnouncementSettings, now: Date): AnnouncementPart | null {
  const { on, text, days } = announcement
  if (days.on && days.text && announcementStage(days, now) === 'now') return 'days'
  return on && text ? 'usual' : null
}

/** The next moment the days of the announcement for certain days change the bar, or null when they never will again. */
export function announcementChangesAt({ days }: AnnouncementSettings, now: Date): Date | null {
  if (!days.on || !days.text) return null
  const moments = [days.from ? startOf(days.from) : null, days.until ? endOf(days.until) : null]
  return moments.find((moment) => moment && moment > now) ?? null
}

/** The bar in time, for the office's preview: what it shows today, and in one line what comes next, with the announcement shown then. */
export interface AnnouncementPlan {
  today: AnnouncementPart | null
  line: string | null
  next: AnnouncementPart | null
}

const weekday = (moment: Date) => formatWeekdayDate(new Date(moment.getTime() + DAY / 2))

export function announcementPlan(announcement: AnnouncementSettings, now: Date): AnnouncementPlan {
  const { days } = announcement
  const today = announcementDue(announcement, now)
  const usual = announcement.on && announcement.text ? 'usual' : null
  const nothing = { today, line: null, next: null }
  if (!days.on || !days.text || (days.from && days.until && days.until < days.from)) return nothing
  const stage = announcementStage(days, now)
  if (stage === 'ended') {
    return { ...nothing, line: `The announcement for certain days ended on ${weekday(startOf(days.until!))}${usual ? ', so the usual one is shown again' : ''}.` }
  }
  if (stage === 'now') {
    if (!days.until) return nothing
    const after = weekday(endOf(days.until))
    return { today, line: usual ? `From ${after}, the usual announcement is shown again.` : `From ${after}, no bar appears above the header.`, next: usual }
  }
  const from = weekday(startOf(days.from!))
  const when = !days.until ? `From ${from}` : days.until === days.from ? `On ${from}` : `From ${from} to ${weekday(startOf(days.until))}`
  return { today, line: `${when}, this announcement ${usual ? 'takes the place of the usual one' : 'is shown above the header'}.`, next: 'days' }
}
