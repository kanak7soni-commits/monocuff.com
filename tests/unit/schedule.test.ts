import { describe, expect, it } from 'vitest'
import { formatDate, formatMoment, formatShortDate } from '@/lib/dates'
import { isDue, nextMoment, settled } from '@/lib/site/schedule'
import { contentState, draftLine } from '@/lib/site/versions'

const at = (local: string) => new Date(`${local}+05:30`)
const ten = at('2026-10-29T10:00:00')
const row = { published: { title: 'Old' }, draft: { title: 'New' }, status: 'draft' as const, version: 4, scheduledAt: ten, scheduledBy: 'priya', publishedAt: null, publishedBy: null }

describe('Publish on (src/lib/site/schedule.ts)', () => {
  it('reads a draft as published from its minute on, by whoever scheduled it', () => {
    const before = at('2026-10-29T09:59:59')
    expect(isDue(row, before)).toBe(false)
    expect(settled(row, before)).toBe(row)
    expect(settled(row, ten)).toEqual({ published: { title: 'New' }, draft: null, status: 'published', version: 4, scheduledAt: null, scheduledBy: null, publishedAt: ten, publishedBy: 'priya' })
  })

  it('gives a story the date of the words published', () => {
    const story = { ...row, storyDate: '2026-09-01', publishedAt: at('2026-09-01T09:00:00'), draft: { title: 'New', date: '2026-10-29' } }
    expect(settled(story, ten)).toMatchObject({ storyDate: '2026-10-29', publishedAt: ten })
  })

  it('adds no status to a document, and leaves a time without a draft alone', () => {
    const { status, ...document } = row
    expect(status).toBeDefined()
    expect(settled(document, ten)).not.toHaveProperty('status')
    expect(isDue({ draft: null, scheduledAt: ten }, ten)).toBe(false)
  })

  it('finds the next moment to come', () => {
    expect(nextMoment([null, at('2026-10-28T10:00:00'), at('2026-11-02T10:00:00'), ten], at('2026-10-29T09:00:00'))).toEqual(ten)
    expect(nextMoment([ten], ten)).toBeNull()
  })

  it('says it in words', () => {
    const now = at('2026-10-20T12:00:00')
    expect(formatMoment(ten, now)).toBe('Thursday 29 October at 10 am')
    expect(formatMoment(at('2027-01-01T09:30:00'), now)).toBe('Friday 1 January 2027 at 9:30 am')
    expect(formatDate(ten, now)).toBe('Thursday 29 October')
    expect(formatDate(at('2027-01-01T09:30:00'), now)).toBe('Friday 1 January 2027')
    // The year is India's: at half past midnight on 1 January there, it is still 31 December in London.
    expect(formatShortDate(ten, now)).toBe('29 October')
    expect(formatShortDate(ten, at('2027-01-01T00:30:00'))).toBe('29 October 2026')
    expect(formatShortDate(at('2027-01-01T00:30:00'), now)).toBe('1 January 2027')
    const info = { hasDraft: true, isPublished: true, updatedAt: now, updatedBy: 'Arjun Shah', publishedAt: null, publishedBy: null, scheduledAt: ten, scheduledBy: 'Priya Nair' }
    expect(draftLine(info, now)).toBe('Scheduled by Priya Nair to be published on Thursday 29 October at 10 am.')
    expect(contentState(info).label).toBe('Scheduled')
    expect(contentState({ ...info, scheduledAt: null }).label).toBe('Unpublished changes')
    expect(contentState({ ...info, scheduledAt: null, hasDraft: false }).label).toBe('Published')
    expect(contentState({ isPublished: false, hasDraft: true, scheduledAt: null }).label).toBe('Draft')
  })
})
