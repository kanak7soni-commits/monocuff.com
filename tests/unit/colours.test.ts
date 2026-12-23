/** The colours of a product: the families of the filter and the swatch a new colour starts with. */
import { describe, expect, it } from 'vitest'
import { DEFAULT_SWATCH, HEX_PATTERN } from '@/lib/admin-products'
import { COLOUR_FAMILIES, swatchFor } from '@/lib/colours'
import { PRODUCTS } from '@/server/data/catalogue'

describe('the swatch a new colour starts with', () => {
  const used = { sky: '#A9C1D9', 'light wash': '#8FA9C4' }

  it('is the one the shop shows for the same name', () => {
    expect(swatchFor('Sky', used)).toBe('#A9C1D9')
    expect(swatchFor('  light WASH ', used)).toBe('#8FA9C4')
  })

  it('is otherwise that of the first colour the name holds', () => {
    expect(swatchFor('Navy stripe', used)).toBe(swatchFor('Navy', {}))
    expect(swatchFor('White/blue', used)).toBe(swatchFor('White', {}))
    expect(swatchFor('Off-white', used)).toBe(swatchFor('White', {}))
    expect(swatchFor('Sky', {})).toMatch(HEX_PATTERN)
    for (const { name } of COLOUR_FAMILIES) expect(swatchFor(name, {}), name).toMatch(HEX_PATTERN)
  })

  it('is lighter or darker where the name says so', () => {
    const light = (hex: string | null) => [1, 3, 5].reduce((sum, at) => sum + Number.parseInt(hex!.slice(at, at + 2), 16), 0)
    expect(light(swatchFor('Light blue', {}))).toBeGreaterThan(light(swatchFor('Blue', {})))
    expect(light(swatchFor('Dark green', {}))).toBeLessThan(light(swatchFor('Green', {})))
    for (const name of ['Light blue', 'Pale pink stripe', 'Deep red', 'Dark white', 'Light black']) expect(swatchFor(name, {}), name).toMatch(HEX_PATTERN)
  })

  it('is read from every colour name of the starting catalogue', () => {
    for (const { name, colours } of PRODUCTS) for (const colour of colours) expect(swatchFor(colour.name, {}) ?? '', `${colour.name} (${name})`).toMatch(HEX_PATTERN)
  })

  it('is left to the starting swatch while the name holds no colour', () => {
    for (const name of ['', 'S', 'Constructor', 'Monsoon', 'Tangled', 'Blueprint']) expect(swatchFor(name, used), name).toBeNull()
    expect(DEFAULT_SWATCH).toMatch(HEX_PATTERN)
  })
})
