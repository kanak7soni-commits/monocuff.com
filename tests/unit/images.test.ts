/**
 * Image `sizes` for photographs cropped to fill a frame of another shape: the fabric swatches are
 * 3 : 2 photographs shown in square frames, so the file fetched has to be wider than the frame.
 */
import { describe, expect, it } from 'vitest'
import { coverSizes, staticImage } from '@/lib/images'
import { CELL_SIZES, cellSizes } from '@/ui/ProductGallery/layout'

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

  it('takes a frame shape per width where the layout changes it', () => {
    // The journal's third tile of three: square from 1080 px, 4 : 5 on tablets, 3 : 2 across a phone.
    expect(coverSizes('(min-width: 1440px) 421px, (min-width: 1080px) 30vw, (min-width: 768px) 30vw, 92vw', landscape, [1, 1, 4 / 5, 3 / 2])).toBe(
      '(min-width: 1440px) 632px, (min-width: 1080px) 45vw, (min-width: 768px) 57vw, 92vw',
    )
    // The last shape stands for the entries after it; a frame as wide as the photograph changes nothing.
    expect(coverSizes('(min-width: 1080px) 45vw, 44vw', landscape, [3 / 2])).toBe('(min-width: 1080px) 45vw, 44vw')
    expect(coverSizes('(min-width: 1080px) 45vw, 44vw', landscape, [3 / 2, 4 / 5])).toBe('(min-width: 1080px) 45vw, 83vw')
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
    expect(staticImage('/images/editorial/loden-folded.jpg')).toEqual({ src: '/images/editorial/loden-folded.jpg', width: 1200, height: 800 })
    expect(staticImage('/images/fabrics/oxford-cotton.jpg')).toEqual({ src: '/images/fabrics/oxford-cotton.jpg', width: 1200, height: 1200 })
    expect(staticImage('/images/products/the-oxford-shirt/sky-front.jpg')).toEqual({ src: '/images/products/the-oxford-shirt/sky-front.jpg', width: 1600, height: 2000 })
    expect(() => staticImage('/images/missing.jpg')).toThrow(/Unknown image/)
  })
})

describe('product photographs', () => {
  it('fetches a landscape photograph on a 2 : 3 product card wide enough to stay sharp', () => {
    // The Driving Gloves are a 3 : 2 still life: in a 2 : 3 card they are drawn 2.25 times its width.
    expect(coverSizes('(min-width: 1440px) 310px, (min-width: 1080px) 23vw, (min-width: 768px) 31vw, 46vw', { width: 1600, height: 1067 }, 2 / 3)).toBe(
      '(min-width: 1440px) 698px, (min-width: 1080px) 52vw, (min-width: 768px) 70vw, 104vw',
    )
  })

  it('sizes a close-up of the fabric for the gallery cell it fills, at each width', () => {
    // A 4 : 3 close-up: twice the cell's width in the 2 : 3 cells from 1080 px, 1.78 times in the 3 : 4 frame below.
    expect(cellSizes({ width: 1600, height: 1200 })).toBe(
      '(min-width: 1440px) 760px, (min-width: 1080px) 54vw, (min-width: 768px) 86vw, calc(calc(100vw - 68px) * 1.778)',
    )
  })

  it('leaves a portrait photograph’s cell as it is', () => {
    expect(cellSizes({ width: 1067, height: 1600 })).toBe(CELL_SIZES)
    expect(cellSizes({ width: 1067, height: 1600 }, '(min-width: 1080px) 300px, 50vw')).toBe('(min-width: 1080px) 300px, 50vw')
  })
})
