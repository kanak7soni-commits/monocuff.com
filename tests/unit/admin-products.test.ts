import { describe, expect, it } from 'vitest'
import {
  altTextProblem,
  detailsFieldName,
  detailsFromForm,
  imageDetailsSchema,
  ledgerReason,
  lines,
  newProductSchema,
  officePrices,
  paragraphs,
  productDetailsSchema,
  publishProblems,
  rupeesForField,
  sizeList,
  skuFor,
  slugify,
  sniffImageType,
  stockAdjustSchema,
  stockDelta,
  storedPrices,
  typedNumber,
  variantTitle,
} from '@/lib/admin-products'

describe('prices in the office', () => {
  it('keeps the price customers pay in price, and the full price aside while on sale', () => {
    expect(storedPrices(68_500_00, null)).toEqual({ price: 68_500_00, compareAtPrice: null })
    expect(storedPrices(68_500_00, 47_950_00)).toEqual({ price: 47_950_00, compareAtPrice: 68_500_00 })
    expect(officePrices({ price: 47_950_00, compareAtPrice: 68_500_00 })).toEqual({ price: 68_500_00, salePrice: 47_950_00 })
    expect(officePrices({ price: 68_500_00, compareAtPrice: null })).toEqual({ price: 68_500_00, salePrice: null })
  })

  it('writes paise back into a field in rupees with Indian grouping', () => {
    expect(rupeesForField(1_48_000_00)).toBe('1,48,000')
    expect(rupeesForField(null)).toBe('')
  })
})

describe('words', () => {
  it('makes a web address from a name', () => {
    expect(slugify('The Ink Coat')).toBe('the-ink-coat')
    expect(slugify('  Shirts & Blouses: Édition 2  ')).toBe('shirts-and-blouses-edition-2')
    expect(slugify('The Roll-neck')).toBe('the-roll-neck')
  })

  it('splits paragraphs at empty lines and points at line ends', () => {
    expect(paragraphs('One\nline wraps.\r\n\r\nTwo.\n\n\n')).toEqual(['One line wraps.', 'Two.'])
    expect(lines('- Relaxed fit\n• Horn buttons\n\n  Made in Portugal ')).toEqual(['Relaxed fit', 'Horn buttons', 'Made in Portugal'])
    expect(sizeList('XS, S,M\nL')).toEqual(['XS', 'S', 'M', 'L'])
  })

  it('names a size in words, with the colour only when there is a choice', () => {
    expect(variantTitle('The Ink Coat', 'M', 'Ink')).toBe('The Ink Coat in Ink, size M')
    expect(variantTitle('The Check Overcoat', 'L', null)).toBe('The Check Overcoat, size L')
    expect(variantTitle('The Silk Scarf', 'One size', null)).toBe('The Silk Scarf, one size')
  })
})

describe('sizes and SKUs', () => {
  it('gives a new size its SKU from the style code, the colour’s place and the size', () => {
    expect(skuFor('0412-09', 0, 'M')).toBe('0412-09-01-M')
    expect(skuFor('0901-31', 1, '7.5')).toBe('0901-31-02-75')
    expect(skuFor('0901-31', 0, 'One size')).toBe('0901-31-01-ONESIZE')
  })

  it('refuses the address the office uses and repeated sizes', () => {
    const base = { colourName: 'Ink', colourHex: '#22273a', sizes: 'S, M' }
    expect(newProductSchema.safeParse({ ...base, slug: 'new' }).success).toBe(false)
    expect(newProductSchema.safeParse({ ...base, slug: 'The Ink Coat' }).success).toBe(false)
    expect(newProductSchema.safeParse({ ...base, slug: 'the-ink-coat', sizes: 'S, s' }).error!.issues[0]!.message).toBe('Enter each size once.')
    expect(newProductSchema.parse({ ...base, slug: 'the-ink-coat' })).toEqual({ slug: 'the-ink-coat', colourName: 'Ink', colourHex: '#22273A', sizes: ['S', 'M'] })
  })
})

describe('photographs', () => {
  it('knows a file’s type by its first bytes, not its name', () => {
    expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg')
    expect(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png')
    expect(sniffImageType(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp')
    expect(sniffImageType(new TextEncoder().encode('GIF89a'))).toBeNull()
    expect(sniffImageType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg">'))).toBeNull()
  })

  it('asks for alt text that describes the photograph', () => {
    expect(altTextProblem('')).toMatch(/^Describe what the photograph shows/)
    expect(altTextProblem('DSC_0042')).toBe('Describe what the photograph shows rather than its file name.')
    expect(altTextProblem('front.webp')).toBe('Describe what the photograph shows rather than its file name.')
    expect(altTextProblem('Image')).toBe('Say what is in the photograph: who or what, the colour and the view.')
    expect(altTextProblem('A coat')).toMatch(/a little more detail/)
    expect(altTextProblem('A woman in the Ink Coat, seen full length from the front')).toBeNull()
  })
})

describe('publishing', () => {
  it('says what stands in the way of the shop', () => {
    expect(publishProblems({ hasMainImage: false, stockTotal: 0, sizes: 3, colours: 1 })).toEqual(['Add a main photograph.', 'Put at least one size in stock.'])
    expect(publishProblems({ hasMainImage: true, stockTotal: 0, sizes: 0, colours: 0 })).toEqual(['Add a colour and its sizes.'])
    expect(publishProblems({ hasMainImage: true, stockTotal: 2, sizes: 3, colours: 1 })).toEqual([])
  })
})

describe('stock adjustments', () => {
  it('turns a reason and a number into a change that cannot have the wrong sign', () => {
    expect(stockDelta('received', 3, 5)).toBe(3)
    expect(stockDelta('damaged', 2, 5)).toBe(-2)
    expect(stockDelta('count', 2, 5)).toBe(-3)
    expect(stockDelta('count', 7, 5)).toBe(2)
    expect(ledgerReason('count')).toBe('correction')
    expect(ledgerReason('received')).toBe('received')
  })
})

describe('the details form', () => {
  function form(fields: Record<string, string>) {
    const data = new FormData()
    for (const [name, value] of Object.entries(fields)) data.append(name, value)
    return data
  }
  const fields = {
    name: 'The Atelier Cape',
    fabricLine: 'in boiled wool',
    side: 'women',
    categoryId: '1',
    summary: 'A short cape in boiled wool with two horn toggles.',
    description: 'One.\n\nTwo.',
    composition: '100% wool',
    countryOfOrigin: 'Portugal',
    styleCode: '0777-01',
    sizeSystem: 'women-letter',
    hsn: '6202',
    gstKind: 'apparel',
  }

  it('reads care symbols, measurements, Complete the look and New in as the schema wants them', () => {
    const raw = detailsFromForm(
      form({
        ...fields,
        'care.dry-clean': 'on',
        'careLabel.dry-clean': 'Dry clean only',
        'care.iron-low': 'on',
        'measurements.0.label': 'Chest, laid flat',
        'measurements.0.point': 'a',
        'measurements.0.size.S': '58',
        'measurements.0.size.M': '60,5',
        'look.1': 'the-roll-neck',
        isNew: 'on',
      }),
    )
    const parsed = productDetailsSchema.parse(raw)
    expect(parsed.care).toEqual([
      { symbol: 'iron-low', label: 'Iron at low heat' },
      { symbol: 'dry-clean', label: 'Dry clean only' },
    ])
    expect(parsed.measurements).toEqual([{ label: 'Chest, laid flat', point: 'A', bySize: { S: 58, M: 60.5 } }])
    expect(parsed).toMatchObject({ completeTheLook: ['the-roll-neck'], isNew: true, description: ['One.', 'Two.'], label: null, fabricId: null })
  })

  it('names the form field a problem belongs to', () => {
    const raw = detailsFromForm(form({ ...fields, 'care.dry-clean': 'on', 'careLabel.dry-clean': 'x' }))
    expect(detailsFieldName(['care', 0, 'label'], raw)).toBe('careLabel.dry-clean')
    expect(detailsFieldName(['measurements', 2, 'point'], raw)).toBe('measurements.2.point')
    expect(detailsFieldName(['measurements', 1, 'bySize', 'M'], raw)).toBe('measurements.1.size.M')
    expect(detailsFieldName(['completeTheLook', 3], raw)).toBe('look.3')
    expect(detailsFieldName(['description', 0], raw)).toBe('description')
    expect(detailsFieldName(['summary'], raw)).toBe('summary')
  })

  it('needs a fixed GST rate when the rate is fixed, and the model’s height and size together', () => {
    const fixed = productDetailsSchema.safeParse(detailsFromForm(form({ ...fields, gstKind: 'fixed', gstRate: '' })))
    expect(fixed.error!.issues.map((i) => i.path.join('.'))).toContain('gstRate')
    const model = productDetailsSchema.safeParse(detailsFromForm(form({ ...fields, modelSize: 'S' })))
    expect(model.error!.issues[0]).toMatchObject({ path: ['modelHeight'] })
  })

  it('reads "56 cm" and "177" as staff type them, and explains anything else in plain words', () => {
    expect(typedNumber('56 cm')).toBe(56)
    expect(typedNumber(' 60,5 ')).toBe(60.5)
    expect(typedNumber('')).toBeUndefined()
    expect(typedNumber('17a')).toBeNull()
    const ok = productDetailsSchema.parse(
      detailsFromForm(form({ ...fields, modelHeight: '177', modelSize: 'S', 'measurements.0.label': 'Chest', 'measurements.0.point': 'A', 'measurements.0.size.S': '56 cm' })),
    )
    expect(ok.modelHeight).toBe(177)
    expect(ok.measurements[0]!.bySize).toEqual({ S: 56 })

    const raw = detailsFromForm(
      form({
        ...fields,
        modelHeight: '17a',
        modelSize: 'S',
        gstKind: 'fixed',
        gstRate: 'twelve',
        fabricId: 'x',
        'measurements.0.label': 'Chest',
        'measurements.0.point': 'A',
        'measurements.0.size.S': 'wide',
        'measurements.1.label': 'Length',
        'measurements.1.point': 'B',
      }),
    )
    const refused = productDetailsSchema.safeParse(raw)
    const messages = Object.fromEntries(refused.error!.issues.map((i) => [detailsFieldName(i.path, raw), i.message]))
    expect(messages).toEqual({
      modelHeight: 'Enter the height in whole centimetres, for example 177.',
      gstRate: 'Enter the GST rate in whole per cent, for example 18.',
      fabricId: 'Choose a fabric from the list, or None.',
      'measurements.0.size.S': 'Enter centimetres in figures, for example 56 or 56.5.',
      'measurements.1.label': 'Enter the measurement in at least one size, or empty the row.',
    })
    // Never the schema's own words ("Invalid input", "expected number, received NaN").
    for (const message of Object.values(messages)) expect(message).not.toMatch(/invalid|expected|NaN/i)
  })
})

describe('photograph and stock forms', () => {
  it('explain a colour or size that cannot be read in words', () => {
    const image = imageDetailsSchema.safeParse({ alt: 'A woman in the Ink Coat seen from the front by a window', role: 'main', colourId: 'abc' })
    expect(image.error!.issues[0]).toMatchObject({ path: ['colourId'], message: 'Choose one of the product’s colours, or All colours.' })
    expect(imageDetailsSchema.parse({ alt: 'A woman in the Ink Coat seen from the front by a window', role: 'main', colourId: '' }).colourId).toBeNull()
    const stock = stockAdjustSchema.safeParse({ variantId: 'abc', reason: 'received', quantity: '2' })
    expect(stock.error!.issues[0]).toMatchObject({ path: ['variantId'], message: 'Please reload the page.' })
  })
})
