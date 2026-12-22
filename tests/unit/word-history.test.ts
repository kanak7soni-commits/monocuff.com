import { describe, expect, it } from 'vitest'
import { withWordBack, wordChanges } from '@/lib/site/word-history'

describe('the words an entry of the History changed', () => {
  const detail = { changed: { name: { from: 'Linen shirts', to: 'Linen' }, searchWords: { from: null, to: 'kurta' }, newProduct: { from: null, to: { hsn: '6205' } } } }

  it('names each with its values, and what has none by its name alone', () => {
    expect(wordChanges(detail)).toEqual({
      words: [
        { field: 'name', label: 'Name', from: 'Linen shirts', to: 'Linen' },
        { field: 'searchWords', label: 'Search words', from: null, to: 'kurta' },
      ],
      others: ['New products'],
    })
    // Entries made before the values were kept, and those of other actions.
    expect(wordChanges({ name: 'Oxford cotton', changed: ['description'] })).toEqual({ words: [], others: [] })
    expect(wordChanges(null)).toEqual({ words: [], others: [] })
  })

  it('puts one back and leaves the rest', () => {
    expect(withWordBack({ name: 'Linen', searchWords: 'kurta' }, detail, 'name')).toEqual({ name: 'Linen shirts', searchWords: 'kurta' })
    expect(withWordBack({ name: 'Linen', searchWords: 'kurta' }, detail, 'searchWords')).toEqual({ name: 'Linen', searchWords: '' })
    expect(withWordBack({ name: 'Linen', newProduct: '' }, detail, 'newProduct')).toBeNull()
    expect(withWordBack({ name: 'Linen' }, detail, 'searchWords')).toBeNull()
  })
})
