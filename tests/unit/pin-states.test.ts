import { describe, expect, it } from 'vitest'
import { allInState, anyInState, besideCities } from '@/lib/pin-states'
import { STATES } from '@/lib/states'
import table from '@/server/data/pincodes.json'

describe('the beginnings of the PIN codes of a state', () => {
  it('are those of the PIN code table, no more and no fewer', () => {
    const inTable = new Map<string, Set<string>>()
    for (const [pin, [, state]] of Object.entries(table as unknown as Record<string, [string, string]>)) {
      const beginning = pin.slice(0, 3)
      inTable.set(beginning, (inTable.get(beginning) ?? new Set()).add(state))
    }
    const wrong: string[] = []
    for (let n = 100; n < 1000; n++)
      for (const { code, name } of STATES) if (anyInState([String(n)], code) !== (inTable.get(String(n))?.has(code) ?? false)) wrong.push(`${n} ${name}`)
    expect(wrong).toEqual([])
  })

  it('are found by fewer digits and by a whole PIN code', () => {
    expect(anyInState(['11'], '07')).toBe(true)
    expect(anyInState(['4'], '30')).toBe(true)
    expect(anyInState(['560001'], '29')).toBe(true)
    expect(anyInState(['400', '110', '560'], '08')).toBe(false)
    expect(anyInState([], '27')).toBe(false)
    // Half typed, or nothing of the kind.
    expect(anyInState(['', '0', 'Mumbai'], '27')).toBe(false)
    expect(anyInState(['400'], '')).toBe(false)
  })

  it('tell when the express cities hold a whole state, and what is left of one beside them', () => {
    for (const express of [['110'], ['11'], ['1'], ['400', '110', '560']]) expect(allInState(express, '07')).toBe(true)
    // Half of its beginnings, or places within one, are not all of it.
    expect(allInState(['797'], '13')).toBe(false)
    expect(allInState(['797', '798'], '13')).toBe(true)
    expect(allInState(['110001', '110002'], '07')).toBe(false)
    expect(allInState([''], '07')).toBe(false)
    expect(allInState(['400', '110', '560'], '')).toBe(false)
    const express = ['400', '110', '122', '201', '560']
    const remote = ['18', '19', '78', '79', '744']
    expect(besideCities({ name: 'Delhi', code: '07' }, express, remote)).toBeNull()
    expect(besideCities({ name: 'Maharashtra', code: '27' }, express, remote)).toBe('the rest of Maharashtra')
    expect(besideCities({ name: 'Rajasthan', code: '08' }, express, remote)).toBe('Rajasthan')
    // All of it remote, or between the two lists: nothing is left to name.
    for (const [name, code] of [['Assam', '18'], ['Tripura', '16'], ['Jammu and Kashmir', '01'], ['Ladakh', '38']] as const) expect(besideCities({ name, code }, express, remote), name).toBeNull()
    expect(besideCities({ name: 'Nagaland', code: '13' }, ['797'], ['798'])).toBeNull()
    expect(besideCities({ name: 'Nagaland', code: '13' }, [], ['798'])).toBe('Nagaland')
  })
})
