import { describe, expect, it } from 'vitest'
import { announcementChangesAt, announcementLife, announcementStage } from '@/lib/site/announcement'
import { announcementFields } from '@/lib/site/copy-fields'
import { announcementFromForm, announcementSettingsSchema } from '@/lib/site/settings'
import { startingSettings } from '@/lib/site/starting-settings'

const STARTING = startingSettings.announcement
const problems = (value: unknown) => {
  const parsed = announcementSettingsSchema.safeParse(value)
  return parsed.success ? {} : Object.fromEntries(parsed.error.issues.map((i) => [i.path.join('.'), i.message]))
}

describe('the announcement’s words', () => {
  it('reads a document saved before its days and checkout existed as it was', () => {
    const { on, text, shortText, link } = STARTING
    expect(announcementSettingsSchema.parse({ on, text, shortText, link })).toEqual(STARTING)
  })

  it('needs only the full text: short words, no link and no phone line are accepted', () => {
    expect(problems({ on: true, text: 'Sale', shortText: '', link: { label: '', href: '' } })).toEqual({})
    expect(problems({ on: true, text: '', shortText: '', link: { label: '', href: '' } })).toEqual({ text: 'Enter the full text.' })
  })

  it('asks for both parts of a link, or neither', () => {
    expect(problems({ ...STARTING, link: { label: 'Shop the sale', href: '' } })).toEqual({ 'link.href': 'Enter the link address, or remove the link text.' })
    expect(problems({ ...STARTING, link: { label: '', href: '/men/sale' } })).toEqual({ 'link.label': 'Enter the link text, or remove the link address.' })
  })

  it('checks nothing while it is off', () => {
    const off = { ...STARTING, on: false, text: '', shortText: '', link: { label: '', href: 'nowhere' }, from: '2026-11-14', until: '2026-11-01' }
    expect(problems(off)).toEqual({})
    expect(announcementFields(announcementSettingsSchema.parse(off))).toEqual([])
    expect(problems({ ...off, on: true })).toMatchObject({ text: expect.any(String), 'link.label': expect.any(String), until: 'Choose a last day on or after the first day.' })
  })

  it('is read from its form, an empty day as none', () => {
    const form = { on: 'on', text: 'Sale now', shortText: '', 'link.label': '', 'link.href': '', from: '', until: '2026-11-14', checkout: 'on' }
    expect(announcementSettingsSchema.parse(announcementFromForm(form))).toEqual({ on: true, text: 'Sale now', shortText: '', link: { label: '', href: '' }, from: null, until: '2026-11-14', checkout: true })
    expect(problems(announcementFromForm({ ...form, until: '14 November' }))).toEqual({ until: 'Enter the date as a day, month and year.' })
  })
})

describe('the announcement’s days (Indian time)', () => {
  const days = { from: '2026-11-01', until: '2026-11-14' }
  const at = (iso: string) => new Date(`${iso}+05:30`)

  it('show it from the start of the first day to the end of the last', () => {
    expect(announcementStage(days, at('2026-10-31T23:59:59'))).toBe('waiting')
    expect(announcementStage(days, at('2026-11-01T00:00:00'))).toBe('now')
    expect(announcementStage(days, at('2026-11-14T23:59:59'))).toBe('now')
    expect(announcementStage(days, at('2026-11-15T00:00:00'))).toBe('ended')
    expect(announcementStage({ from: null, until: null }, at('2026-11-15T00:00:00'))).toBe('now')
  })

  it('say when the header next changes', () => {
    expect(announcementChangesAt(days, at('2026-10-20T10:00:00'))).toEqual(at('2026-11-01T00:00:00'))
    expect(announcementChangesAt(days, at('2026-11-05T10:00:00'))).toEqual(at('2026-11-15T00:00:00'))
    expect(announcementChangesAt(days, at('2026-11-15T00:00:00'))).toBeNull()
    expect(announcementChangesAt({ from: null, until: null }, at('2026-11-15T00:00:00'))).toBeNull()
  })

  it('keep the cached header no longer than to that moment, and never so briefly that it leaves the static shell', () => {
    const end = at('2026-11-15T00:00:00')
    expect(announcementLife(end, at('2026-11-05T10:00:00'))).toEqual({ stale: 300, revalidate: 3_600, expire: 86_400 })
    expect(announcementLife(end, at('2026-11-14T22:00:00'))).toEqual({ stale: 300, revalidate: 3_600, expire: 7_201 })
    expect(announcementLife(end, at('2026-11-14T23:50:00'))).toEqual({ stale: 300, revalidate: 600, expire: 601 })
    const last = announcementLife(end, at('2026-11-14T23:59:59'))
    expect(last.expire).toBe(300)
    expect(last.revalidate).toBeLessThan(last.expire)
  })
})
