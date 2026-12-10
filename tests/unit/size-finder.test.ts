/**
 * Find your size (SizeGuide board) and the gallery's grid: the recommendation from the size
 * usually worn and the fit preferred, where a long garment falls for a height, how each point on
 * the drawing is measured, and how photographs fill the two-column grid without holes.
 */
import { describe, expect, it } from 'vitest'
import {
  defaultHeightBand,
  garmentLength,
  hasSizeFinder,
  HEIGHT_BANDS,
  lengthNote,
  measurePointNote,
  recommendSize,
  usualSizeOptions,
} from '@/lib/size-chart'
import { arrangeGallery, frameKind } from '@/ui/ProductGallery/layout'

const SIZES = ['S', 'M', 'L', 'XL', 'XXL', '3XL']
/** The Oxford Shirt in white as seeded: L is low and 3XL is sold out. */
const WHITE_STOCK = { S: 4, M: 6, L: 2, XL: 5, XXL: 3, '3XL': 0 }

describe('size recommendation', () => {
  it('takes the usual size for a regular fit, one down for closer and one up for relaxed', () => {
    expect(recommendSize({ sizes: SIZES, usual: 'M', fit: 'regular' })).toEqual({ size: 'M', title: 'We recommend size M.' })
    expect(recommendSize({ sizes: SIZES, usual: 'M', fit: 'closer' })?.size).toBe('S')
    expect(recommendSize({ sizes: SIZES, usual: 'M', fit: 'relaxed' })?.size).toBe('L')
  })

  it('stays within the sizes made', () => {
    expect(recommendSize({ sizes: SIZES, usual: 'S', fit: 'closer' })?.size).toBe('S')
    expect(recommendSize({ sizes: SIZES, usual: '3XL', fit: 'relaxed' })?.size).toBe('3XL')
    expect(recommendSize({ sizes: SIZES, usual: '4XL', fit: 'regular' })).toBeNull()
  })

  it('says when the size recommended is low', () => {
    expect(recommendSize({ sizes: SIZES, usual: 'M', fit: 'relaxed', stock: WHITE_STOCK })?.title).toBe(
      'We recommend size L. Only 2 left.',
    )
  })

  it('offers the nearest size in stock when the one recommended is sold out, towards the usual size', () => {
    expect(recommendSize({ sizes: SIZES, usual: 'XXL', fit: 'relaxed', stock: WHITE_STOCK })).toEqual({
      size: 'XXL',
      title: 'Size 3XL is sold out, so we recommend size XXL.',
    })
    // L is the size for a closer fit; M and XL are as near, and XL is the shopper's usual size.
    expect(recommendSize({ sizes: SIZES, usual: 'XL', fit: 'closer', stock: { ...WHITE_STOCK, L: 0 } })).toEqual({
      size: 'XL',
      title: 'Size L is sold out, so we recommend size XL.',
    })
    // As near either way: the smaller size.
    expect(recommendSize({ sizes: SIZES, usual: 'L', fit: 'regular', stock: { ...WHITE_STOCK, L: 0 } })?.size).toBe('M')
  })

  it('recommends nothing when every size has gone', () => {
    expect(recommendSize({ sizes: SIZES, usual: 'M', fit: 'regular', stock: { S: 0, M: 0, L: 0, XL: 0, XXL: 0, '3XL': 0 } })).toBeNull()
  })

  it('works along sizes the office renamed or added too', () => {
    const own = ['38', '40', '42', '44']
    expect(recommendSize({ sizes: own, usual: '40', fit: 'relaxed' })?.title).toBe('We recommend size 42.')
  })

  it('offers the finder for shirt sizes on a scale, not for one size or a single size', () => {
    expect(hasSizeFinder('shirt', SIZES)).toBe(true)
    expect(hasSizeFinder('shirt', ['M', 'L'])).toBe(true)
    expect(hasSizeFinder('one-size', ['One size'])).toBe(false)
    expect(hasSizeFinder('shirt', ['M'])).toBe(false)
  })

  it('names each usual size with its Indian size, and leaves sizes the chart lacks without one', () => {
    expect(usualSizeOptions('shirt', ['S', 'M'])).toEqual([
      { size: 'S', note: '38' },
      { size: 'M', note: '40' },
    ])
    expect(usualSizeOptions('shirt', ['4XL'])).toEqual([{ size: '4XL', note: null }])
    expect(usualSizeOptions('one-size', ['One size'])).toEqual([{ size: 'One size', note: null }])
  })
})

describe('where a long garment falls', () => {
  it('matches the SizeGuide board for a long coat', () => {
    expect(lengthNote({ lengthCm: 130, heightCm: 167.5, unit: 'cm' })).toBe(
      'It will fall about 35 cm below your knee, just above the ankle.',
    )
    expect(lengthNote({ lengthCm: 130, heightCm: 167.5, unit: 'in' })).toBe(
      'It will fall about 14 in below your knee, just above the ankle.',
    )
  })

  it('places the hem at the calf, at the knee or above it', () => {
    expect(lengthNote({ lengthCm: 118, heightCm: 167.5, unit: 'cm' })).toBe('It will fall about 23 cm below your knee, at the lower calf.')
    expect(lengthNote({ lengthCm: 118, heightCm: 177.5, unit: 'cm' })).toBe('It will fall about 18 cm below your knee, at mid-calf.')
    expect(lengthNote({ lengthCm: 112, heightCm: 177.5, unit: 'cm' })).toBe('It will fall about 12 cm below your knee, at the upper calf.')
    expect(lengthNote({ lengthCm: 104, heightCm: 177.5, unit: 'cm' })).toBe('It will finish just below your knee.')
    expect(lengthNote({ lengthCm: 104, heightCm: 182.5, unit: 'cm' })).toBe('It will finish at your knee.')
    expect(lengthNote({ lengthCm: 90, heightCm: 177.5, unit: 'cm' })).toBe('It will finish about 10 cm above your knee.')
  })

  it('suggests shortening a hem that would reach the ankle', () => {
    expect(lengthNote({ lengthCm: 130, heightCm: 156, unit: 'cm' })).toBe(
      'It will reach your ankle. We suggest shortening the hem by about 9 cm.',
    )
  })

  it('says nothing for pieces that finish well above the knee', () => {
    expect(lengthNote({ lengthCm: 70, heightCm: 177.5, unit: 'cm' })).toBeNull()
  })

  it('finds the length among the garment’s measurements', () => {
    const measurements = [
      { label: 'Chest, measured flat', point: 'A', bySize: { S: 56 } },
      { label: 'Length from the shoulder', point: 'B', bySize: { S: 118 } },
    ]
    expect(garmentLength(measurements)?.point).toBe('B')
    expect(garmentLength([measurements[0]!])).toBeNull()
    expect(garmentLength(null)).toBeNull()
  })

  it('starts from a typical height for men', () => {
    expect(defaultHeightBand().label).toBe('5 ft 9 in to 5 ft 11 in (175 to 180 cm)')
    // Feet and inches first, centimetres in brackets, in order.
    for (const band of HEIGHT_BANDS) expect(band.label).toMatch(/^(Under |Over )?\d ft \d+ in( to \d ft \d+ in)? \(\d+( to \d+)? cm\)$/)
  })
})

describe('how each point on the drawing is measured', () => {
  it('describes the points the boards name, and leaves others to their own label', () => {
    expect(measurePointNote('Chest, laid flat')).toEqual({ name: 'Chest', text: 'across the front, from armpit to armpit.' })
    expect(measurePointNote('Length, centre back')?.text).toBe('from the centre back of the collar to the hem.')
    expect(measurePointNote('Length from the shoulder')?.text).toBe('from the top of the shoulder, beside the collar, to the hem.')
    expect(measurePointNote('Sleeve, from the shoulder seam')?.text).toBe('from the shoulder seam to the end of the cuff.')
    expect(measurePointNote('Sleeve, shoulder seam to hem')?.text).toBe('from the shoulder seam to the hem of the sleeve.')
    expect(measurePointNote('Shoulder, seam to seam')?.name).toBe('Shoulder')
    expect(measurePointNote('Rise')).toBeNull()
  })
})

describe('gallery grid', () => {
  const portrait = (name: string, role = 'gallery') => ({ name, width: 1600, height: 2400, role })
  const landscape = (name: string, role = 'gallery') => ({ name, width: 1600, height: 1067, role })
  const flat = { name: 'flat', width: 340, height: 440, role: 'flat' }
  const names = (images: { name: string }[]) => images.map((i) => i.name)

  it('runs landscape photographs across both columns, but keeps fabric close-ups in a cell', () => {
    expect(frameKind(portrait('a'))).toBe('cell')
    expect(frameKind(landscape('b'))).toBe('wide')
    expect(frameKind(landscape('c', 'detail'))).toBe('cell')
    expect(frameKind(flat)).toBe('flat')
  })

  it('lays out the Product board: four cells, the coat worn closed across both, the drawing beside the measurements', () => {
    const board = [portrait('front', 'main'), portrait('full'), portrait('back'), landscape('fabric', 'detail'), landscape('closed'), flat]
    expect(arrangeGallery(board, true)).toEqual({ images: board, flatLayout: 'beside' })
  })

  it('holds a landscape photograph back until the row before it is full', () => {
    const given = [portrait('a', 'main'), landscape('wide'), portrait('b'), portrait('c')]
    expect(names(arrangeGallery(given, false).images)).toEqual(['a', 'b', 'wide', 'c'])
  })

  it('puts the drawing in the free cell, with the measurements below, when the photographs leave one', () => {
    const given = [portrait('a', 'main'), portrait('b'), portrait('c'), flat]
    expect(arrangeGallery(given, true)).toEqual({ images: given, flatLayout: 'below' })
    expect(arrangeGallery(given, false).flatLayout).toBe('cell')
    expect(arrangeGallery([portrait('a')], true).flatLayout).toBeNull()
  })

  it('fills the free cell with the drawing before a landscape photograph that was waiting', () => {
    const given = [portrait('a', 'main'), portrait('b'), portrait('c'), landscape('wide'), flat]
    expect(names(arrangeGallery(given, true).images)).toEqual(['a', 'b', 'c', 'flat', 'wide'])
  })
})
