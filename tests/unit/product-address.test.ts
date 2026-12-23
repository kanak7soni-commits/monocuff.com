import { describe, expect, it } from 'vitest'
import { colourAsked, colourWord, productHref } from '@/lib/product-address'
import { colourInSearch } from '@/lib/search-words'

const COLOURS = [
  { id: 1, name: 'White' },
  { id: 2, name: 'Bottle green' },
  { id: 3, name: 'नीला' },
  { id: 4, name: '★' },
]

describe('the colour in a product’s address', () => {
  it('names a colour as customers read it, in any script, and one without a letter by its number', () => {
    expect(productHref('the-oxford-shirt')).toBe('/products/the-oxford-shirt')
    expect(productHref('the-oxford-shirt', null)).toBe('/products/the-oxford-shirt')
    expect(productHref('the-oxford-shirt', COLOURS[1])).toBe('/products/the-oxford-shirt?colour=bottle-green')
    expect(productHref('the-oxford-shirt', COLOURS[2])).toBe(`/products/the-oxford-shirt?colour=${encodeURIComponent('नीला')}`)
    expect(productHref('the-oxford-shirt', COLOURS[3])).toBe('/products/the-oxford-shirt?colour=4')
    // An order keeps the name alone: without a letter to name it by, the plain address.
    expect(productHref('the-oxford-shirt', { name: 'Sky & white' })).toBe('/products/the-oxford-shirt?colour=sky-and-white')
    expect(productHref('the-oxford-shirt', { name: '★' })).toBe('/products/the-oxford-shirt')
  })

  it('is read back as the colour it names, and as none when the product has no such colour', () => {
    for (const colour of COLOURS) expect(colourAsked(COLOURS, colourWord(colour))).toBe(colour)
    expect(colourAsked(COLOURS, ' Bottle-Green ')?.id).toBe(2)
    for (const word of [null, undefined, '', 'red', '2', '<script>']) expect(colourAsked(COLOURS, word)).toBeNull()
  })
})

describe('the colour a search asks for', () => {
  const named = (query: string, colours: { name: string; family?: string; soldOut?: boolean }[]) => {
    const id = colourInSearch(colours.map(({ name, family = null, soldOut }, index) => ({ id: index, name, family, inStock: !soldOut })), query)
    return id === null ? null : colours[id]!.name
  }
  const oxford = [{ name: 'White' }, { name: 'Sky', family: 'Blue' }, { name: 'Indigo' }, { name: 'Bottle green' }]
  const checks = [{ name: 'Red check' }, { name: 'Navy check', family: 'Blue' }, { name: 'Sky stripe', family: 'Blue' }]

  it('is the one whose name or family holds the words', () => {
    expect(named('white shirt', oxford)).toBe('White')
    expect(named('sky oxford', oxford)).toBe('Sky')
    expect(named('blue shirts', oxford)).toBe('Sky')
    expect(named('Greens', oxford)).toBe('Bottle green')
    expect(named('blue checked shirt', checks)).toBe('Navy check')
    expect(named('blue stripes', checks)).toBe('Sky stripe')
    expect(named('striped', checks)).toBe('Sky stripe')
  })

  it('is found with its accents or without them', () => {
    expect(named('écru linen', [{ name: 'White' }, { name: 'Ecru' }])).toBe('Ecru')
    expect(named('ecru', [{ name: 'White' }, { name: 'Écru' }])).toBe('Écru')
  })

  it('is one in stock before one sold out', () => {
    expect(named('blue', checks)).toBe('Navy check')
    expect(named('blue', [checks[0]!, { ...checks[1]!, soldOut: true }, checks[2]!])).toBe('Sky stripe')
    expect(named('red', [{ ...checks[0]!, soldOut: true }, ...checks.slice(1)])).toBe('Red check')
  })

  it('follows a word still being typed, and takes no colour from the small words between', () => {
    expect(named('whi', oxford)).toBe('White')
    expect(named('oxford ind', oxford)).toBe('Indigo')
    expect(named('shirt in white', oxford)).toBe('White')
    for (const query of ['oxford shirt', 'shirt in', 'office shirts', 'li', '']) expect(named(query, oxford), query).toBeNull()
  })
})
