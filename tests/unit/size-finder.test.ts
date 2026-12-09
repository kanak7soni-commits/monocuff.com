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

const LETTERS = ['XS', 'S', 'M', 'L', 'XL']
/** The Ink Coat in Ink on the boards: M is low and L is sold out. */
const INK_STOCK = { XS: 4, S: 6, M: 2, L: 0, XL: 3 }

describe('size recommendation', () => {
  it('takes the usual size for a regular fit, one down for closer and one up for relaxed', () => {
    expect(recommendSize({ sizes: LETTERS, usual: 'S', fit: 'regular' })).toEqual({ size: 'S', title: 'We recommend size S.' })
    expect(recommendSize({ sizes: LETTERS, usual: 'S', fit: 'closer' })?.size).toBe('XS')
    expect(recommendSize({ sizes: LETTERS, usual: 'S', fit: 'relaxed' })?.size).toBe('M')
  })

  it('stays within the sizes made', () => {
    expect(recommendSize({ sizes: LETTERS, usual: 'XS', fit: 'closer' })?.size).toBe('XS')
    expect(recommendSize({ sizes: LETTERS, usual: 'XL', fit: 'relaxed' })?.size).toBe('XL')
    expect(recommendSize({ sizes: LETTERS, usual: 'XXL', fit: 'regular' })).toBeNull()
  })

  it('says when the size recommended is low', () => {
    expect(recommendSize({ sizes: LETTERS, usual: 'S', fit: 'relaxed', stock: INK_STOCK })?.title).toBe(
      'We recommend size M. Only 2 left.',
    )
  })

  it('offers the nearest size in stock when the one recommended is sold out, towards the usual size', () => {
    expect(recommendSize({ sizes: LETTERS, usual: 'M', fit: 'relaxed', stock: INK_STOCK })).toEqual({
      size: 'M',
      title: 'Size L is sold out, so we recommend size M. Only 2 left.',
    })
    expect(recommendSize({ sizes: LETTERS, usual: 'XL', fit: 'closer', stock: INK_STOCK })).toEqual({
      size: 'XL',
      title: 'Size L is sold out, so we recommend size XL.',
    })
    // As near either way: the smaller size.
    expect(recommendSize({ sizes: LETTERS, usual: 'L', fit: 'regular', stock: { ...INK_STOCK, M: 5 } })?.size).toBe('M')
  })

  it('recommends nothing when every size has gone', () => {
    expect(recommendSize({ sizes: LETTERS, usual: 'S', fit: 'regular', stock: { XS: 0, S: 0, M: 0, L: 0, XL: 0 } })).toBeNull()
  })

  it('works along men’s chest sizes too', () => {
    const chest = ['36', '38', '40', '42', '44', '46']
    expect(recommendSize({ sizes: chest, usual: '40', fit: 'relaxed' })?.title).toBe('We recommend size 42.')
  })

  it('offers the finder for sizes on a scale, not for gloves or one size', () => {
    expect(hasSizeFinder('women-letter', LETTERS)).toBe(true)
    expect(hasSizeFinder('men-chest', ['38', '40'])).toBe(true)
    expect(hasSizeFinder('men-letter', ['S', 'M', 'L'])).toBe(true)
    expect(hasSizeFinder('glove', ['7', '8'])).toBe(false)
    expect(hasSizeFinder('one-size', ['One size'])).toBe(false)
    expect(hasSizeFinder('women-letter', ['S'])).toBe(false)
  })

  it('names each usual size with its equivalent', () => {
    expect(usualSizeOptions('women-letter', ['XS', 'S'])).toEqual([
      { size: 'XS', note: 'UK 6' },
      { size: 'S', note: 'UK 8' },
    ])
    expect(usualSizeOptions('men-chest', ['40'])).toEqual([{ size: '40', note: 'EU 50' }])
    expect(usualSizeOptions('men-letter', ['M'])).toEqual([{ size: 'M', note: '38–40 in' }])
  })
})

describe('where a long garment falls', () => {
  it('matches the SizeGuide board for the Ink Coat', () => {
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

  it('starts from a typical height for women’s and men’s sizes', () => {
    expect(defaultHeightBand('women-letter').label).toBe('5 ft 5 in to 5 ft 7 in (165 to 170 cm)')
    expect(defaultHeightBand('men-chest').label).toBe('5 ft 9 in to 5 ft 11 in (175 to 180 cm)')
    // Feet and inches first, centimetres in brackets, in order.
    for (const band of HEIGHT_BANDS) expect(band.label).toMatch(/^(Under |Over )?\d ft \d+ in( to \d ft \d+ in)? \(\d+( to \d+)? cm\)$/)
  })
})

describe('how each point on the drawing is measured', () => {
  it('describes the points the boards name, and leaves others to their own label', () => {
    expect(measurePointNote('Chest, measured flat')).toEqual({ name: 'Chest', text: 'across the front, from armpit to armpit.' })
    expect(measurePointNote('Length, centre back')?.text).toBe('from the centre back of the collar to the hem.')
    expect(measurePointNote('Length from the shoulder')?.text).toBe('from the top of the shoulder, beside the collar, to the hem.')
    expect(measurePointNote('Sleeve from the shoulder seam')?.text).toBe('from the shoulder seam to the end of the cuff.')
    expect(measurePointNote('Shoulder width')?.name).toBe('Shoulder')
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
