import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfirmDialog, type ConfirmField } from '@/ui/admin/ConfirmDialog'
import { subjectOf } from '@/ui/admin/ConfirmDialog/subject'
import { isParsed, unreadProblem } from '@/ui/TextInput/unread'

/* The office's forms: what a dialog left by Esc keeps, the day it offers, and what a date typed only in part is told. */

const field = (type: string, value: string, badInput = false) => ({ type, value, validity: { badInput } }) as HTMLInputElement

describe('a field whose value the browser works out', () => {
  it('says what is missing, where the browser would send a blank: a date without its time, a time without am or pm, a day there is not', () => {
    expect(unreadProblem(field('date', '', true))).toBe('Enter a valid date in full, or leave the field blank.')
    expect(unreadProblem(field('datetime-local', '', true))).toBe('Enter a valid date and time in full, or leave the field blank.')
    expect(unreadProblem(field('time', '', true))).toBe('Enter the time in full, for example 10:00 am, or leave the field blank.')
    expect(unreadProblem(field('number', '', true))).toBe('Enter a number.')
  })

  it('asks for a year in full, which "27" is not', () => {
    for (const [type, value] of [['date', '0027-01-26'], ['datetime-local', '0027-01-26T10:00']] as const) expect(unreadProblem(field(type, value)), type).toBe('Enter the year in full, for example 2027.')
  })

  it('has nothing to say of a field left blank or filled in, or of words', () => {
    for (const [type, value] of [['date', ''], ['date', '2027-01-26'], ['datetime-local', '2027-01-26T10:00'], ['time', ''], ['time', '10:00'], ['number', ''], ['number', '0'], ['text', '0027']] as const)
      expect(unreadProblem(field(type, value)), `${type} ${value}`).toBeNull()
    expect(['date', 'datetime-local', 'time', 'number', 'text', undefined].map(isParsed)).toEqual([true, true, true, true, false, false])
  })
})

describe('what a dialog is about', () => {
  it('is its title and what it changes: words typed for one order are never offered for another', () => {
    const [one, other] = [{ order: 'SF-0419', seen: '1' }, { order: 'SF-0421', seen: '1' }]
    expect(subjectOf('Cancel order', one)).not.toBe(subjectOf('Cancel order', other))
    expect(subjectOf('Cancel order', one)).not.toBe(subjectOf('Put on hold', one))
  })

  it('is another once what the page shows of it has changed: a step made on the older page is refused', () => {
    expect(subjectOf('Cancel order', { order: 'SF-0419', seen: '1' })).not.toBe(subjectOf('Cancel order', { order: 'SF-0419', seen: '2' }))
    expect(subjectOf('Cancel order', { order: 'SF-0419', seen: '1' })).toBe(subjectOf('Cancel order', { order: 'SF-0419', seen: '1' }))
  })

  it('is another once its fields begin with something else: yesterday’s day is not offered today', () => {
    const [yesterday, today] = ['2026-12-23', '2026-12-24'].map((defaultValue) => [{ name: 'day', label: 'Day', defaultValue }])
    expect(subjectOf('Mark as delivered', { order: 'SF-0419' }, yesterday)).not.toBe(subjectOf('Mark as delivered', { order: 'SF-0419' }, today))
  })
})

describe('the day a dialog offers as it is opened', () => {
  // Half past one in the morning of 25 December in India, on a page that may have been open since the day before.
  beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-12-24T20:00:00Z') }))
  afterEach(() => void vi.useRealTimers())

  /** What the field of a dialog just opened holds. */
  function offered(field: Partial<ConfirmField>): string | undefined {
    const fields = [{ name: 'day', label: 'Day', kind: 'date', ...field } as const]
    const dialog = renderToStaticMarkup(h(ConfirmDialog, { title: 'Mark as dispatched', confirmLabel: 'Mark as dispatched', action: async () => ({ ok: true as const }), open: true, fields }))
    return /<input[^>]* name="day"[^>]*>/.exec(dialog)?.[0].match(/ value="([^"]*)"/)?.[1]
  }

  it('is the day proposed, until that day has gone: then it is today', () => {
    expect(offered({ fromToday: true, defaultValue: '2026-12-29' })).toBe('2026-12-29')
    expect(offered({ fromToday: true, defaultValue: '2026-12-25' })).toBe('2026-12-25')
    expect(offered({ fromToday: true, defaultValue: '2026-12-24' })).toBe('2026-12-25')
    expect(offered({ fromToday: true })).toBe('2026-12-25')
  })

  it('stays as it was where a day of the past may be meant', () => {
    expect(offered({ defaultValue: '2026-12-24' })).toBe('2026-12-24')
    expect(offered({})).toBeUndefined()
  })

  it('is this moment where that is what is asked for, with its time where the field has one', () => {
    expect(offered({ startsNow: true, defaultValue: '2026-12-24' })).toBe('2026-12-25')
    expect(offered({ startsNow: true, kind: 'datetime-local' })).toBe('2026-12-25T01:30')
  })
})
