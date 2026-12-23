/**
 * The rules behind the product page and the wishlist: the woven "Made in" label, garment words,
 * breadcrumbs, the care label, the photographs for a colour, the model's note, the delivery and
 * returns wording, how the gallery names its frames, and the Oxford Shirt in the size finder.
 */
import { describe, expect, it } from 'vitest'
import { PRODUCTS } from '@/server/data/catalogue'
import { chartMeasurements, recommendSize, lengthNote, measurePointNote, STARTING_BODY_CHARTS } from '@/lib/size-chart'
import {
  careLabelLines,
  careSummary,
  deliveryParagraphs,
  garmentWord,
  madeInLabel,
  genericName,
  isShirt,
  itemWord,
  makerRows,
  nameSaysType,
  netQuantity,
  sizesDeclaration,
  productCrumbs,
} from '@/lib/product-page'
import { galleryForColour, leadPhotographs, withIllustrationNotes, withModelNote } from '@/lib/product-photos'
import { frameNames, photoPosition } from '@/ui/ProductGallery/layout'
import { startingSettings } from '@/lib/site/starting-settings'
import type { PayMethod } from '@/lib/pay-methods'

describe('madeInLabel', () => {
  it('names the country as the woven label does', () => {
    expect(madeInLabel('India')).toBe('Made in India')
    expect(madeInLabel('Sri Lanka')).toBe('Made in Sri Lanka')
    expect(madeInLabel('Italy')).toBe('Made in Italy')
    expect(madeInLabel('United Kingdom')).toBe('Made in the UK')
  })
})

describe('itemWord', () => {
  it('takes the product’s own word, then its category’s, then what the category and the sizes say', () => {
    const category = { slug: 'oxford-shirts', itemName: null }
    expect(itemWord('Overshirt', { ...category, itemName: 'Kurta' }, 'shirt')).toBe('Overshirt')
    expect(itemWord(undefined, { ...category, itemName: 'Kurta' }, 'shirt')).toBe('Kurta')
    expect(itemWord(undefined, category, 'shirt')).toBe('Shirt')
    expect(genericName('men', 'Kurta')).toBe('Men’s kurta')
  })
})

describe('isShirt', () => {
  it('counts shirts of every kind, and no T-shirt, sweatshirt or kurta', () => {
    for (const word of ['Shirt', 'shirt', 'Linen shirt', 'Polo shirt']) expect(isShirt(word), word).toBe(true)
    for (const word of ['T-shirt', 'Sweatshirt', 'Overshirt', 'Kurta', 'Shirt dress', '']) expect(isShirt(word), word).toBe(false)
  })
})

describe('garmentWord', () => {
  it('calls each piece what the size guide calls it', () => {
    expect(garmentWord('oxford-shirts', 'shirt')).toBe('Shirt')
    expect(garmentWord('new-in', 'shirt')).toBe('Shirt')
    expect(garmentWord('formal-shirts', 'one-size')).toBe('Shirt')
    // A T-shirt is not called a shirt (STITCHFORD.md §4.6); a shirt whose name ends in t still is one.
    expect(garmentWord('t-shirts', 'shirt')).toBe('T-shirt')
    expect(garmentWord('striped-t-shirts', 'shirt')).toBe('T-shirt')
    expect(garmentWord('tshirts', 'shirt')).toBe('T-shirt')
    expect(garmentWord('print-shirts', 'shirt')).toBe('Shirt')
    expect(garmentWord('accessories', 'one-size')).toBe('Garment')
  })
})

describe('nameSaysType', () => {
  it('trusts a category’s name only where it names what customers read', () => {
    for (const name of ['Shirts', 'Linen shirts', 'Cuban collar shirts', 'Shirts for work', 'Polo shirts', 'Print shirts', 'Kurta-shirts', 'Shirts and T-shirts']) expect(nameSaysType(name, 'Shirt'), name).toBe(true)
    // A word of its own is needed for these: customers would read "Shirt".
    for (const name of ['Sweatshirts', 'Overshirts', 'Trousers', 'T-shirts', 'T shirts', 'Tshirts']) expect(nameSaysType(name, 'Shirt'), name).toBe(false)
    for (const name of ['T-shirts', 'T shirts', 'Tshirts', 'Striped T-shirts']) expect(nameSaysType(name, 'T-shirt'), name).toBe(true)
    expect(nameSaysType('Accessories', 'Garment')).toBe(false)
  })
})

describe('productCrumbs', () => {
  it('reads "Home / Oxford shirts / The Oxford Shirt", the product last and unlinked', () => {
    expect(productCrumbs({ name: 'The Oxford Shirt', side: 'men', category: { slug: 'oxford-shirts', name: 'Oxford shirts' } })).toEqual([
      { label: 'Home', href: '/' },
      { label: 'Oxford shirts', href: '/men/oxford-shirts' },
      { label: 'The Oxford Shirt', href: undefined },
    ])
  })

  it('leads every piece to its collection under Men, a unisex one too, from the home page at the bare address', () => {
    expect(productCrumbs({ name: 'The Linen Shirt', side: 'men', category: { slug: 'linen-shirts', name: 'Linen shirts' } })[1]).toEqual({
      label: 'Linen shirts',
      href: '/men/linen-shirts',
    })
    const unisex = productCrumbs({ name: 'The Denim Shirt', side: 'unisex', category: { slug: 'denim-shirts', name: 'Denim shirts' } })
    expect(unisex[0]).toEqual({ label: 'Home', href: '/' })
    expect(unisex[1]).toEqual({ label: 'Denim shirts', href: '/men/denim-shirts' })
  })
})

describe('the care label', () => {
  const oxford = PRODUCTS.find((p) => p.slug === 'the-oxford-shirt')!.details

  it('summarises care as the Product board does', () => {
    expect(careSummary(oxford.care)).toBe('Machine wash at 30 °C')
    expect(careSummary([{ symbol: 'machine-wash-30', label: 'Machine wash at 30 °C' }, { symbol: 'dry-clean', label: 'Dry clean only' }])).toBe('Dry clean only')
    expect(careSummary([{ symbol: 'hand-wash', label: 'Hand wash cold' }, { symbol: 'do-not-bleach', label: 'Do not bleach' }])).toBe('Hand wash cold')
    expect(careSummary([])).toBeNull()
  })

  it('prints the fibres on the satin label', () => {
    expect(careLabelLines(oxford)).toEqual(['100% cotton'])
    expect(careLabelLines(PRODUCTS.find((p) => p.slug === 'the-linen-shirt')!.details)).toEqual(['55% linen, 45% cotton'])
    expect(careLabelLines({ composition: '100% cotton', lining: '100% cotton voile' })).toEqual(['100% cotton', 'Lining 100% cotton voile'])
    // Composition alone, whatever Fabric details says.
    expect(careLabelLines({ composition: 'Outer: 98% cotton, 2% elastane, 140 g per square metre', ...{ outer: '100% cotton Oxford' } })).toEqual(['98% cotton, 2% elastane'])
    expect(careLabelLines({ composition: 'Pure cotton, 140 g per square metre' })).toEqual(['Pure cotton'])
    expect(careLabelLines({ composition: 'Cotton: 98%, Elastane: 2%, 140 g per square metre' })).toEqual(['98% Cotton, 2% Elastane'])
    expect(careLabelLines({ composition: '100% lambswool.' })).toEqual(['100% lambswool'])
    // A lining described in words ("Sleeves and yoke in…") stays off the narrow label.
    expect(careLabelLines({ composition: '100% linen', lining: 'Yoke lined in 100% cotton' })).toEqual(['100% linen'])
  })
})

describe('galleryForColour', () => {
  const photos = [
    { src: 'ink-front', colourId: 1 },
    { src: 'ink-back', colourId: 1 },
    { src: 'olive-front', colourId: 2 },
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

describe('leadPhotographs', () => {
  const photos = [
    { src: 'sky-front', role: 'main', colourId: 2 },
    { src: 'sky-back', role: 'alternate', colourId: 2 },
    { src: 'white-front', role: 'main', colourId: 1 },
    { src: 'white-back', role: 'alternate', colourId: 1 },
    { src: 'drawing', role: 'flat', colourId: null },
  ]

  it('leads with the main photograph of the colour asked for, and its own back view on hover', () => {
    expect(leadPhotographs(photos, [1, 2], 2)).toEqual({ main: photos[0], alternate: photos[1] })
  })

  it('leads with the first colour of the product when none is asked for', () => {
    expect(leadPhotographs(photos, [1, 2])).toEqual({ main: photos[2], alternate: photos[3] })
    expect(leadPhotographs(photos, [], 9).main).toBe(photos[0])
  })

  it('prefers a photograph for every colour, and never pairs one colour’s front with another’s back', () => {
    const shared = [
      { src: 'all-front', role: 'main', colourId: null },
      { src: 'all-back', role: 'alternate', colourId: null },
      { src: 'sky-front', role: 'main', colourId: 2 },
    ]
    expect(leadPhotographs(shared, [1, 2])).toEqual({ main: shared[0], alternate: shared[1] })
    // Sky's own front, and the back for every colour.
    expect(leadPhotographs(shared, [1, 2], 2)).toEqual({ main: shared[2], alternate: shared[1] })
    const lone = [
      { src: 'sky-front', role: 'main', colourId: 2 },
      { src: 'white-back', role: 'alternate', colourId: 1 },
    ]
    expect(leadPhotographs(lone, [1, 2], 2)).toEqual({ main: lone[0], alternate: null })
    expect(leadPhotographs([], [1])).toEqual({ main: null, alternate: null })
  })
})

describe('withModelNote', () => {
  it('adds the model to the first photograph’s caption, skipping close-ups and the drawing', () => {
    const images = [
      { src: 'fabric', role: 'detail', caption: 'The fabric, up close.' },
      { src: 'front', role: 'gallery', caption: 'Front view.' },
      { src: 'flat', role: 'flat', caption: null },
    ]
    const out = withModelNote(images, 'The model is 5 ft 10 in (177 cm) and wears size S.')
    expect(out.map((i) => i.caption)).toEqual([
      'The fabric, up close.',
      'Front view. The model is 5 ft 10 in (177 cm) and wears size S.',
      null,
    ])
    expect(withModelNote(images, null)).toEqual(images)
  })
})

describe('the starting photographs', () => {
  it('say what each frame shows, front first', () => {
    const oxford = PRODUCTS.find((p) => p.slug === 'the-oxford-shirt')!
    const white = oxford.images.filter((i) => i.colour === 'White')
    expect(white.map((i) => [i.role, i.caption])).toEqual([
      ['main', 'Front view.'],
      ['alternate', 'Back view.'],
      ['detail', 'The button-down collar, close up.'],
      ['detail', 'The single-button cuff, close up.'],
    ])
    const cuban = PRODUCTS.find((p) => p.slug === 'the-cuban-collar-shirt')!
    expect(cuban.images.find((i) => i.src.endsWith('/black-cuff.jpg'))?.caption).toBe('The turned-up sleeve hem, close up.')
  })
})

describe('withIllustrationNotes', () => {
  const NOTE = 'Image for illustration purposes only.'
  const generated = (src: string) => src.endsWith('.jpg')

  it('says so under each colour’s main frame that is generated, and nowhere else', () => {
    const images = [
      { src: 'white-front.jpg', role: 'main', caption: null },
      { src: 'white-back.jpg', role: 'alternate', caption: null },
      { src: 'white-collar.jpg', role: 'detail', caption: null },
      { src: 'sky-front.jpg', role: 'main', caption: 'Front view.' },
      { src: 'flat.svg', role: 'flat', caption: 'A for chest.' },
      { src: 'photo-front.png', role: 'main', caption: null },
    ]
    expect(withIllustrationNotes(images, generated, NOTE).map((i) => i.caption)).toEqual([
      NOTE,
      null,
      null,
      `Front view. ${NOTE}`,
      'A for chest.',
      null,
    ])
  })
})

describe('deliveryParagraphs', () => {
  it('states what delivery costs, returns and cash on delivery for the price, and no express while it is off', () => {
    const [delivery, returns, cod] = deliveryParagraphs(699_00, 'Shirt', startingSettings)
    expect(delivery).toBe('Standard delivery is free on orders of ₹999 or more, and ₹79 below that. Orders are dispatched on the next working day. Delivery to most PIN codes takes 3 to 5 working days from dispatch.')
    expect(delivery).not.toMatch(/express|next-day/i)
    expect(returns).toBe('Free returns within 15 days, with doorstep pickup. Refunds are made to your original payment method after we receive the shirt: within 3 working days for UPI, and within 5 to 7 working days for cards and net banking.')
    expect(cod).toBe('Cash on delivery is available on orders up to ₹3,000, for a fee of ₹49.')
    // One piece whose price and delivery come to more than the limit cannot be paid in cash.
    expect(deliveryParagraphs(3_001_00, 'Shirt', startingSettings)[2]).toBe('Cash on delivery is not available on orders above ₹3,000.')
    expect(deliveryParagraphs(999_00, 'Garment', startingSettings)[1]).toContain('after we receive the item: within')
    expect(deliveryParagraphs(599_00, 'T-shirt', startingSettings)[1]).toContain('after we receive the T-shirt: within')
    // Cash on delivery not offered (off, or a limit of ₹0): nothing is said about it.
    const noCash = { ...startingSettings, policies: { ...startingSettings.policies, codMaxOrder: 0 } }
    expect(deliveryParagraphs(699_00, 'Shirt', noCash)).toHaveLength(2)
  })

  it('says first that an item cannot be returned, and how long the refund of a faulty one takes', () => {
    expect(deliveryParagraphs(699_00, 'Shirt', startingSettings, { noReturns: true })[1]).toBe(
      'This item cannot be returned or exchanged, unless it is faulty, delivered late or not what you ordered. Refunds are made to your original payment method after we receive the shirt: within 3 working days for UPI, and within 5 to 7 working days for cards and net banking.',
    )
  })

  it('gives the refund time of the payment methods offered, and one time once', () => {
    const refund = (change: Partial<typeof startingSettings.policies>) =>
      deliveryParagraphs(699_00, 'Shirt', { ...startingSettings, policies: { ...startingSettings.policies, ...change } })[1]!.replace(/^.*(?=Refunds are made)/, '')
    const only = (...on: PayMethod[]) => ({ payMethods: startingSettings.policies.payMethods.map((m) => ({ ...m, on: on.includes(m.method) })) })
    const { promises } = startingSettings.policies
    expect(refund({ promises: { ...promises, fastRefundWindow: promises.refundWindow } })).toBe('Refunds are made to your original payment method within 5 to 7 working days after we receive the shirt.')
    expect(refund(only('card', 'netbanking', 'cod'))).toBe('Refunds are made to your original payment method within 5 to 7 working days after we receive the shirt.')
    expect(refund(only('upi'))).toBe('Refunds are made to your original payment method within 3 working days after we receive the shirt.')
    expect(refund(only('upi', 'card'))).toContain('within 3 working days for UPI, and within 5 to 7 working days for cards.')
    expect(refund(only('upi', 'cod'))).toContain('within 3 working days for UPI, and within 5 to 7 working days for bank accounts.')
    // Cash alone has no payment method to go back to.
    expect(refund(only('cod'))).toBe('Refunds are made to a UPI ID or bank account in your name after we receive the shirt: within 3 working days for UPI, and within 5 to 7 working days for bank accounts.')
    expect(refund({ ...only('cod'), promises: { ...promises, fastRefundWindow: promises.refundWindow } })).toBe('Refunds are made to a UPI ID or bank account in your name within 5 to 7 working days after we receive the shirt.')
    // Switched on with a maximum of ₹0, a way is off all the same.
    expect(refund({ ...only('upi', 'cod'), upiMaxPerTransaction: 0 })).toMatch(/^Refunds are made to a UPI ID or bank account in your name /)
  })

  it('gives the delivery time once when it is the same everywhere, and the shorter one first', () => {
    const takes = (metro: number, sameState: number, rest: number) => {
      const settings = { ...startingSettings, delivery: { ...startingSettings.delivery, standardDays: { metro, sameState, rest, remote: 9 } } }
      return /takes .*? from dispatch\./.exec(deliveryParagraphs(699_00, 'Shirt', settings)[0]!)?.[0]
    }
    expect(takes(3, 3, 5)).toBe('takes 3 to 5 working days from dispatch.')
    expect(takes(4, 4, 4)).toBe('takes 4 working days from dispatch.')
    expect(takes(5, 4, 3)).toBe('takes 3 to 5 working days from dispatch.')
    expect(takes(3, 2, 6)).toBe('takes 2 to 6 working days from dispatch.')
    expect(takes(1, 1, 1)).toBe('takes 1 working day from dispatch.')
  })

  it('states express while it is switched on', () => {
    const on = { ...startingSettings, policies: { ...startingSettings.policies, expressOn: true } }
    expect(deliveryParagraphs(699_00, 'Shirt', on)[0]).toContain('Express next-day delivery is available in Mumbai, Delhi NCR and Bengaluru for ₹149 when you order by 1 pm.')
    const free = { ...on, policies: { ...on.policies, expressFee: 0 } }
    expect(deliveryParagraphs(699_00, 'Shirt', free)[0]).toContain('Express next-day delivery is available in Mumbai, Delhi NCR and Bengaluru free of charge when you order by 1 pm.')
  })

  it('never uses an exclamation mark or a middot', () => {
    for (const line of deliveryParagraphs(999_00, 'Shirt', startingSettings)) expect(line).not.toMatch(/[!·]/)
  })
})

describe('makerRows', () => {
  const contact = { legalName: 'Stitchford Clothing Private Limited', registeredOffice: '1 Mill Road, Mumbai 400013', maker: { name: '', address: '' } }
  const store = 'Stitchford Clothing Private Limited, 1 Mill Road, Mumbai 400013'
  it('names the store as maker or importer, unless the product names another company', () => {
    expect(makerRows({ manufactureMonth: 'October 2026' }, contact)).toEqual([{ term: 'Manufactured and marketed by', text: store }])
    expect(makerRows({ importMonth: 'October 2026' }, contact)).toEqual([{ term: 'Imported and marketed by', text: store }])
    const maker = { name: 'Kaveri Garments', address: '14 Mill Road, Tiruppur 641601' }
    expect(makerRows({ maker }, contact)).toEqual([
      { term: 'Manufactured or packed by', text: 'Kaveri Garments, 14 Mill Road, Tiruppur 641601' },
      { term: 'Marketed by', text: store },
    ])
    expect(makerRows({ maker, importMonth: 'October 2026' }, contact)[0]!.term).toBe('Imported by')
  })

  it('names the shop’s manufacturer for every product that has none of its own, except imported ones', () => {
    const made = { ...contact, maker: { name: 'Kaveri Garments', address: '14 Mill Road, Tiruppur 641601' } }
    expect(makerRows({ manufactureMonth: 'October 2026' }, made)).toEqual([
      { term: 'Manufactured or packed by', text: 'Kaveri Garments, 14 Mill Road, Tiruppur 641601' },
      { term: 'Marketed by', text: store },
    ])
    expect(makerRows({ maker: { name: 'Vaigai Knits', address: '2 Kangeyam Road, Tiruppur 641604' } }, made)[0]!.text).toBe('Vaigai Knits, 2 Kangeyam Road, Tiruppur 641604')
    expect(makerRows({ importMonth: 'October 2026' }, made)).toEqual([{ term: 'Imported and marketed by', text: store }])
  })
})

describe('chartMeasurements', () => {
  it('gives the garment’s measurements for the sizes the chart has, laid flat', () => {
    const rows = chartMeasurements('shirt', ['M', 'L', 'Made to measure'], STARTING_BODY_CHARTS)
    expect(rows.map((r) => [r.point, r.label])).toEqual([
      ['A', 'Chest, laid flat'],
      ['B', 'Length, centre back'],
      ['C', 'Sleeve, from the shoulder seam'],
      ['D', 'Shoulder, seam to seam'],
    ])
    expect(rows[0]!.bySize).toEqual({ M: 53.5, L: 56 })
    expect(rows.every((r) => Object.keys(r.bySize).join() === 'M,L')).toBe(true)
    expect(chartMeasurements('t-shirt', ['M'], STARTING_BODY_CHARTS)[1]!.label).toBe('Length, from the shoulder')
    expect(chartMeasurements('shirt', ['One size'], STARTING_BODY_CHARTS)).toEqual([])
  })
})

describe('netQuantity', () => {
  it('writes a count as the Legal Metrology rules do', () => {
    expect(netQuantity()).toBe('1 N')
    expect(netQuantity(3)).toBe('3 N')
  })
})

describe('the Legal Metrology declarations beside the net quantity', () => {
  it('names what the goods are, as a name such as "The Striped Oxford" does not', () => {
    expect(genericName('men', 'Shirt')).toBe('Men’s shirt')
    expect(genericName('men', 'T-shirt')).toBe('Men’s T-shirt')
    expect(genericName('unisex', 'Shirt')).toBe('Shirt')
  })

  it('declares the sizes sold, each with its chest size in inches', () => {
    expect(sizesDeclaration('shirt', ['S', 'M', 'L', 'XL', 'XXL', '3XL'], STARTING_BODY_CHARTS)).toBe('S (38), M (40), L (42), XL (44), XXL (46) and 3XL (48). The number in brackets is the chest size in inches.')
    expect(sizesDeclaration('shirt', ['M'], STARTING_BODY_CHARTS)).toBe('M (40). The number in brackets is the chest size in inches.')
    // A size staff add later reads by its name alone.
    expect(sizesDeclaration('shirt', ['M', '4XL'], STARTING_BODY_CHARTS)).toBe('M (40) and 4XL. The number in brackets is the chest size in inches.')
    expect(sizesDeclaration('shirt', ['4XL'], STARTING_BODY_CHARTS)).toBe('4XL')
    // The numbers are the live chart's: an Indian size staff change is declared at once.
    const charts = { ...STARTING_BODY_CHARTS, shirts: STARTING_BODY_CHARTS.shirts.map((row) => (row.size === 'M' ? { ...row, chestIn: 39 } : row)) }
    expect(sizesDeclaration('shirt', ['S', 'M'], charts)).toBe('S (38) and M (39). The number in brackets is the chest size in inches.')
    expect(sizesDeclaration('t-shirt', ['S', 'M'], charts)).toBe('S (38) and M (40). The number in brackets is the chest size in inches.')
    expect(sizesDeclaration('one-size', [], STARTING_BODY_CHARTS)).toBe('One size')
  })
})

describe('the gallery names its frames', () => {
  const frames = [{ role: 'gallery' }, { role: 'main' }, { role: 'detail' }, { role: 'flat' }]

  it('counts photographs among photographs and names the drawing as a drawing', () => {
    expect(frameNames(frames)).toEqual(['Image 1 of 3', 'Image 2 of 3', 'Image 3 of 3', 'Technical drawing'])
    expect(photoPosition(frames, 1)).toEqual({ number: 2, of: 3 })
    expect(photoPosition(frames, 3)).toBeNull()
  })
})

describe('the Oxford Shirt in the size finder, with its own measurements', () => {
  const oxford = PRODUCTS.find((p) => p.slug === 'the-oxford-shirt')!
  const length = (size: string) => oxford.details.measurements!.find((m) => m.point === 'B')!.bySize[size]!
  const stockIn = (colour: string) => {
    const shade = oxford.colours.find((c) => c.name === colour)!
    return Object.fromEntries(oxford.sizes.map((size, i) => [size, shade.stock[i]!]))
  }

  it('measures the points the drawing marks, as the size guide explains them', () => {
    expect(oxford.details.measurements!.map((m) => m.point)).toEqual(['A', 'B', 'C', 'D'])
    expect(oxford.details.measurements!.map((m) => measurePointNote(m.label)?.name)).toEqual(['Chest', 'Length', 'Sleeve', 'Shoulder'])
    expect(measurePointNote(oxford.details.measurements![1]!.label)?.text).toBe('from the centre back of the collar to the hem.')
  })

  it('finishes well above the knee, so the finder does not ask for height', () => {
    expect(lengthNote({ lengthCm: length('M'), heightCm: 177.5, unit: 'cm' })).toBeNull()
  })

  it('recommends the size beside 3XL, which is sold out in white, and to one who wears it says that it is', () => {
    expect(recommendSize({ sizes: oxford.sizes, usual: 'XXL', fit: 'relaxed', stock: stockIn('White') })?.title).toBe('Size 3XL is sold out, so we recommend size XXL for a slightly closer fit.')
    expect(recommendSize({ sizes: oxford.sizes, usual: '3XL', fit: 'regular', stock: stockIn('White') })?.title).toBe('We recommend size 3XL, which is currently sold out in this colour.')
  })

  it('says when the size recommended is nearly gone, as L is in sky', () => {
    expect(recommendSize({ sizes: oxford.sizes, usual: 'M', fit: 'relaxed', stock: stockIn('Sky') })?.title).toBe('We recommend size L. Only 2 left.')
  })
})
