import { describe, expect, it } from 'vitest'
import {
  altTextProblem,
  careContradictions,
  detailsFieldName,
  detailsFromForm,
  firstColourSchema,
  hsnField,
  imageDetailsSchema,
  ledgerReason,
  lines,
  newProductSchema,
  newProductValues,
  notReadyLine,
  officePrices,
  paragraphs,
  parseRupees,
  productDetailsSchema,
  publishProblems,
  rupeesForField,
  sizeList,
  sizesFor,
  skuFor,
  slugField,
  slugify,
  sniffImageType,
  stockAdjustSchema,
  stockDelta,
  storedPrices,
  styleCodeFor,
  typedNumber,
  variantTitle,
} from '@/lib/admin-products'
import { PRODUCTS } from '@/server/data/catalogue'

describe('prices in the office', () => {
  it('keeps the price customers pay in price, and the full price aside while on sale', () => {
    expect(storedPrices(1_049_00, null)).toEqual({ price: 1_049_00, compareAtPrice: null })
    expect(storedPrices(1_049_00, 899_00)).toEqual({ price: 899_00, compareAtPrice: 1_049_00 })
    expect(officePrices({ price: 899_00, compareAtPrice: 1_049_00 })).toEqual({ price: 1_049_00, salePrice: 899_00 })
    expect(officePrices({ price: 1_049_00, compareAtPrice: null })).toEqual({ price: 1_049_00, salePrice: null })
  })

  it('reads rupees as staff type them, a comma only between thousands and lakhs', () => {
    for (const typed of ['1199', '1,199', '₹ 1,199', '1,199.00']) expect(parseRupees(typed)).toBe(1_199_00)
    expect(parseRupees('₹1,04,900')).toBe(1_04_900_00)
    // A decimal comma: ₹1,099, never ₹1,09,900.
    for (const typed of ['1099,00', '1099,0', '10,99', '1.099,00', '1099.50', '']) expect(parseRupees(typed)).toBeNull()
  })

  it('writes paise back into a field in rupees with Indian grouping', () => {
    expect(rupeesForField(1_199_00)).toBe('1,199')
    expect(rupeesForField(1_48_000_00)).toBe('1,48,000')
    expect(rupeesForField(null)).toBe('')
  })
})

describe('words', () => {
  it('makes a web address from a name', () => {
    expect(slugify('The Oxford Shirt')).toBe('the-oxford-shirt')
    expect(slugify('  Shirts & Kurtas: Édition 2  ')).toBe('shirts-and-kurtas-edition-2')
    expect(slugify('The Band-Collar Linen Shirt')).toBe('the-band-collar-linen-shirt')
  })

  it('splits paragraphs at blank lines and features at line ends', () => {
    expect(paragraphs('One, \r\non two lines.\r\n\r\nTwo.\n\n\n')).toEqual(['One,\non two lines.', 'Two.'])
    expect(lines('- Relaxed fit\n• Shell buttons\n\n  Made in India ')).toEqual(['Relaxed fit', 'Shell buttons', 'Made in India'])
    expect(sizeList('S, M,L\nXL')).toEqual(['S', 'M', 'L', 'XL'])
  })

  it('names a size in words, with the colour only when there is a choice', () => {
    expect(variantTitle('The Oxford Shirt', 'M', 'Sky')).toBe('The Oxford Shirt in Sky, size M')
    expect(variantTitle('The Denim Shirt', 'L', null)).toBe('The Denim Shirt, size L')
    expect(variantTitle('The Pocket Square', 'One size', null)).toBe('The Pocket Square, one size')
  })
})

describe('sizes and SKUs', () => {
  it('gives a new size its SKU from the style code, the colour’s place and the size', () => {
    expect(skuFor('OX-101', 0, 'M')).toBe('OX-101-01-M')
    expect(skuFor('cb-301', 1, '3XL')).toBe('CB-301-02-3XL')
    expect(skuFor('FM-401', 2, '15.5')).toBe('FM-401-03-155')
    expect(skuFor('FM-401', 0, 'One size')).toBe('FM-401-01-ONESIZE')
  })

  it('refuses the address the office uses and repeated sizes', () => {
    const base = { colourName: 'Sky', colourHex: '#a9c1d9', sizes: 'S, M' }
    expect(slugField.safeParse('new').success).toBe(false)
    expect(slugField.safeParse('The Oxford Shirt').success).toBe(false)
    expect(slugField.parse('the-oxford-shirt')).toBe('the-oxford-shirt')
    expect(firstColourSchema.safeParse({ ...base, sizes: 'S, s' }).error!.issues[0]!.message).toBe('Enter each size only once.')
    expect(firstColourSchema.parse(base)).toEqual({ colourName: 'Sky', colourHex: '#A9C1D9', sizes: ['S', 'M'] })
  })

  it('makes a style code from the name when none is typed', () => {
    expect(styleCodeFor('The Oxford Shirt', 14)).toBe('OS-14')
    expect(styleCodeFor('Kurta', 3)).toBe('KU-3')
    expect(styleCodeFor('The', 3)).toBe('P-3')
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
    expect(altTextProblem('DSC_0042')).toBe('Enter a description of the photograph, not its file name.')
    expect(altTextProblem('front.webp')).toBe('Enter a description of the photograph, not its file name.')
    expect(altTextProblem('Image')).toBe('Describe the product, its colour and the view.')
    expect(altTextProblem('A shirt')).toMatch(/^Add more detail/)
    expect(altTextProblem('The Oxford Shirt in sky, laid flat, seen from the front')).toBeNull()
  })
})

describe('publishing', () => {
  it('says what is missing before a product can be published', () => {
    const details = { fabricLine: 'in Oxford cotton', summary: 'A classic button-down in Oxford cotton.', description: ['One.'], composition: '100% cotton', countryOfOrigin: 'India', hsn: '62052000' }
    const ready = { details, price: 999_00, hasMainImage: true, sizes: 3 }
    expect(publishProblems(ready)).toEqual([])
    // Each line leads to where it is added in the office.
    const bare = publishProblems({ details: { fabricLine: '', summary: 'Too short', description: [], composition: '', countryOfOrigin: '', hsn: '' }, price: 0, hasMainImage: false, sizes: 0 })
    expect(bare).toEqual([
      { label: 'Fabric line', at: '/details#product-fabricLine' },
      { label: 'Summary', at: '/details#product-summary' },
      { label: 'Description', at: '/details#product-description' },
      { label: 'Composition', at: '/details#product-composition' },
      { label: 'Country of origin', at: '/details#product-countryOfOrigin' },
      { label: 'HSN code', at: '/details#product-hsn' },
      { label: 'Price', at: '#price' },
      { label: 'Colour with sizes', at: '#colours' },
      { label: 'Main photograph', at: '#photographs' },
    ])
    expect(notReadyLine('The Camp Shirt', bare.slice(5))).toBe('The Camp Shirt cannot be published yet. Please add its HSN code, price, colour with sizes and main photograph.')
  })
})

describe('stock adjustments', () => {
  it('turns a reason and a number into a change that cannot have the wrong sign', () => {
    expect(stockDelta('received', 3, 5)).toBe(3)
    expect(stockDelta('damaged', 2, 5)).toBe(-2)
    expect(stockDelta('count', 2, 5)).toBe(-3)
    expect(stockDelta('count', 7, 5)).toBe(2)
    // Pieces sold and not yet packed are on the shelf too, and are never put back on sale.
    expect(stockDelta('count', 10, 7, 3)).toBe(0)
    expect(stockDelta('count', 12, 7, 3)).toBe(2)
    expect(stockDelta('count', 2, 7, 3)).toBe(-7)
    expect(stockDelta('received', 3, 5, 3)).toBe(3)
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
    name: 'The Camp Shirt',
    fabricLine: 'in cotton poplin',
    side: 'men',
    categoryId: '1',
    summary: 'A short-sleeved camp shirt in cotton poplin with a straight hem.',
    description: 'One.\n\nTwo.',
    composition: '100% cotton',
    countryOfOrigin: 'India',
    styleCode: 'CB-303',
    sizeSystem: 'shirt',
    hsn: '62052000',
    gstKind: 'apparel',
  }

  it('reads care symbols, measurements, Complete the look and New in as the schema wants them', () => {
    const raw = detailsFromForm(
      form({
        ...fields,
        'care.do-not-dry-clean': 'on',
        'care.line-dry-shade': 'on',
        'careLabel.line-dry-shade': 'Dry in the shade, inside out',
        'care.iron-medium': 'on',
        'measurements.0.label': 'Chest, laid flat',
        'measurements.0.point': 'a',
        'measurements.0.size.S': '53',
        'measurements.0.size.M': '55,5',
        look: 'the-oxford-shirt',
        isNew: 'on',
      }),
    )
    const parsed = productDetailsSchema.parse(raw)
    // In the care label's order, each with its usual words unless staff wrote their own.
    expect(parsed.care).toEqual([
      { symbol: 'line-dry-shade', label: 'Dry in the shade, inside out' },
      { symbol: 'iron-medium', label: 'Iron at medium heat' },
      { symbol: 'do-not-dry-clean', label: 'Do not dry clean' },
    ])
    expect(parsed.measurements).toEqual([{ label: 'Chest, laid flat', point: 'A', bySize: { S: 53, M: 55.5 } }])
    expect(parsed).toMatchObject({ completeTheLook: ['the-oxford-shirt'], isNew: true, description: ['One.', 'Two.'], label: null, fabricId: null, side: 'men' })
  })

  it('names the form field a problem belongs to', () => {
    const raw = detailsFromForm(form({ ...fields, 'care.do-not-dry-clean': 'on', 'careLabel.do-not-dry-clean': 'x' }))
    expect(detailsFieldName(['care', 0, 'label'], raw)).toBe('careLabel.do-not-dry-clean')
    expect(detailsFieldName(['measurements', 2, 'point'], raw)).toBe('measurements.2.point')
    expect(detailsFieldName(['measurements', 1, 'bySize', 'M'], raw)).toBe('measurements.1.size.M')
    expect(detailsFieldName(['completeTheLook', 3], raw)).toBe('look.3')
    expect(detailsFieldName(['description', 0], raw)).toBe('description')
    expect(detailsFieldName(['summary'], raw)).toBe('summary')
  })

  it('names a measurement’s own row, below one that was cleared to remove it', () => {
    const raw = detailsFromForm(
      form({
        ...fields,
        // The first row is cleared ("Clear a row to remove it."), the third left as it was added.
        'measurements.0.label': '',
        'measurements.0.point': '',
        'measurements.0.size.M': '',
        'measurements.1.label': 'Chest, laid flat',
        'measurements.1.point': '5',
        'measurements.1.size.M': 'wide',
        'measurements.2.label': '',
        'measurements.3.label': 'Length',
        'measurements.3.point': 'B',
      }),
    )
    const refused = productDetailsSchema.safeParse(raw)
    expect(refused.error!.issues.map((issue) => detailsFieldName(issue.path, raw)).sort()).toEqual(['measurements.1.point', 'measurements.1.size.M', 'measurements.3.label'])
    // What is kept is the measurement alone, as before.
    const kept = productDetailsSchema.parse(detailsFromForm(form({ ...fields, 'measurements.0.label': '', 'measurements.1.label': 'Length', 'measurements.1.point': 'B', 'measurements.1.size.M': '70' })))
    expect(kept.measurements).toEqual([{ label: 'Length', point: 'B', bySize: { M: 70 } }])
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
      gstRate: 'Enter the GST rate as a whole number, for example 18.',
      fabricId: 'Choose a fabric from the list, or None.',
      'measurements.0.size.S': 'Enter the measurement in centimetres, for example 56 or 56.5.',
      'measurements.1.label': 'Enter the measurement for at least one size, or clear the row.',
    })
    // Never the schema's own words ("Invalid input", "expected number, received NaN").
    for (const message of Object.values(messages)) expect(message).not.toMatch(/invalid|expected|NaN/i)
  })
})

describe('a product’s own badge, facts, maker, pack and sharing', () => {
  const parse = (extra: Record<string, unknown>) =>
    productDetailsSchema.safeParse({ name: 'The Shirt', categoryId: 1, description: [], features: [], sizeSystem: 'shirt', gstKind: 'apparel', isNew: false, care: [], measurements: [], completeTheLook: [], ...extra })
  const problem = (extra: Record<string, unknown>) => parse(extra).error?.issues.map((i) => [i.path.join('.'), i.message])

  it('takes a badge of up to 16 characters, and never the shop’s own', () => {
    expect(parse({ label: ' limited  edition ' }).data?.label).toBe('Limited edition')
    expect(parse({ label: '' }).data?.label).toBeNull()
    expect(problem({ label: 'Made for the monsoon' })).toEqual([['label', 'Keep the badge to 16 characters.']])
    for (const label of ['Sale', 'low stock', 'Sold out']) expect(problem({ label })).toEqual([['label', 'Sale, Low stock and Sold out badges are added automatically. Enter another badge.']])
  })

  it('asks for both parts of a fact and of a maker, and for whole pieces', () => {
    expect(problem({ facts: [{ label: 'Collar', text: '' }] })).toEqual([['facts.0.text', 'Enter the detail, or remove the row.']])
    expect(problem({ facts: Array.from({ length: 7 }, () => ({ label: 'Collar', text: 'Spread' })) })).toEqual([['facts', 'Enter up to 6 details.']])
    expect(problem({ makerName: 'Kaveri Garments' })).toEqual([['makerAddress', 'Enter the address, or clear the name.']])
    expect(problem({ piecesInPack: '2.5' })?.[0]?.[0]).toBe('piecesInPack')
    expect(parse({ piecesInPack: '1' }).data?.piecesInPack).toBeUndefined()
    expect(parse({ piecesInPack: '3' }).data?.piecesInPack).toBe(3)
  })

  it('refuses a Fabric details that gives another composition, beside it', () => {
    expect(problem({ composition: '98% cotton, 2% elastane', outer: '100% cotton Oxford, woven in Ahmedabad' })).toEqual([['outer', 'Fabric details says 100% cotton Oxford, but Composition says 98% cotton, 2% elastane. Please correct one of them.']])
    expect(problem({ composition: '100% cotton', outer: '100% cotton Oxford, woven in Ahmedabad' })).toBeUndefined()
    expect(problem({ composition: '98% cotton, 2% elastane', outer: 'Woven in Ahmedabad' })).toBeUndefined()
  })

  it('reads the facts and the chosen products from the form in their order', () => {
    const data = new FormData()
    for (const [name, value] of [['facts.0.label', 'Collar'], ['facts.0.text', 'Spread'], ['alsoLike', 'the-linen-shirt'], ['alsoLike', 'the-oxford-shirt'], ['returns', 'none']]) data.append(name!, value!)
    expect(detailsFromForm(data)).toMatchObject({ facts: [{ label: 'Collar', text: 'Spread' }], alsoLike: ['the-linen-shirt', 'the-oxford-shirt'], returns: 'none' })
    expect(problem({ alsoLike: ['the-linen-shirt', 'the-linen-shirt'] })).toEqual([['alsoLike', 'Choose each product only once.']])
  })
})

describe('care symbols that contradict each other', () => {
  it('names each contradiction in a line of its own', () => {
    expect(careContradictions(['machine-wash-40', 'do-not-wash'])).toEqual(['Do not wash and Machine wash at 40 °C contradict each other. Please keep one of them.'])
    expect(careContradictions(['machine-wash-40', 'do-not-wash', 'do-not-dry-clean', 'dry-clean'])).toEqual([
      'Do not wash and Machine wash at 40 °C contradict each other. Please keep one of them.',
      'Do not dry clean and Dry clean only contradict each other. Please keep one of them.',
      'Dry clean only and Machine wash at 40 °C contradict each other. Please keep one of them.',
    ])
    expect(careContradictions(['hand-wash', 'machine-wash-30', 'machine-wash-30-gentle'])).toEqual(['Hand wash cold, Machine wash at 30 °C and Machine wash at 30 °C on a gentle cycle contradict each other. Please keep one of them.'])
    expect(careContradictions(['do-not-tumble', 'tumble-dry-low', 'iron-low', 'iron-medium'])).toEqual([
      'Do not tumble dry and Tumble dry low contradict each other. Please keep one of them.',
      'Iron at low heat and Iron at medium heat contradict each other. Please keep one of them.',
    ])
  })

  it('names the same symbols once', () => {
    expect(careContradictions(['dry-clean', 'hand-wash', 'machine-wash-40'])).toEqual(['Dry clean only, Hand wash cold and Machine wash at 40 °C contradict each other. Please keep one of them.'])
    // "Do not wash" goes with "Dry clean only", so each has a line.
    expect(careContradictions(['dry-clean', 'do-not-wash', 'hand-wash', 'machine-wash-40'])).toEqual([
      'Do not wash, Hand wash cold and Machine wash at 40 °C contradict each other. Please keep one of them.',
      'Dry clean only, Hand wash cold and Machine wash at 40 °C contradict each other. Please keep one of them.',
    ])
  })

  it('has nothing to say of symbols that go together', () => {
    expect(careContradictions([])).toEqual([])
    expect(careContradictions(['dry-clean', 'do-not-wash', 'do-not-bleach', 'do-not-tumble', 'iron-low'])).toEqual([])
    expect(careContradictions(['do-not-dry-clean', 'hand-wash', 'line-dry-shade', 'dry-flat', 'do-not-iron'])).toEqual([])
    for (const { slug, details } of PRODUCTS) expect(careContradictions(details.care.map((c) => c.symbol)), slug).toEqual([])
  })
})

describe('a new product', () => {
  it('starts with its category’s settings, or the range’s', () => {
    expect(newProductValues({ slug: 'oxford-shirts', newProduct: null })).toMatchObject({ hsn: '62052000', gstKind: 'apparel', sizeSystem: 'shirt', fabricId: null, care: [] })
    expect(newProductValues({ slug: 't-shirts', newProduct: null })).toMatchObject({ hsn: '61091000', sizeSystem: 't-shirt' })
    expect(newProductValues({ slug: 'kurtas', newProduct: { hsn: '6211', gstRule: { kind: 'fixed', ratePercent: 12 }, sizeSystem: 'one-size', fabricId: 2 } })).toMatchObject({
      hsn: '6211',
      gstKind: 'fixed',
      gstRate: 12,
      sizeSystem: 'one-size',
      fabricId: 2,
    })
  })

  it('is made in India unless its category says otherwise', () => {
    expect(newProductValues({ slug: 'oxford-shirts', newProduct: null }).countryOfOrigin).toBe('India')
    const entered = newProductSchema.parse({ hsn: '62052000', gstKind: 'apparel', sizeSystem: 'shirt', care: [], countryOfOrigin: ' Portugal ' })
    expect(entered.countryOfOrigin).toBe('Portugal')
    expect(newProductValues({ slug: 'oxford-shirts', newProduct: entered }).countryOfOrigin).toBe('Portugal')
    expect(newProductSchema.parse({ hsn: '62052000', gstKind: 'apparel', sizeSystem: 'shirt', care: [], countryOfOrigin: '' })).not.toHaveProperty('countryOfOrigin')
  })

  it('takes an HSN code typed with spaces', () => {
    expect(hsnField.parse('6205 20 00')).toBe('62052000')
    expect(hsnField.parse(undefined)).toBe('')
    expect(hsnField.safeParse('620').success).toBe(false)
  })
})

describe('men’s clothing', () => {
  function form(fields: Record<string, string>) {
    const data = new FormData()
    for (const [name, value] of Object.entries(fields)) data.append(name, value)
    return data
  }
  const fields = {
    name: 'The Camp Shirt',
    fabricLine: 'in cotton poplin',
    categoryId: '1',
    summary: 'A short-sleeved camp shirt in cotton poplin with a straight hem.',
    description: 'One.',
    composition: '100% cotton',
    countryOfOrigin: 'India',
    styleCode: 'CB-303',
    sizeSystem: 'shirt',
    hsn: '62052000',
    gstKind: 'apparel',
  }

  it('starts a new product with the live chart’s sizes, or the starting ones', () => {
    expect(sizesFor('shirt')).toEqual(['S', 'M', 'L', 'XL', 'XXL', '3XL'])
    expect(sizesFor('shirt', { shirt: ['S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL'] })).toEqual(['S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL'])
    expect(sizesFor('shirt', { shirt: [] })).toEqual(['S', 'M', 'L', 'XL', 'XXL', '3XL'])
    expect(sizesFor('t-shirt', { shirt: ['S'], 't-shirt': ['M', 'L'] })).toEqual(['M', 'L'])
    expect(sizesFor('one-size', { shirt: ['S'] })).toEqual(['One size'])
  })

  it('lists every product for men, and refuses any other side', () => {
    expect(productDetailsSchema.parse(detailsFromForm(form(fields))).side).toBe('men')
    const women = productDetailsSchema.safeParse(detailsFromForm(form({ ...fields, side: 'women' })))
    expect(women.error!.issues[0]).toMatchObject({ path: ['side'], message: 'Products can only be added to the men’s range.' })
  })

  it('takes the month of manufacture, or of import, never both', () => {
    const made = productDetailsSchema.parse(detailsFromForm(form({ ...fields, manufactureMonth: 'October 2026' })))
    expect(made.manufactureMonth).toBe('October 2026')
    expect(made.importMonth).toBeUndefined()
    const both = productDetailsSchema.safeParse(detailsFromForm(form({ ...fields, manufactureMonth: 'October 2026', importMonth: 'September 2026' })))
    expect(both.error!.issues[0]).toMatchObject({ path: ['importMonth'], message: 'Enter either the month of manufacture or the month of import, not both.' })
  })
})

describe('photograph and stock forms', () => {
  it('explain a colour or size that cannot be read in words', () => {
    const image = imageDetailsSchema.safeParse({ alt: 'The Oxford Shirt in sky, laid flat, seen from the front', role: 'main', colourId: 'abc' })
    expect(image.error!.issues[0]).toMatchObject({ path: ['colourId'], message: 'Choose one of the product’s colours, or All colours.' })
    expect(imageDetailsSchema.parse({ alt: 'The Oxford Shirt in sky, laid flat, seen from the front', role: 'main', colourId: '' }).colourId).toBeNull()
    const stock = stockAdjustSchema.safeParse({ variantId: 'abc', reason: 'received', quantity: '2' })
    expect(stock.error!.issues[0]).toMatchObject({ path: ['variantId'], message: 'Please reload the page.' })
  })
})
