import { describe, expect, it } from 'vitest'
import { latestOrderNote, pickLatestOrder, type LatestOrderInput } from '@/lib/latest-order'

const ist = (local: string) => new Date(`${local}+05:30`)
const monday = ist('2026-10-26T10:00:00')

const striped: LatestOrderInput = {
  number: 'SF-0396',
  status: 'shipped',
  placedAt: ist('2026-10-21T18:20:00'),
  createdAt: ist('2026-10-21T18:19:00'),
  estimatedDelivery: '2026-10-27',
  deliveredAt: null,
  lines: [{ name: 'The Striped Oxford', colourName: 'Blue stripe', sizeLabel: 'Size S (38)', quantity: 1 }],
}

describe('"Your latest order" after signing in (SignIn board)', () => {
  it('reads as on the board: the piece, the order and when it arrives', () => {
    expect(latestOrderNote(striped, monday)).toEqual({
      number: 'SF-0396',
      item: 'The Striped Oxford in Blue stripe, size S (38)',
      meta: 'Order SF-0396, placed 21 October. Arrives Tuesday 27 October.',
      href: '/account/orders/SF-0396',
      linkLabel: 'Track this order',
    })
  })

  it('counts the other pieces in the order', () => {
    const two = { ...striped, lines: [...striped.lines, { name: 'The Linen Shirt', colourName: 'Sand', sizeLabel: 'Size M (40)', quantity: 2 }] }
    expect(latestOrderNote(two, monday)?.item).toBe('The Striped Oxford in Blue stripe, size S (38), and 2 more items')
    const pair = { ...striped, lines: [{ ...striped.lines[0]!, quantity: 2 }] }
    expect(latestOrderNote(pair, monday)?.item).toBe('The Striped Oxford in Blue stripe, size S (38), and 1 more item')
  })

  it('says when a delivered order arrived, and offers to view it rather than track it', () => {
    const delivered = { ...striped, status: 'delivered' as const, deliveredAt: ist('2026-10-24T15:00:00') }
    const note = latestOrderNote(delivered, monday)
    expect(note?.meta).toBe('Order SF-0396, placed 21 October. Delivered on Saturday 24 October.')
    expect(note?.linkLabel).toBe('View this order')
  })

  it('says plainly when an order is late, and gives the year for an order from another year', () => {
    const late = latestOrderNote(striped, ist('2026-10-28T10:00:00'))
    expect(late?.meta).toBe('Order SF-0396, placed 21 October. On its way. Delivery was expected on Tuesday 27 October and has been delayed.')
    const old = latestOrderNote({ ...striped, status: 'delivered', placedAt: ist('2025-12-02T11:00:00'), deliveredAt: ist('2025-12-05T11:00:00') }, monday)
    expect(old?.meta).toBe('Order SF-0396, placed 2 December 2025. Delivered on Friday 5 December 2025.')
  })

  it('picks the newest order that was not cancelled', () => {
    const orders = [
      { number: 'SF-0420', status: 'cancelled' as const },
      { number: 'SF-0396', status: 'shipped' as const },
      { number: 'SF-0371', status: 'delivered' as const },
    ]
    expect(pickLatestOrder(orders)?.number).toBe('SF-0396')
    expect(pickLatestOrder([{ number: 'SF-0420', status: 'cancelled' as const }])).toBeNull()
    expect(latestOrderNote({ ...striped, lines: [] }, monday)).toBeNull()
  })
})
