/**
 * The rules behind the product page and the wishlist: the woven "Made in" label, garment words,
 * breadcrumbs, the care label, the photographs for a colour, the model's note, the delivery and
 * returns wording, how the gallery names its frames, and where the Ink Coat falls for the size finder.
 */
import { describe, expect, it } from 'vitest'
import { PRODUCTS } from '@/server/data/catalogue'
import { recommendSize, lengthNote, measurePointNote } from '@/lib/size-chart'
import {
  careLabelLines,
  careSummary,
  deliveryParagraphs,
  galleryForColour,
  garmentWord,
  madeInLabel,
  netQuantity,
  productCrumbs,
  withModelNote,
} from '@/lib/product-page'
import { frameNames, photoPosition } from '@/ui/ProductGallery/layout'
import { startingSettings } from '@/lib/site/starting-settings'

describe('madeInLabel', () => {
  it('names the country as the woven label does', () => {
    expect(madeInLabel('Portugal')).toBe('Made in Portugal')
    expect(madeInLabel('Italy')).toBe('Made in Italy')
    expect(madeInLabel('United Kingdom')).toBe('Made in the UK')
  })
})

describe('garmentWord', () => {
  it('calls each piece what the size guide calls it', () => {
    expect(garmentWord('coats-jackets', 'women-letter')).toBe('Coat')
    expect(garmentWord('knitwear', 'men-letter')).toBe('Jumper')
    expect(garmentWord('dresses', 'women-letter')).toBe('Dress')
    expect(garmentWord('accessories', 'glove')).toBe('Gloves')
    expect(garmentWord('accessories', 'one-size')).toBe('Garment')
  })
})

describe('productCrumbs', () => {
  it('reads "Women / Coats & jackets / The Ink Coat", the product last and unlinked', () => {
    expect(productCrumbs({ name: 'The Ink Coat', side: 'women', category: { slug: 'coats-jackets', name: 'Coats & jackets' } })).toEqual([
      { label: 'Women', href: '/women' },
      { label: 'Coats & jackets', href: '/women/coats-jackets' },
      { label: 'The Ink Coat', href: undefined },
    ])
  })

  it('puts a men’s piece under Men and a unisex piece under Women', () => {
    expect(productCrumbs({ name: 'The Reading Coat', side: 'men', category: { slug: 'coats-jackets', name: 'Coats & jackets' } })[1]).toEqual({
      label: 'Coats & jackets',
      href: '/men/coats-jackets',
    })
    expect(productCrumbs({ name: 'The Driving Gloves', side: 'unisex', category: { slug: 'accessories', name: 'Accessories' } })[0]).toEqual({
      label: 'Women',
      href: '/women',
    })
  })
})

describe('the care label', () => {
  const ink = PRODUCTS.find((p) => p.slug === 'the-ink-coat')!.details

  it('summarises care as the Product board does', () => {
    expect(careSummary(ink.care)).toBe('Dry clean only')
    expect(careSummary([{ symbol: 'hand-wash', label: 'Hand wash cold' }, { symbol: 'do-not-bleach', label: 'Do not bleach' }])).toBe('Hand wash cold')
    expect(careSummary([])).toBeNull()
  })

  it('prints the fibres on the satin label', () => {
    expect(careLabelLines(ink)).toEqual(['100% virgin wool', 'Lining 100% cupro'])
    expect(careLabelLines({ composition: '100% lambswool.' })).toEqual(['100% lambswool'])
    // A lining described in words ("Sleeves and yoke in…") stays off the narrow label.
    expect(careLabelLines({ composition: 'x', outer: '100% wool loden', lining: 'Sleeves and yoke in 100% cupro' })).toEqual(['100% wool loden'])
  })
})

describe('galleryForColour', () => {
  const photos = [
    { src: 'ink-front', colourId: 1 },
    { src: 'ink-back', colourId: 1 },
    { src: 'loden-front', colourId: 2 },
    { src: 'drawing', colourId: null, role: 'flat' },
  ]

  it('shows a colour’s own photographs and the drawing', () => {
    expect(galleryForColour(photos, 2, [1, 2, 3])).toEqual({
      images: [photos[2], photos[3]],
      shownColourId: null,
    })
  })

  it('shows the first photographed colour for a colour with none, and says which', () => {
    expect(galleryForColour(photos, 3, [1, 2, 3])).toEqual({
      images: [photos[0], photos[1], photos[3]],
      shownColourId: 1,
    })
  })

  it('shows everything when no photograph is tied to a colour', () => {
    const loose = [{ src: 'a', colourId: null }, { src: 'b' }]
    expect(galleryForColour(loose, 5, [5])).toEqual({ images: loose, shownColourId: null })
  })
})

describe('withModelNote', () => {
  it('adds the model to the first photograph’s caption, skipping close-ups and the drawing', () => {
    const images = [
      { src: 'fabric', role: 'detail', caption: 'The fabric, up close.' },
      { src: 'front', role: 'gallery', caption: 'From the front.' },
      { src: 'flat', role: 'flat', caption: null },
    ]
    const out = withModelNote(images, 'The model is 5 ft 10 in (177 cm) and wears size S.')
    expect(out.map((i) => i.caption)).toEqual([
      'The fabric, up close.',
      'From the front. The model is 5 ft 10 in (177 cm) and wears size S.',
      null,
    ])
    expect(withModelNote(images, null)).toEqual(images)
  })
})

describe('deliveryParagraphs', () => {
  it('states delivery, express, returns and cash on delivery for the price', () => {
    const [delivery, returns, cod] = deliveryParagraphs(68_500_00, 'Coat', startingSettings)
    expect(delivery).toBe(
      'Free delivery across India, in 3 to 5 working days to most PIN codes. Express next-day delivery is available in Mumbai, Delhi NCR and Bengaluru for ₹750 when you order by 1 pm.',
    )
    expect(returns).toBe('Free returns within 30 days, with doorstep pickup. We refund to your original payment method within 5 to 7 working days of receiving the coat.')
    expect(cod).toBe('Cash on delivery is not available on orders above ₹50,000.')
    expect(deliveryParagraphs(8_900_00, 'Gloves', startingSettings)[2]).toBe('Cash on delivery is available on orders up to ₹50,000.')
    expect(deliveryParagraphs(8_900_00, 'Gloves', startingSettings)[1]).toContain('of receiving the gloves.')
    expect(deliveryParagraphs(8_900_00, 'Garment', startingSettings)[1]).toContain('of receiving it.')
  })

  it('never uses an exclamation mark or a middot', () => {
    for (const line of deliveryParagraphs(68_500_00, 'Coat', startingSettings)) expect(line).not.toMatch(/[!·]/)
  })
})

describe('netQuantity', () => {
  it('counts gloves in pairs', () => {
    expect(netQuantity('glove')).toBe('1 pair')
    expect(netQuantity('women-letter')).toBe('1 unit')
  })
})

describe('the gallery names its frames', () => {
  const frames = [{ role: 'gallery' }, { role: 'main' }, { role: 'detail' }, { role: 'flat' }]

  it('counts photographs among photographs and names the drawing as a drawing', () => {
    expect(frameNames(frames)).toEqual(['Photograph 1 of 3', 'Photograph 2 of 3', 'Photograph 3 of 3', 'Technical drawing'])
    expect(photoPosition(frames, 1)).toEqual({ number: 2, of: 3 })
    expect(photoPosition(frames, 3)).toBeNull()
  })
})

describe('the Ink Coat in the size finder, with the boards’ measurements', () => {
  const ink = PRODUCTS.find((p) => p.slug === 'the-ink-coat')!
  const length = (size: string) => ink.details.measurements!.find((m) => m.point === 'B')!.bySize[size]!

  it('measures the points the drawing marks, as the size guide explains them', () => {
    expect(ink.details.measurements!.map((m) => measurePointNote(m.label)?.name)).toEqual(['Chest', 'Length', 'Sleeve'])
    expect(measurePointNote('Length, centre back')?.text).toBe('from the centre back of the collar to the hem.')
  })

  it('falls about 35 cm below the knee for 5 ft 5 in to 5 ft 7 in in size S, as on the SizeGuide board', () => {
    expect(lengthNote({ lengthCm: length('S'), heightCm: 167.5, unit: 'cm' })).toBe('It will fall about 35 cm below your knee, just above the ankle.')
  })

  it('falls to the model’s lower calf, about 30 cm below the knee', () => {
    expect(lengthNote({ lengthCm: length('S'), heightCm: 177, unit: 'cm' })).toBe('It will fall about 30 cm below your knee, at the lower calf.')
  })

  it('suggests shortening for a short wearer, and finishes on the calf for a tall one', () => {
    expect(lengthNote({ lengthCm: length('XS'), heightCm: 156, unit: 'cm' })).toMatch(/^It will reach your ankle\. We suggest shortening the hem by about \d+ cm\.$/)
    expect(lengthNote({ lengthCm: length('XL'), heightCm: 193, unit: 'cm' })).toMatch(/below your knee, at (mid-calf|the lower calf|the upper calf)\.$/)
  })

  it('recommends an available size around L, which is sold out in Ink', () => {
    const stock = Object.fromEntries(ink.sizes.map((size, i) => [size, ink.colours[0]!.stock[i]!]))
    expect(recommendSize({ sizes: ink.sizes, usual: 'M', fit: 'relaxed', stock })?.title).toBe('Size L is sold out, so we recommend size M. Only 2 left.')
  })
})
