import { describe, expect, it } from 'vitest'
import { enoughLeft, heldExchangeSize, misfitOf, onlyLeft, suggestedExchangeSize } from '@/lib/exchange-size'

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

describe('the size held for an exchange', () => {
  type Offer = Parameters<typeof suggestedExchangeSize>
  /** An item bought in M, with one L left and plenty of the others: what can be sent for so many of them. */
  const offer = (quantity: number, reason = 'Too small'): Offer => {
    const stock = SHIRT.map((size) => ({ size, stock: size === 'L' ? 1 : 5 })).filter(({ size }) => size !== 'M')
    return [SHIRT, 'M', enoughLeft(stock, quantity).map((s) => s.size), reason]
  }

  it('is the one offered first until the customer picks another, which stays', () => {
    expect(heldExchangeSize(null, offer(1), offer(1))).toBe('L')
    expect(heldExchangeSize('L', offer(1), offer(1, 'Too big'))).toBe('S')
    expect(heldExchangeSize('XXL', offer(1), offer(2, 'Too big'))).toBe('XXL')
  })

  it('is never one with fewer left than are returned: the next is offered, and a customer who picked it chooses again', () => {
    expect(heldExchangeSize('L', offer(1), offer(2))).toBe('XL')
    expect(heldExchangeSize('L', offer(1, 'Too big'), offer(2, 'Too big'))).toBeNull()
    expect(heldExchangeSize(null, offer(2, 'Changed my mind'), offer(1, 'Changed my mind'))).toBeNull()
  })
})

it('says how many are left of a size, and of an item in one size', () => {
  expect(onlyLeft(1, 'L')).toBe('Only 1 left in L')
  expect(onlyLeft(2, 'One size')).toBe('Only 2 left')
})
