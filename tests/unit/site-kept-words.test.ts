import { describe, expect, it } from 'vitest'
import type { Block } from '@/content/types'
import { copyBlock } from '@/lib/site/block-editing'
import { differs, keptEntry, readKept } from '@/lib/site/kept-words'

describe('words kept in the browser', () => {
  const now = new Date('2026-12-22T10:00:00Z')
  const entry = keptEntry({ title: 'Delivery' }, 4, new Date('2026-12-20T10:00:00Z'))

  it('come back with the version they were typed on, for two weeks', () => {
    expect(readKept(entry, now)).toEqual({ value: { title: 'Delivery' }, version: 4, at: new Date('2026-12-20T10:00:00Z') })
    expect(readKept(entry, new Date('2027-01-04T10:00:00Z'))).toBeNull()
  })

  it('are nothing when there are none or they cannot be read', () => {
    for (const bad of [null, '', '{', '{"version":1}', '{"value":{},"version":"4","at":"2026-12-20T10:00:00Z"}', '{"value":{},"version":4,"at":"soon"}']) expect(readKept(bad, now)).toBeNull()
  })

  it('are offered only when they are not what the editor holds', () => {
    const kept = readKept(entry, now)!
    expect(differs(kept, { title: 'Delivery' })).toBe(false)
    expect(differs(kept, { title: 'Delivery and shipping' })).toBe(true)
  })
})

describe('a section duplicated', () => {
  const blocks: Block[] = [
    { type: 'h2', text: 'Delivery times', id: 'delivery-times' },
    { type: 'list', items: ['One', { text: 'Two', shownWhen: ['both'] }] },
  ]

  it('is the same but for a heading’s link, which stays unique', () => {
    expect(copyBlock(blocks, 0)).toEqual({ type: 'h2', text: 'Delivery times', id: 'delivery-times-2' })
    const list = copyBlock(blocks, 1)
    expect(list).toEqual(blocks[1])
    expect((list as Extract<Block, { type: 'list' }>).items).not.toBe((blocks[1] as Extract<Block, { type: 'list' }>).items)
  })
})
