import { describe, expect, it } from 'vitest'
import { subjectOf } from '@/ui/admin/ConfirmDialog/subject'
import { isParsed, unreadProblem } from '@/ui/TextInput/unread'

/* The office's forms: what a dialog left by Esc keeps, and what a date typed only in part is told. */

const field = (type: string, value: string, badInput = false) => ({ type, value, validity: { badInput } }) as HTMLInputElement

describe('a field whose value the browser works out', () => {
  it('says what is missing, where the browser would send a blank: a date without its time, a day there is not', () => {
    expect(unreadProblem(field('date', '', true))).toBe('Enter a valid date in full, or leave the field blank.')
    expect(unreadProblem(field('datetime-local', '', true))).toBe('Enter a valid date and time in full, or leave the field blank.')
    expect(unreadProblem(field('number', '', true))).toBe('Enter a number.')
  })

  it('asks for a year in full, which "27" is not', () => {
    for (const [type, value] of [['date', '0027-01-26'], ['datetime-local', '0027-01-26T10:00']] as const) expect(unreadProblem(field(type, value)), type).toBe('Enter the year in full, for example 2027.')
  })

  it('has nothing to say of a field left blank or filled in, or of words', () => {
    for (const [type, value] of [['date', ''], ['date', '2027-01-26'], ['datetime-local', '2027-01-26T10:00'], ['number', ''], ['number', '0'], ['text', '0027']] as const)
      expect(unreadProblem(field(type, value)), `${type} ${value}`).toBeNull()
    expect(['date', 'datetime-local', 'number', 'text', undefined].map(isParsed)).toEqual([true, true, true, false, false])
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
