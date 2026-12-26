import { describe, expect, it } from 'vitest'
import { anyInState } from '@/lib/pin-states'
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
})
