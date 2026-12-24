/**
 * The wording and rules behind the product and commerce components: woven labels, colour
 * summaries, stock lines, delivery promises, size conversions, the size guide table and tracking.
 */
import { describe, expect, it } from 'vitest'
import { inSize } from '@/lib/no-longer-available'
import { startingSettings } from '@/lib/site/starting-settings'
import {
  bagStockNote,
  soldOutAnswer,
  stockRefusal,
  cardImageSizes,
  cardLabel,
  cashOnDeliveryPhrase,
  colourSummary,
  expressDeliveryLine,
  EXPRESS_LINE_SAMPLES,
  sizeStockNote,
  standardDeliveryLine,
  deliveryChargesPhrase,
  deliveryCostsNothing,
  freeDeliveryLine,
  freeDeliveryPhrase,
  nameInColour,
  nameWithFabric,
  pinCheckDelivery,
  stockBySize,
  stockLine,
  STARTING_LOW_STOCK,
} from '@/lib/product-display'
import {
  bodyMeasureNotes,
  cmToHalfInch,
  conversionLine,
  defaultUnit,
  formatInches,
  formatMeasure,
  garmentColumnLabel,
  modelNote,
  sizeGuideTable,
  sizeRangeLine,
  type GarmentMeasurement,
} from '@/lib/size-chart'
import { dayLabel, trackingSteps, type TrackingEvent } from '@/lib/tracking'

describe('woven label on a card', () => {
  it('keeps the catalogue’s one label and sets Sale in madder', () => {
    expect(cardLabel('New season')).toEqual({ text: 'New season', tone: 'default' })
    expect(cardLabel('Low stock')).toEqual({ text: 'Low stock', tone: 'default' })
    expect(cardLabel('Sale')).toEqual({ text: 'Sale', tone: 'sale' })
  })
  it('drops blanks and anything longer than a short fact', () => {
    expect(cardLabel(null)).toBeNull()
    expect(cardLabel('  ')).toBeNull()
    expect(cardLabel('The finest shirt you will ever own, cut by hand')).toBeNull()
  })
})

describe('colour summary', () => {
  it('counts colours, and names a single colour', () => {
    const three = colourSummary([
      { name: 'Navy', hex: '#22273A' },
      { name: 'Olive', hex: '#5B5E45' },
      { name: 'Sand', hex: '#9A7A55' },
    ])
    expect(three?.text).toBe('3 colours')
    expect(three?.chips.map((c) => c.name)).toEqual(['Navy', 'Olive', 'Sand'])
    expect(colourSummary([{ name: 'Brown check', hex: '#7A6650' }])?.text).toBe('Brown check')
    expect(colourSummary([])).toBeNull()
  })
  it('shows at most four chips', () => {
    const many = ['A', 'B', 'C', 'D', 'E'].map((name) => ({ name, hex: '#000000' }))
    expect(colourSummary(many)?.chips).toHaveLength(4)
    expect(colourSummary(many)?.text).toBe('5 colours')
  })
  it('names a product with its colour only when it comes in more than one', () => {
    expect(nameInColour('The Oxford Shirt', 'Pink', 4)).toBe('The Oxford Shirt in Pink')
    expect(nameInColour('The Denim Shirt', 'Indigo', 1)).toBe('The Denim Shirt')
    expect(nameInColour('The Oxford Shirt', null, 4)).toBe('The Oxford Shirt')
  })

  it('names a product with its fabric, unless its name has said it', () => {
    expect(nameWithFabric('The Oxford Shirt', 'in Oxford cotton')).toBe('The Oxford Shirt in Oxford cotton')
    expect(nameWithFabric('The Denim Shirt', 'in denim')).toBe('The Denim Shirt')
    expect(nameWithFabric('The Chambray Shirt', ' in chambray ')).toBe('The Chambray Shirt')
    expect(nameWithFabric('The Denim Shirt', 'in washed denim')).toBe('The Denim Shirt in washed denim')
    expect(nameWithFabric('The Linen-Blend Shirt', 'in linen')).toBe('The Linen-Blend Shirt in linen')
    expect(nameWithFabric('The Poplin Shirt', '')).toBe('The Poplin Shirt')
  })
})

describe('stock in words', () => {
  it('notes low and sold-out sizes under the size buttons', () => {
    expect(sizeStockNote(0, STARTING_LOW_STOCK)).toBe('Sold out')
    expect(sizeStockNote(1, STARTING_LOW_STOCK)).toBe('Only 1 left')
    expect(sizeStockNote(2, STARTING_LOW_STOCK)).toBe('Only 2 left')
    expect(sizeStockNote(3, STARTING_LOW_STOCK)).toBeNull()
  })

  it('says in the bag what to do about a line with too few left', () => {
    expect(bagStockNote({ size: 'M', stock: 0, quantity: 1 })).toBe('Size M is sold out. Please remove this item to continue.')
    expect(bagStockNote({ size: 'M', stock: 2, quantity: 3 })).toBe('Only 2 left in M. Please reduce the quantity.')
    expect(bagStockNote({ size: 'M', stock: 3, quantity: 3 })).toBeNull()
    expect(bagStockNote({ size: 'One size', stock: 0, quantity: 1 })).toBe('This item is sold out. Please remove this item to continue.')
    expect(bagStockNote({ size: 'One size', stock: 2, quantity: 3 })).toBe('Only 2 left. Please reduce the quantity.')
    // In place of the checkout buttons, and what the order is refused with: the first item in the way, by its name.
    const linen = { name: 'The Linen Shirt', title: 'The Linen Shirt in White', size: 'M', sizeLabel: 'Size M (40)', stock: 5, quantity: 1 }
    const oxford = { name: 'The Oxford Shirt', title: 'The Oxford Shirt in Sky', size: 'S', sizeLabel: 'Size S (38)', stock: 0, quantity: 1 }
    expect(stockRefusal([linen, oxford])).toBe('The Oxford Shirt in Sky, size S (38), is now sold out. Please remove it from your bag.')
    expect(stockRefusal([linen, { ...oxford, stock: 2, quantity: 3 }])).toBe('Only 2 left of the Oxford Shirt in Sky, size S (38). Please reduce the quantity in your bag.')
    const [oneSize, oneColour] = [{ size: 'One size', sizeLabel: 'One size' }, { title: 'The Oxford Shirt' }]
    expect(stockRefusal([{ ...oxford, ...oneSize }])).toBe('The Oxford Shirt in Sky is now sold out. Please remove it from your bag.')
    expect(stockRefusal([{ ...oxford, ...oneColour }])).toBe('The Oxford Shirt in size S (38) is now sold out. Please remove it from your bag.')
    expect(stockRefusal([{ ...oxford, ...oneColour, stock: 1, quantity: 2 }])).toBe('Only 1 left of the Oxford Shirt in size S (38). Please reduce the quantity in your bag.')
    expect(stockRefusal([{ ...oxford, ...oneSize, ...oneColour }])).toBe('The Oxford Shirt is now sold out. Please remove it from your bag.')
    expect(stockRefusal([linen])).toBeNull()
    expect(stockRefusal([])).toBeNull()
  })

  it('names an item by its size too while the bag holds another size of it, once', () => {
    const oxford = { title: 'The Oxford Shirt in Sky', sizeLabel: 'Size S (38)' }
    const title = inSize(oxford)
    expect(title).toBe('The Oxford Shirt in Sky in size S (38)')
    expect(inSize({ ...oxford, title })).toBe(title)
    expect(stockRefusal([{ name: 'The Oxford Shirt', title, size: 'S', sizeLabel: 'Size S (38)', stock: 0, quantity: 1 }])).toBe(
      'The Oxford Shirt in Sky in size S (38) is now sold out. Please remove it from your bag.',
    )
  })

  it('advises only what is left to choose when the size chosen is sold out', () => {
    const [gone, left] = [{ stock: 0 }, { stock: 3 }]
    expect(soldOutAnswer({ sizes: [gone, left], otherColour: true })).toBe('Sold out. Please choose another size.')
    expect(soldOutAnswer({ sizes: [gone, gone], otherColour: true })).toBe('This colour is sold out in all sizes. Please choose another colour.')
    expect(soldOutAnswer({ sizes: [gone], otherColour: true })).toBe('This colour is sold out. Please choose another colour.')
    expect(soldOutAnswer({ sizes: [gone], otherColour: false })).toBe('This item is sold out.')
  })

  it('adds up each size across colours', () => {
    expect(
      stockBySize([
        { size: 'S', stock: 1 },
        { size: 'M', stock: 0 },
        { size: 'S', stock: 2 },
      ]),
    ).toEqual([
      { size: 'S', stock: 3 },
      { size: 'M', stock: 0 },
    ])
  })

  it('says "Only 1 left in S" for the size the shopper filtered by, and nothing when there are more', () => {
    const swing = [
      { size: 'XS', stock: 2 },
      { size: 'S', stock: 1 },
      { size: 'M', stock: 3 },
    ]
    expect(stockLine(swing, STARTING_LOW_STOCK, { size: 'S' })).toBe('Only 1 left in S')
    expect(stockLine(swing, STARTING_LOW_STOCK, { size: 'M' })).toBeNull()
    expect(stockLine(swing, STARTING_LOW_STOCK, { size: 'XL' })).toBeNull()
  })

  it('speaks up for the whole product only when it is nearly gone', () => {
    expect(stockLine([{ size: 'S', stock: 4 }, { size: 'M', stock: 1 }], STARTING_LOW_STOCK)).toBeNull()
    expect(stockLine([{ size: 'S', stock: 0 }, { size: 'M', stock: 2 }], STARTING_LOW_STOCK)).toBe('Only 2 left in M')
    expect(stockLine([{ size: 'S', stock: 1 }, { size: 'M', stock: 2 }], STARTING_LOW_STOCK)).toBe('Only 3 left, in S and M')
    expect(stockLine([{ size: 'XS', stock: 1 }, { size: 'S', stock: 1 }, { size: 'M', stock: 1 }], STARTING_LOW_STOCK)).toBe(
      'Only 3 left, in XS, S and M',
    )
    // An item in one size has none to name, wherever its card is.
    expect(stockLine([{ size: 'One size', stock: 2 }], STARTING_LOW_STOCK)).toBe('Only 2 left')
    expect(stockLine([{ size: 'One size', stock: 2 }], STARTING_LOW_STOCK, { size: 'One size' })).toBe('Only 2 left')
    expect(stockLine([{ size: 'S', stock: 0 }, { size: 'M', stock: 0 }], STARTING_LOW_STOCK)).toBe('Sold out')
    expect(stockLine([], STARTING_LOW_STOCK)).toBeNull()
  })
})

describe('card image sizes', () => {
  it('describe the column a card fills, fixed above 1440 px', () => {
    expect(cardImageSizes()).toBe('(min-width: 1440px) 422px, (min-width: 1080px) 31vw, (min-width: 768px) 31vw, 46vw')
    expect(cardImageSizes({ phone: 2, tablet: 3, desktop: 4 })).toBe(
      '(min-width: 1440px) 310px, (min-width: 1080px) 23vw, (min-width: 768px) 31vw, 46vw',
    )
  })

  it('count a column beside the cards, such as Read next beside four in a story', () => {
    expect(cardImageSizes({ phone: 2, tablet: 3, desktop: 5 })).toBe(
      '(min-width: 1440px) 244px, (min-width: 1080px) 19vw, (min-width: 768px) 31vw, 46vw',
    )
  })
})

describe('delivery promise', () => {
  const options = { tomorrow: 'Tuesday 27 October', cutoff: '1 pm' }
  it('dates standard delivery, and states what makes it free', () => {
    expect(standardDeliveryLine('Thursday 29 October')).toBe('Arrives Thursday 29 October.')
    expect(freeDeliveryLine({ freeDeliveryFrom: 999_00, standardFee: 79_00 })).toBe('Free delivery on orders of ₹999 or more.')
    // The same rule words the facts the starting pages state it with, never "₹0 or more" or "₹0 below that".
    expect(freeDeliveryPhrase({ freeDeliveryFrom: 999_00, standardFee: 79_00 })).toBe('Free delivery on orders of ₹999 or more')
    expect(deliveryChargesPhrase({ freeDeliveryFrom: 999_00, standardFee: 79_00 })).toBe('free on orders of ₹999 or more, and ₹79 below that')
    for (const free of [{ freeDeliveryFrom: 0, standardFee: 79_00 }, { freeDeliveryFrom: 999_00, standardFee: 0 }]) {
      expect(deliveryCostsNothing(free)).toBe(true)
      expect(freeDeliveryPhrase(free)).toBe('Free delivery across India')
      expect(deliveryChargesPhrase(free)).toBe('free on every order')
    }
    expect(freeDeliveryLine({ freeDeliveryFrom: 0, standardFee: 79_00 })).toBe('Free delivery across India.')
    expect(freeDeliveryLine({ freeDeliveryFrom: 999_00, standardFee: 0 })).toBe('Free delivery across India.')
  })
  it('words cash on delivery from its limit and fee, never "a fee of ₹0" or "orders up to ₹0"', () => {
    const terms = startingSettings.policies
    expect(cashOnDeliveryPhrase(terms)).toBe('Cash on delivery is available on orders up to ₹3,000, for a fee of ₹49')
    expect(cashOnDeliveryPhrase({ ...terms, codFee: 0 })).toBe('Cash on delivery is available on orders up to ₹3,000, free of charge')
    expect(cashOnDeliveryPhrase({ ...terms, codMaxOrder: 0 })).toBe('Cash on delivery is currently unavailable')
    expect(cashOnDeliveryPhrase({ ...terms, codMinOrder: 500_00 })).toBe('Cash on delivery is available on orders from ₹500 to ₹3,000, for a fee of ₹49')
    // The least and the most the same: one amount, never "from ₹3,000 to ₹3,000".
    expect(cashOnDeliveryPhrase({ ...terms, codMinOrder: terms.codMaxOrder })).toBe('Cash on delivery is available on orders of ₹3,000, for a fee of ₹49')
  })
  it('gives the delivery check its rules: express only while it is switched on', () => {
    expect(pinCheckDelivery(startingSettings)).toEqual({ freeDeliveryFrom: 999_00, standardFee: 79_00, remoteFee: null, express: null })
    const on = { ...startingSettings, policies: { ...startingSettings.policies, expressOn: true } }
    expect(pinCheckDelivery(on).express).toEqual({ cities: 'Mumbai, Delhi NCR and Bengaluru', cutoffHour: 13, freeFrom: null })
  })
  it('offers next-day delivery by the cut-off, and names the day when the next working day is further off', () => {
    const express = { arrives: 'Tuesday 27 October', fee: '₹750' }
    expect(expressDeliveryLine(express, { ...options, beforeCutoff: true })).toBe(
      'Next-day delivery for ₹750 if you order by 1 pm.',
    )
    // A Saturday order: Monday, two days off, named by its day so the line stays one line on phones.
    expect(expressDeliveryLine({ ...express, arrives: 'Monday 2 November' }, { ...options, beforeCutoff: true })).toBe(
      'Monday delivery for ₹750 if you order by 1 pm.',
    )
  })
  it('is free while express costs nothing, never “for ₹0”', () => {
    const free = { arrives: 'Tuesday 27 October', fee: null }
    expect(expressDeliveryLine(free, { ...options, beforeCutoff: true })).toBe('Free next-day delivery if you order by 1 pm.')
    expect(expressDeliveryLine({ ...free, arrives: 'Monday 2 November' }, { ...options, beforeCutoff: true })).toBe('Free Monday delivery if you order by 1 pm.')
    expect(expressDeliveryLine({ ...free, arrives: 'Wednesday 28 October' }, { ...options, beforeCutoff: false })).toBe('Free delivery by Wednesday 28 October.')
  })
  it('gives the later date after the cut-off, and says when express is not offered', () => {
    expect(expressDeliveryLine({ arrives: 'Wednesday 28 October', fee: '₹750' }, { ...options, beforeCutoff: false })).toBe(
      'Delivery by Wednesday 28 October for ₹750.',
    )
    expect(expressDeliveryLine(undefined, { ...options, beforeCutoff: true })).toBe(
      'Express delivery is unavailable for this PIN code.',
    )
  })
  it('gives the samples the phone layout test sets in the promise, each form at its longest', () => {
    expect(EXPRESS_LINE_SAMPLES).toEqual([
      'Next-day delivery for ₹149 if you order by 1 pm.',
      'Delivery by Wednesday 30 September for ₹149.',
      'Monday delivery for ₹149 if you order by 1 pm.',
      'Express delivery is unavailable for this PIN code.',
      'Free delivery on orders of ₹999 or more.',
    ])
  })
})

describe('size conversions', () => {
  it('writes the line under the size buttons for each size system', () => {
    expect(conversionLine('shirt', 'S')).toBe('S (38) fits a chest of 36½ to 38 in (93 to 97 cm).')
    expect(conversionLine('shirt', 'M')).toBe('M (40) fits a chest of 38½ to 40 in (98 to 102 cm).')
    expect(conversionLine('shirt', '3XL')).toBe('3XL (48) fits a chest of 46½ to 48 in (118 to 122 cm).')
    expect(conversionLine('one-size', 'One size')).toBeNull()
    expect(conversionLine('shirt', '4XL')).toBeNull()
  })

  it('summarises the range before a size is chosen', () => {
    expect(sizeRangeLine('shirt', ['S', 'M', 'L', 'XL', 'XXL', '3XL'])).toBe('Sizes S (38) to 3XL (48) fit a chest of 36½ to 48 in.')
    expect(sizeRangeLine('shirt', ['M', 'L'])).toBe('Sizes M (40) to L (42) fit a chest of 38½ to 42 in.')
    expect(sizeRangeLine('shirt', ['S'])).toBe('S (38) fits a chest of 36½ to 38 in (93 to 97 cm).')
    expect(sizeRangeLine('shirt', [])).toBeNull()
    expect(sizeRangeLine('one-size', ['One size'])).toBeNull()
  })

  it('writes the model’s height in feet and inches first', () => {
    expect(modelNote({ heightCm: 177, size: 'S' })).toBe('The model is 5 ft 10 in (177 cm) and wears size S.')
    expect(modelNote(null)).toBeNull()
  })

  it('reads inches to the nearest half, as a tape does', () => {
    expect(cmToHalfInch(58)).toBe(23)
    expect(cmToHalfInch(84)).toBe(33)
    expect(formatInches(23)).toBe('23')
    expect(formatInches(7.5)).toBe('7½')
    expect(formatInches(0.5)).toBe('½')
    expect(formatMeasure(118, 'cm')).toBe('118')
    expect(formatMeasure(118, 'in')).toBe('46½')
  })

  it('charts shirts in inches by default, as Indian shirt sizes are given', () => {
    expect(defaultUnit('shirt')).toBe('in')
    expect(defaultUnit('one-size')).toBe('cm')
  })
})

describe('size guide table', () => {
  const oxford: GarmentMeasurement[] = [
    { label: 'Chest, laid flat', point: 'A', bySize: { S: 51, M: 53.5, L: 56, XL: 58.5 } },
    { label: 'Length, centre back', point: 'B', bySize: { S: 72, M: 74, L: 76, XL: 78 } },
    { label: 'Sleeve, from the shoulder seam', point: 'C', bySize: { S: 62, M: 63.5, L: 65, XL: 65.5 } },
    { label: 'Shoulder, seam to seam', point: 'D', bySize: { S: 43, M: 44.5, L: 46, XL: 47.5 } },
  ]

  it('names garment columns by their first word', () => {
    expect(garmentColumnLabel('Chest, laid flat')).toBe('Chest')
    expect(garmentColumnLabel('Shoulder, seam to seam')).toBe('Shoulder')
  })

  it('puts body measurements and the shirt laid flat side by side, in centimetres', () => {
    const table = sizeGuideTable({ system: 'shirt', sizes: ['S', 'M', 'L', 'XL'], measurements: oxford, unit: 'cm', garment: 'Shirt' })!
    expect(table.caption).toBe('All measurements in centimetres')
    expect(table.groups).toEqual([
      { label: '', span: 2 },
      { label: 'Body measurements', span: 1 },
      { label: 'Shirt measurements, laid flat', span: 4 },
    ])
    expect(table.columns.map((c) => (c.point ? `${c.point} ${c.label}` : c.label))).toEqual([
      'Size',
      'Indian size',
      'Fits chest',
      'A Chest',
      'B Length',
      'C Sleeve',
      'D Shoulder',
    ])
    expect(table.rows[1]).toEqual({ size: 'M', cells: ['M', '40', '98–102', '53.5', '74', '63.5', '44.5'] })
  })

  it('converts to inches without changing the sizes', () => {
    const table = sizeGuideTable({ system: 'shirt', sizes: ['M'], measurements: oxford, unit: 'in' })!
    expect(table.caption).toBe('All measurements in inches')
    expect(table.rows[0]!.cells).toEqual(['M', '40', '38½–40', '21', '29', '25', '17½'])
  })

  it('charts shirts by the chest they fit, with the Indian size, without a garment', () => {
    const table = sizeGuideTable({ system: 'shirt', sizes: ['S', 'M'], unit: 'in' })!
    expect(table.groups).toBeNull()
    expect(table.columns.map((c) => c.label)).toEqual(['Size', 'Indian size', 'Fits chest'])
    expect(table.rows).toEqual([
      { size: 'S', cells: ['S', '38', '36½–38'] },
      { size: 'M', cells: ['M', '40', '38½–40'] },
    ])
    expect(sizeGuideTable({ system: 'shirt', sizes: ['M'], unit: 'cm' })!.rows[0]!.cells).toEqual(['M', '40', '98–102'])
    // With no sizes of its own, the table lists the chart's.
    expect(sizeGuideTable({ system: 'shirt', unit: 'cm' })!.rows.map((r) => r.size)).toEqual(['S', 'M', 'L', 'XL', 'XXL', '3XL'])
  })

  it('has nothing to chart for one-size pieces', () => {
    expect(sizeGuideTable({ system: 'one-size', unit: 'cm' })).toBeNull()
  })

  it('explains how to take each body measurement', () => {
    expect(bodyMeasureNotes('shirt').map((n) => n.name)).toEqual(['Chest'])
    expect(bodyMeasureNotes('shirt')[0]!.text).toContain('under the arms')
    expect(bodyMeasureNotes('one-size')).toEqual([])
  })
})

describe('tracking', () => {
  // Monday 26 October 2026, 11 am IST
  const now = new Date('2026-10-26T05:30:00Z')
  const events: TrackingEvent[] = [
    { at: '2026-10-23T11:35:00Z', label: 'Dispatched with Delhivery', location: 'Mumbai' },
    { at: '2026-10-21T13:10:00Z', label: 'Order placed' },
    { at: '2026-10-26T02:42:00Z', label: 'Arrived at the Mumbai hub', location: 'Andheri East' },
  ]

  it('names days in India time', () => {
    expect(dayLabel(new Date('2026-10-26T02:42:00Z'), now)).toBe('Today')
    expect(dayLabel(new Date('2026-10-25T17:00:00Z'), now)).toBe('Yesterday')
    expect(dayLabel(new Date('2026-10-21T13:10:00Z'), now)).toBe('21 October')
    expect(dayLabel(new Date('2026-10-21T13:10:00Z'), new Date('2027-01-02T05:30:00Z'))).toBe('21 October 2026')
  })

  it('orders the scans, marks the latest and adds the steps to come', () => {
    const steps = trackingSteps(events, { now })
    expect(steps.map((s) => [s.label, s.state])).toEqual([
      ['Order placed', 'done'],
      ['Dispatched with Delhivery', 'done'],
      ['Arrived at the Mumbai hub', 'current'],
      ['Out for delivery', 'upcoming'],
      ['Delivered', 'upcoming'],
    ])
    expect(steps[0]!.when).toEqual({ day: '21 October', time: null })
    expect(steps[2]!.when).toEqual({ day: 'Today', time: '8:12 am' })
    expect(steps[2]!.location).toBe('Andheri East')
    expect(steps[3]!.when).toBeNull()
  })

  it('marks every step done once delivered', () => {
    const steps = trackingSteps([...events, { at: '2026-10-26T05:00:00Z', label: 'Delivered', location: 'Bandra West, Mumbai' }], { now })
    expect(steps.every((s) => s.state === 'done')).toBe(true)
    expect(steps.at(-1)!.label).toBe('Delivered')
  })

  it('can mark a named step as current and skips steps already scanned', () => {
    const out = [...events, { at: '2026-10-26T04:00:00Z', label: 'Out for delivery' }]
    const steps = trackingSteps(out, { now })
    expect(steps.map((s) => s.label)).toEqual(['Order placed', 'Dispatched with Delhivery', 'Arrived at the Mumbai hub', 'Out for delivery', 'Delivered'])
    expect(steps[3]!.state).toBe('current')
    expect(trackingSteps(events, { now, current: 'Dispatched with Delhivery' })[1]!.state).toBe('current')
  })
})
