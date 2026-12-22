import { describe, expect, it } from 'vitest'
import { misfitOf, suggestedExchangeSize } from '@/lib/exchange-size'

/* The size offered first when an item is exchanged: src/lib/exchange-size.ts. */

const SHIRT = ['S', 'M', 'L', 'XL', 'XXL', '3XL']
const all = (own: string) => SHIRT.filter((size) => size !== own)

describe('the size suggested for an exchange', () => {
  it('is the next size along by the product’s own order', () => {
    expect(suggestedExchangeSize(SHIRT, 'L', all('L'), 'Too big')).toBe('M')
    expect(suggestedExchangeSize(SHIRT, 'XXL', all('XXL'), 'Too big')).toBe('XL')
    expect(suggestedExchangeSize(SHIRT, '3XL', all('3XL'), 'Too big')).toBe('XXL')
    expect(suggestedExchangeSize(SHIRT, 'XXL', all('XXL'), 'Too small')).toBe('3XL')
  })

  it('passes over sizes that are sold out, and follows any order the owner keeps', () => {
    expect(suggestedExchangeSize(SHIRT, 'S', ['XL', '3XL'], 'Too small')).toBe('XL')
    expect(suggestedExchangeSize(['Short', 'Regular', '4XL', 'Tall'], '4XL', ['Short', 'Regular', 'Tall'], 'Too small')).toBe('Tall')
  })

  it('is none at the ends of the sizes, even when only one other is left', () => {
    expect(suggestedExchangeSize(SHIRT, 'S', all('S'), 'Too big')).toBeNull()
    expect(suggestedExchangeSize(SHIRT, '3XL', all('3XL'), 'Too small')).toBeNull()
    expect(suggestedExchangeSize(SHIRT, 'S', ['M'], 'Too big')).toBeNull()
  })

  it('is none for a reason that is not about the size, unless one size is left', () => {
    expect(misfitOf('Changed my mind')).toBeNull()
    expect(suggestedExchangeSize(SHIRT, 'M', all('M'), 'Changed my mind')).toBeNull()
    expect(suggestedExchangeSize(SHIRT, 'M', ['L'], 'Changed my mind')).toBe('L')
  })
})
