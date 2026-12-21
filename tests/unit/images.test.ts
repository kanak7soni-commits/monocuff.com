/**
 * Image `sizes` for photographs cropped to fill a frame of another shape: the fabric swatches are
 * 3 : 2 photographs shown in square frames, so the file fetched has to be wider than the frame.
 */
import { describe, expect, it } from 'vitest'
import { photoCredit } from '@/content/campaign'
import { coverSizes, ILLUSTRATION_NOTE, isIllustration, staticImage, storyHeroSizes } from '@/lib/images'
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

  it('sizes a journal story’s opening photograph for the phone’s 4 : 3 crop', () => {
    // The guides' 3 : 2 photographs: wider than the 4 : 3 frame on phones, narrower than the frames from 768 px.
    expect(storyHeroSizes({ width: 2400, height: 1600 })).toBe('(min-width: 1440px) 1312px, (min-width: 768px) 92vw, 104vw')
    // A portrait photograph is cropped top and bottom everywhere, so the page's widths stand.
    expect(storyHeroSizes({ width: 1600, height: 2000 })).toBe('(min-width: 1440px) 1312px, (min-width: 768px) 92vw, 92vw')
    // A panorama is wider than even the desktop frame.
    expect(storyHeroSizes({ width: 3000, height: 1000 })).toBe('(min-width: 1440px) 2041px, (min-width: 768px) 165vw, 207vw')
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
    expect(staticImage('/images/editorial/linen-shirts-on-wooden-hangers.jpg')).toEqual({ src: '/images/editorial/linen-shirts-on-wooden-hangers.jpg', width: 2000, height: 1333 })
    expect(staticImage('/images/editorial/folded-shirts-on-shelves.jpg')).toEqual({ src: '/images/editorial/folded-shirts-on-shelves.jpg', width: 1600, height: 2000 })
    expect(staticImage('/images/fabrics/oxford-cotton.jpg')).toEqual({ src: '/images/fabrics/oxford-cotton.jpg', width: 1200, height: 1200 })
    expect(staticImage('/images/products/the-oxford-shirt/sky-front.jpg')).toEqual({ src: '/images/products/the-oxford-shirt/sky-front.jpg', width: 1600, height: 2000 })
    expect(() => staticImage('/images/missing.jpg')).toThrow(/Unknown image/)
  })
})

describe('product photographs', () => {
  it('fetches a landscape photograph on a 4 : 5 product card wide enough to stay sharp', () => {
    // A 3 : 2 still life in the 4 : 5 card is drawn about 1.87 times the card's width.
    expect(coverSizes('(min-width: 1440px) 310px, (min-width: 1080px) 23vw, (min-width: 768px) 31vw, 46vw', { width: 1600, height: 1067 }, 4 / 5)).toBe(
      '(min-width: 1440px) 581px, (min-width: 1080px) 44vw, (min-width: 768px) 59vw, 87vw',
    )
  })

  it('sizes a close-up of the fabric for the gallery cell it fills, at each width', () => {
    // A 4 : 3 close-up: 1.67 times the cell's width in the gallery's 4 : 5 frames, at every width.
    expect(cellSizes({ width: 1600, height: 1200 })).toBe(
      '(min-width: 1440px) 634px, (min-width: 1080px) 46vw, (min-width: 768px) 81vw, calc(calc(100vw - 68px) * 1.667)',
    )
  })

  it('leaves a portrait photograph’s cell as it is: a 4 : 5 product image fills its frame exactly', () => {
    expect(cellSizes({ width: 1600, height: 2000 })).toBe(CELL_SIZES)
    expect(cellSizes({ width: 1067, height: 1600 })).toBe(CELL_SIZES)
    expect(cellSizes({ width: 1067, height: 1600 }, '(min-width: 1080px) 300px, 50vw')).toBe('(min-width: 1080px) 300px, 50vw')
  })
})

describe('generated stand-ins say they are illustrations (STITCHFORD.md §2.7)', () => {
  it('knows the store’s own flat-lays and swatches from drawings and photographs', () => {
    expect(isIllustration('/images/products/the-oxford-shirt/sky-front.jpg')).toBe(true)
    expect(isIllustration('/images/products/the-denim-shirt/indigo-collar.jpg')).toBe(true)
    expect(isIllustration('/images/fabrics/denim.jpg')).toBe(true)
    // The technical drawing is a drawing by design; the editorial pictures are photographs.
    expect(isIllustration('/images/products/the-oxford-shirt/flat.svg')).toBe(false)
    expect(isIllustration('/images/editorial/fastening-a-shirt-cuff.jpg')).toBe(false)
    // A photograph uploaded in the office is not in the built-in list.
    expect(isIllustration('/uploads/products/oxford-sky.jpg')).toBe(false)
    expect(isIllustration('https://abc.public.blob.vercel-storage.com/oxford.jpg')).toBe(false)
  })

  it('ends a built-in picture’s caption with the note, or with its photographer', () => {
    expect(ILLUSTRATION_NOTE).toBe('An illustration until photography is ready.')
    expect(photoCredit('/images/products/the-oxford-shirt/sky-front.jpg')).toBe(ILLUSTRATION_NOTE)
    expect(photoCredit('/images/editorial/fastening-a-shirt-cuff.jpg')).toBe('Photograph by Caleb Oquendo.')
    expect(photoCredit('/images/editorial/shirting-button-and-buttonhole.jpg')).toBe('Photograph by Marek Ruczaj.')
    expect(photoCredit('/images/products/the-oxford-shirt/flat.svg')).toBeNull()
  })
})
