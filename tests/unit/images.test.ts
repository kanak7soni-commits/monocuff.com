/**
 * Image `sizes` for photographs cropped to fill a frame of another shape: the fabric swatches are
 * 3 : 2 photographs shown in square frames, so the file fetched has to be wider than the frame.
 */
import { describe, expect, it } from 'vitest'
import { coverSizes, staticImage } from '@/lib/images'

describe('cover sizes', () => {
  const landscape = { width: 1200, height: 800 }

  it('scales each width by how much wider the photograph is than its frame', () => {
    expect(coverSizes('(min-width: 1440px) 310px, (min-width: 1080px) 23vw, 46vw', landscape)).toBe(
      '(min-width: 1440px) 465px, (min-width: 1080px) 35vw, 69vw',
    )
  })

  it('takes the frame’s own shape into account', () => {
    // A 3 : 2 photograph in a 4 : 3 frame is drawn an eighth wider than the frame.
    expect(coverSizes('92vw', landscape, 4 / 3)).toBe('104vw')
    expect(coverSizes('92vw', landscape, 3 / 2)).toBe('92vw')
  })

  it('wraps other lengths in calc() and keeps every media condition', () => {
    expect(coverSizes('(min-width: 768px) and (max-width: 1079px) calc(50vw - 24px), 100vw', landscape)).toBe(
      '(min-width: 768px) and (max-width: 1079px) calc(calc(50vw - 24px) * 1.5), 150vw',
    )
  })

  it('leaves photographs no wider than the frame alone', () => {
    const sizes = '(min-width: 1440px) 245px, 46vw'
    expect(coverSizes(sizes, { width: 1200, height: 1800 })).toBe(sizes)
    expect(coverSizes(sizes, { width: 400, height: 400 })).toBe(sizes)
    expect(coverSizes(sizes, { width: 0, height: 0 })).toBe(sizes)
  })

  it('reads the dimensions of a graded photograph', () => {
    expect(staticImage('/images/fabrics/loden.jpg')).toEqual({ src: '/images/fabrics/loden.jpg', width: 1200, height: 800 })
    expect(() => staticImage('/images/missing.jpg')).toThrow(/Unknown image/)
  })
})
