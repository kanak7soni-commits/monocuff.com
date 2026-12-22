import { describe, expect, it } from 'vitest'
import { announcementChangesAt, announcementDue, announcementPlan, announcementStage } from '@/lib/site/announcement'
import { announcementLeading } from '@/lib/site/catalogue'
import { lifeUntil } from '@/lib/site/schedule'
import { announcementFields } from '@/lib/site/copy-fields'
import { announcementFromForm, announcementSettingsSchema, type AnnouncementSettings } from '@/lib/site/settings'
import { startingSettings } from '@/lib/site/starting-settings'

const STARTING = startingSettings.announcement
const NO_LINK = { label: '', href: '' }
const problems = (value: unknown) => {
  const parsed = announcementSettingsSchema.safeParse(value)
  return parsed.success ? {} : Object.fromEntries(parsed.error.issues.map((i) => [i.path.join('.'), i.message]))
}
/** The starting announcement with one for certain days. */
const withDays = (days: Partial<AnnouncementSettings['days']>, usual: Partial<AnnouncementSettings> = {}): AnnouncementSettings => ({
  ...STARTING,
  ...usual,
  days: { ...STARTING.days, on: true, text: 'The end of season sale', ...days },
})

describe('the announcement’s words', () => {
  it('reads a document saved before its days and checkout existed as it was', () => {
    const { on, text, shortText, link } = STARTING
    expect(announcementSettingsSchema.parse({ on, text, shortText, link })).toEqual(STARTING)
    expect(announcementSettingsSchema.parse({ on, text, shortText, link, from: null, until: null, checkout: false })).toEqual(STARTING)
  })

  it('needs only the full text: short words, no link and no phone line are accepted', () => {
    expect(problems({ on: true, text: 'Sale', shortText: '', link: NO_LINK })).toEqual({})
    expect(problems({ on: true, text: '', shortText: '', link: NO_LINK })).toEqual({ text: 'Enter the full text.' })
  })

  it('asks for both parts of a link, or neither', () => {
    expect(problems({ ...STARTING, link: { label: 'Shop the sale', href: '' } })).toEqual({ 'link.href': 'Enter the link address, or remove the link text.' })
    expect(problems({ ...STARTING, link: { label: '', href: '/men/sale' } })).toEqual({ 'link.label': 'Enter the link text, or remove the link address.' })
  })

  it('checks nothing while it is off, in either part', () => {
    const none = { on: false, text: '', shortText: '', link: { label: '', href: 'nowhere' } }
    const off = { ...STARTING, ...none, days: { ...none, from: '2026-11-14', until: '2026-11-01' } }
    expect(problems(off)).toEqual({})
    expect(announcementFields(announcementSettingsSchema.parse(off))).toEqual([])
    expect(problems({ ...off, on: true })).toEqual({ text: expect.any(String), 'link.label': expect.any(String), 'link.href': expect.any(String) })
    expect(problems({ ...off, days: { ...off.days, on: true } })).toEqual({
      'days.text': 'Enter the full text.',
      'days.link.label': 'Enter the link text, or remove the link address.',
      'days.link.href': expect.any(String),
      'days.until': 'Choose a last day on or after the first day.',
    })
  })

  it('asks for the last day of the one for certain days, not for its first', () => {
    expect(problems(withDays({ until: '2026-11-14' }))).toEqual({})
    expect(problems(withDays({}))).toEqual({ 'days.until': 'Enter the last day.' })
    expect(problems({ ...withDays({}), days: { ...withDays({}).days, from: '2026-11-14', until: '' } })).toEqual({ 'days.until': 'Enter the last day.' })
  })

  it('checks the words of both parts, each by its own name', () => {
    expect(announcementFields(withDays({ link: { label: 'Shop the sale', href: '/men/sale' } })).map((field) => field.path)).toEqual(['text', 'shortText', 'link.label', 'link.href', 'days.text', 'days.shortText', 'days.link.label', 'days.link.href'])
    expect(announcementFields(withDays({}, { on: false })).map((field) => field.path)).toEqual(expect.not.arrayContaining(['text']))
  })

  it('leaves out the link of either part once it leads nowhere', () => {
    const both = withDays({ link: { label: 'Shop the sale', href: '/men/sale' } })
    const shown = announcementLeading(both, new Set(['/help/delivery']))
    expect(shown.link).toEqual(STARTING.link)
    expect(shown.days).toMatchObject({ text: both.days.text, link: { label: 'Shop the sale', href: '' } })
    expect(announcementLeading(both, new Set(['/men/sale'])).days.link.href).toBe('/men/sale')
  })

  it('is read from its form, an empty day as none', () => {
    const form = { on: 'on', text: 'Free returns', shortText: '', 'link.label': '', link: '', checkout: 'on', 'days.on': 'on', 'days.text': 'Sale now', 'days.shortText': 'Sale', 'days.link.label': 'Shop the sale', 'days.link': '/men/sale', 'days.from': '', 'days.until': '2026-11-14' }
    expect(announcementSettingsSchema.parse(announcementFromForm(form))).toEqual({
      on: true,
      text: 'Free returns',
      shortText: '',
      link: NO_LINK,
      checkout: true,
      days: { on: true, text: 'Sale now', shortText: 'Sale', link: { label: 'Shop the sale', href: '/men/sale' }, from: null, until: '2026-11-14' },
    })
    expect(problems(announcementFromForm({ ...form, 'days.until': '14 November' }))).toEqual({ 'days.until': 'Enter the date as a day, month and year.' })
    expect(problems(announcementFromForm({ ...form, 'days.from': '2026-11-14', 'days.until': '' }))).toEqual({ 'days.until': 'Enter the last day.' })
    // Off, its words are kept and nothing about them is asked for.
    expect(announcementSettingsSchema.parse(announcementFromForm({ ...form, 'days.on': '', 'days.until': '' })).days).toMatchObject({ on: false, text: 'Sale now', until: null })
  })
})

describe('an announcement stored with days before it had two parts', () => {
  const words = { text: 'The Diwali sale', shortText: 'Diwali sale', link: { label: 'Shop the sale', href: '/men/sale' } }
  const at = (iso: string) => new Date(`${iso}+05:30`)
  const read = (days: { from: string | null; until: string | null }, on = true) => announcementSettingsSchema.parse({ on, ...words, ...days, checkout: true })

  it('becomes the one for certain days, with the usual one, which it had no words for, hidden', () => {
    expect(read({ from: '2026-11-01', until: '2026-11-14' })).toEqual({
      on: false,
      text: '',
      shortText: '',
      link: NO_LINK,
      checkout: true,
      days: { on: true, ...words, from: '2026-11-01', until: '2026-11-14' },
    })
    expect(read({ from: null, until: '2026-11-14' }).days).toMatchObject({ on: true, from: null, until: '2026-11-14' })
    expect(read({ from: '2026-11-01', until: '2026-11-14' }, false).days).toMatchObject({ on: false, ...words })
  })

  it('shows what it showed: nothing before its first day and after its last', () => {
    const both = read({ from: '2026-11-01', until: '2026-11-14' })
    expect(announcementDue(both, at('2026-10-31T23:59:59'))).toBeNull()
    expect(announcementDue(both, at('2026-11-01T00:00:00'))).toBe('days')
    expect(announcementDue(both, at('2026-11-15T00:00:00'))).toBeNull()
    expect(announcementDue(read({ from: '2026-11-01', until: '2026-11-14' }, false), at('2026-11-05T10:00:00'))).toBeNull()
  })

  it('still reads with a first day alone, shown from then on, although one saved now needs its last', () => {
    const open = read({ from: '2026-11-01', until: null })
    expect(open.days).toMatchObject({ from: '2026-11-01', until: null })
    expect(announcementDue(open, at('2026-10-31T10:00:00'))).toBeNull()
    expect(announcementDue(open, at('2027-06-01T10:00:00'))).toBe('days')
    // What it was read as is what a restored version stores.
    expect(announcementSettingsSchema.parse(open)).toEqual(open)
  })
})

describe('the days of an announcement (Indian time)', () => {
  const days = { from: '2026-11-01', until: '2026-11-14' }
  const at = (iso: string) => new Date(`${iso}+05:30`)

  it('run from the start of the first day to the end of the last', () => {
    expect(announcementStage(days, at('2026-10-31T23:59:59'))).toBe('waiting')
    expect(announcementStage(days, at('2026-11-01T00:00:00'))).toBe('now')
    expect(announcementStage(days, at('2026-11-14T23:59:59'))).toBe('now')
    expect(announcementStage(days, at('2026-11-15T00:00:00'))).toBe('ended')
    expect(announcementStage({ from: null, until: '2026-11-14' }, at('2026-06-15T00:00:00'))).toBe('now')
  })

  it('give the bar to the one for certain days, and back to the usual one afterwards', () => {
    const both = withDays(days)
    expect(announcementDue(both, at('2026-10-31T23:59:59'))).toBe('usual')
    expect(announcementDue(both, at('2026-11-01T00:00:00'))).toBe('days')
    expect(announcementDue(both, at('2026-11-15T00:00:00'))).toBe('usual')
    // On its days even while the usual one is hidden, and never while it is off itself or has no words left.
    expect(announcementDue(withDays(days, { on: false }), at('2026-11-05T10:00:00'))).toBe('days')
    expect(announcementDue(withDays(days, { on: false }), at('2026-11-20T10:00:00'))).toBeNull()
    expect(announcementDue(withDays({ ...days, on: false }), at('2026-11-05T10:00:00'))).toBe('usual')
    expect(announcementDue(withDays({ ...days, text: '' }), at('2026-11-05T10:00:00'))).toBe('usual')
  })

  it('say when the header next changes', () => {
    const both = withDays(days)
    expect(announcementChangesAt(both, at('2026-10-20T10:00:00'))).toEqual(at('2026-11-01T00:00:00'))
    expect(announcementChangesAt(both, at('2026-11-05T10:00:00'))).toEqual(at('2026-11-15T00:00:00'))
    expect(announcementChangesAt(both, at('2026-11-15T00:00:00'))).toBeNull()
    expect(announcementChangesAt(withDays({ ...days, on: false }), at('2026-10-20T10:00:00'))).toBeNull()
    expect(announcementChangesAt(STARTING, at('2026-11-15T00:00:00'))).toBeNull()
  })

  it('are told in one line under the preview, with the announcement that is shown next', () => {
    const both = withDays({ from: '2026-12-31', until: '2027-01-03' })
    expect(announcementPlan(both, at('2026-12-22T10:00:00'))).toEqual({ today: 'usual', line: 'From Thursday 31 December to Sunday 3 January, this announcement takes the place of the usual one.', next: 'days' })
    expect(announcementPlan(both, at('2026-12-31T10:00:00'))).toEqual({ today: 'days', line: 'From Monday 4 January, the usual announcement is shown again.', next: 'usual' })
    expect(announcementPlan(both, at('2027-01-05T10:00:00'))).toEqual({ today: 'usual', line: 'The announcement for certain days ended on Sunday 3 January, so the usual one is shown again.', next: null })
    const alone = { ...both, on: false }
    expect(announcementPlan(alone, at('2026-12-22T10:00:00'))).toEqual({ today: null, line: 'From Thursday 31 December to Sunday 3 January, this announcement is shown above the header.', next: 'days' })
    expect(announcementPlan(alone, at('2027-01-03T10:00:00'))).toEqual({ today: 'days', line: 'From Monday 4 January, no bar appears above the header.', next: null })
    expect(announcementPlan(alone, at('2027-01-05T10:00:00'))).toEqual({ today: null, line: 'The announcement for certain days ended on Sunday 3 January.', next: null })
    expect(announcementPlan(withDays({ from: '2026-12-31', until: '2026-12-31' }), at('2026-12-22T10:00:00')).line).toBe('On Thursday 31 December, this announcement takes the place of the usual one.')
    // Nothing is planned, or the days are not finished: nothing is said.
    expect(announcementPlan(STARTING, at('2026-12-22T10:00:00'))).toEqual({ today: 'usual', line: null, next: null })
    expect(announcementPlan(withDays({ from: '2026-12-31', until: '2026-12-01' }), at('2026-12-22T10:00:00')).line).toBeNull()
  })

  it('keep the cached header no longer than to that moment, and never so briefly that it leaves the static shell', () => {
    const end = at('2026-11-15T00:00:00')
    expect(lifeUntil(end, at('2026-11-05T10:00:00'))).toEqual({ stale: 300, revalidate: 3_600, expire: 86_400 })
    expect(lifeUntil(end, at('2026-11-14T22:00:00'))).toEqual({ stale: 300, revalidate: 3_600, expire: 7_201 })
    expect(lifeUntil(end, at('2026-11-14T23:50:00'))).toEqual({ stale: 300, revalidate: 600, expire: 601 })
    const last = lifeUntil(end, at('2026-11-14T23:59:59'))
    expect(last.expire).toBe(300)
    expect(last.revalidate).toBeLessThan(last.expire)
  })
})
