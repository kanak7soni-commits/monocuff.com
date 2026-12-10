/**
 * The wording and rules behind the product and commerce components: woven labels, colour
 * summaries, stock lines, delivery promises, size conversions, the size guide table and tracking.
 */
import { describe, expect, it } from 'vitest'
import {
  cardImageSizes,
  cardLabel,
  colourSummary,
  expressDeliveryLine,
  EXPRESS_LINE_SAMPLES,
  sizeStockNote,
  standardDeliveryLine,
  stockBySize,
  stockLine,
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
    expect(cardLabel('The finest coat you will ever own, cut by hand')).toBeNull()
  })
})

describe('colour summary', () => {
  it('counts colours, and names a single colour', () => {
    const three = colourSummary([
      { name: 'Ink', hex: '#22273A' },
      { name: 'Loden', hex: '#5B5E45' },
      { name: 'Tobacco', hex: '#9A7A55' },
    ])
    expect(three?.text).toBe('3 colours')
    expect(three?.chips.map((c) => c.name)).toEqual(['Ink', 'Loden', 'Tobacco'])
    expect(colourSummary([{ name: 'Brown check', hex: '#7A6650' }])?.text).toBe('Brown check')
    expect(colourSummary([])).toBeNull()
  })
  it('shows at most four chips', () => {
    const many = ['A', 'B', 'C', 'D', 'E'].map((name) => ({ name, hex: '#000000' }))
    expect(colourSummary(many)?.chips).toHaveLength(4)
    expect(colourSummary(many)?.text).toBe('5 colours')
  })
})

describe('stock in words', () => {
  it('notes low and sold-out sizes under the size buttons', () => {
    expect(sizeStockNote(0)).toBe('Sold out')
    expect(sizeStockNote(1)).toBe('Only 1 left')
    expect(sizeStockNote(2)).toBe('Only 2 left')
    expect(sizeStockNote(3)).toBeNull()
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
    expect(stockLine(swing, { size: 'S' })).toBe('Only 1 left in S')
    expect(stockLine(swing, { size: 'M' })).toBeNull()
    expect(stockLine(swing, { size: 'XL' })).toBeNull()
  })

  it('speaks up for the whole product only when it is nearly gone', () => {
    expect(stockLine([{ size: 'S', stock: 4 }, { size: 'M', stock: 1 }])).toBeNull()
    expect(stockLine([{ size: 'S', stock: 0 }, { size: 'M', stock: 2 }])).toBe('Only 2 left in M')
    expect(stockLine([{ size: 'S', stock: 1 }, { size: 'M', stock: 2 }])).toBe('Only 3 left, in S and M')
    expect(stockLine([{ size: 'XS', stock: 1 }, { size: 'S', stock: 1 }, { size: 'M', stock: 1 }])).toBe(
      'Only 3 left, in XS, S and M',
    )
    expect(stockLine([{ size: 'One size', stock: 2 }], { oneSize: true })).toBe('Only 2 left')
    expect(stockLine([{ size: 'S', stock: 0 }, { size: 'M', stock: 0 }])).toBe('Sold out')
    expect(stockLine([])).toBeNull()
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
  it('dates standard delivery', () => {
    expect(standardDeliveryLine('Thursday 29 October')).toBe('Arrives Thursday 29 October. Free delivery.')
  })
  it('offers express next day by the cut-off, and dates it when the next working day is further off', () => {
    const express = { arrives: 'Tuesday 27 October', fee: '₹750' }
    expect(expressDeliveryLine(express, { ...options, beforeCutoff: true })).toBe(
      'Express next day for ₹750 if you order by 1 pm.',
    )
    // A Saturday order: Monday, two days off, named by its day so the line stays one line on phones.
    expect(expressDeliveryLine({ ...express, arrives: 'Monday 2 November' }, { ...options, beforeCutoff: true })).toBe(
      'Express for ₹750 by Monday if you order by 1 pm.',
    )
  })
  it('gives the later date after the cut-off, and says when express is not offered', () => {
    expect(expressDeliveryLine({ arrives: 'Wednesday 28 October', fee: '₹750' }, { ...options, beforeCutoff: false })).toBe(
      'Express for ₹750 by Wednesday 28 October.',
    )
    expect(expressDeliveryLine(undefined, { ...options, beforeCutoff: true })).toBe(
      'Express delivery is not available to this PIN code.',
    )
  })
  it('gives the samples the phone layout test sets in the promise, each form at its longest', () => {
    expect(EXPRESS_LINE_SAMPLES).toEqual([
      'Express next day for ₹750 if you order by 1 pm.',
      'Express for ₹750 by Wednesday 30 September.',
      'Express for ₹750 by Monday if you order by 1 pm.',
      'Express delivery is not available to this PIN code.',
    ])
  })
})

describe('size conversions', () => {
  it('writes the line under the size buttons for each size system', () => {
    expect(conversionLine('women-letter', 'S')).toBe('S is UK 8 and EU 36.')
    expect(conversionLine('men-chest', '40')).toBe('Size 40 fits a 40 in (102 cm) chest.')
    expect(conversionLine('men-letter', 'M')).toBe('M fits a 38 to 40 in (97 to 102 cm) chest.')
    expect(conversionLine('glove', '8')).toBe('Size 8 fits a hand measuring 8 in (20 cm) around the knuckles.')
    expect(conversionLine('glove', '7.5')).toBe('Size 7.5 fits a hand measuring 7.5 in (19 cm) around the knuckles.')
    expect(conversionLine('one-size', 'One size')).toBeNull()
    expect(conversionLine('women-letter', 'XXS')).toBeNull()
  })

  it('summarises the range before a size is chosen', () => {
    expect(sizeRangeLine('women-letter', ['XS', 'S', 'M', 'L', 'XL'])).toBe('Sizes XS to XL are UK 6 to 14 and EU 34 to 42.')
    expect(sizeRangeLine('women-letter', ['S'])).toBe('S is UK 8 and EU 36.')
    expect(sizeRangeLine('men-chest', ['36', '46'])).toBe('Sizes are chest measurements, in inches.')
    expect(sizeRangeLine('men-letter', ['S', 'M', 'L', 'XL'])).toBe('Sizes S to XL fit a 36 to 44 in chest.')
    expect(sizeRangeLine('glove', ['7', '9'])).toBe('Sizes are the measurement around the knuckles, in inches.')
    expect(sizeRangeLine('women-letter', [])).toBeNull()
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

  it('charts women in centimetres and men and gloves in inches by default', () => {
    expect(defaultUnit('women-letter')).toBe('cm')
    expect(defaultUnit('men-chest')).toBe('in')
    expect(defaultUnit('glove')).toBe('in')
  })
})

describe('size guide table', () => {
  const inkCoat: GarmentMeasurement[] = [
    { label: 'Chest, measured flat', point: 'A', bySize: { XS: 54, S: 56, M: 58, L: 60, XL: 62 } },
    { label: 'Length from the shoulder', point: 'B', bySize: { XS: 116, S: 118, M: 120, L: 122, XL: 124 } },
    { label: 'Sleeve from the shoulder seam', point: 'C', bySize: { XS: 60, S: 61, M: 62, L: 63, XL: 64 } },
    { label: 'Shoulder width', point: 'D', bySize: { XS: 40, S: 41, M: 42, L: 43, XL: 44 } },
  ]

  it('names garment columns by their first word', () => {
    expect(garmentColumnLabel('Chest, measured flat')).toBe('Chest')
    expect(garmentColumnLabel('Shoulder width')).toBe('Shoulder')
  })

  it('puts body measurements and the coat laid flat side by side, in centimetres', () => {
    const table = sizeGuideTable({ system: 'women-letter', sizes: ['XS', 'S', 'M', 'L', 'XL'], measurements: inkCoat, unit: 'cm', garment: 'Coat' })!
    expect(table.caption).toBe('All measurements in centimetres')
    expect(table.groups).toEqual([
      { label: '', span: 3 },
      { label: 'Body measurements', span: 3 },
      { label: 'Coat, laid flat', span: 4 },
    ])
    expect(table.columns.map((c) => (c.point ? `${c.point} ${c.label}` : c.label))).toEqual([
      'Size',
      'UK and India',
      'EU',
      'Bust',
      'Waist',
      'Hip',
      'A Chest',
      'B Length',
      'C Sleeve',
      'D Shoulder',
    ])
    expect(table.rows[1]).toEqual({ size: 'S', cells: ['S', '8', '36', '84', '66', '91', '56', '118', '61', '41'] })
  })

  it('converts to inches without changing the sizes', () => {
    const table = sizeGuideTable({ system: 'women-letter', sizes: ['S'], measurements: inkCoat, unit: 'in' })!
    expect(table.caption).toBe('All measurements in inches')
    expect(table.rows[0]!.cells).toEqual(['S', '8', '36', '33', '26', '36', '22', '46½', '24', '16'])
  })

  it('charts men’s coats by chest, with the EU size', () => {
    const table = sizeGuideTable({ system: 'men-chest', sizes: ['38', '40'], unit: 'in' })!
    expect(table.groups).toBeNull()
    expect(table.columns.map((c) => c.label)).toEqual(['Size', 'EU', 'Your chest'])
    expect(table.rows).toEqual([
      { size: '38', cells: ['38', '48', '38'] },
      { size: '40', cells: ['40', '50', '40'] },
    ])
    expect(sizeGuideTable({ system: 'men-chest', sizes: ['40'], unit: 'cm' })!.rows[0]!.cells).toEqual(['40', '50', '102'])
  })

  it('charts knitwear by chest range and gloves around the knuckles', () => {
    expect(sizeGuideTable({ system: 'men-letter', sizes: ['M'], unit: 'in' })!.rows[0]!.cells).toEqual(['M', '38–40'])
    expect(sizeGuideTable({ system: 'men-letter', sizes: ['M'], unit: 'cm' })!.rows[0]!.cells).toEqual(['M', '97–102'])
    expect(sizeGuideTable({ system: 'glove', sizes: ['7.5'], unit: 'in' })!.rows[0]!.cells).toEqual(['7.5', '7.5'])
    expect(sizeGuideTable({ system: 'glove', sizes: ['7.5'], unit: 'cm' })!.rows[0]!.cells).toEqual(['7.5', '19'])
  })

  it('has nothing to chart for one-size pieces', () => {
    expect(sizeGuideTable({ system: 'one-size', unit: 'cm' })).toBeNull()
  })

  it('explains how to take each body measurement', () => {
    expect(bodyMeasureNotes('women-letter').map((n) => n.name)).toEqual(['Bust', 'Waist', 'Hip'])
    expect(bodyMeasureNotes('men-chest').map((n) => n.name)).toEqual(['Chest'])
    expect(bodyMeasureNotes('glove')[0]!.text).toContain('knuckles')
  })
})

describe('tracking', () => {
  // Monday 26 October 2026, 11 am IST
  const now = new Date('2026-10-26T05:30:00Z')
  const events: TrackingEvent[] = [
    { at: '2026-10-23T11:35:00Z', label: 'Shipped with Delhivery', location: 'Mumbai' },
    { at: '2026-10-21T13:10:00Z', label: 'Order placed' },
    { at: '2026-10-26T02:42:00Z', label: 'Arrived at the Mumbai hub', location: 'Andheri East' },
  ]

  it('names days in India time', () => {
    expect(dayLabel(new Date('2026-10-26T02:42:00Z'), now)).toBe('Today')
    expect(dayLabel(new Date('2026-10-25T17:00:00Z'), now)).toBe('Yesterday')
    expect(dayLabel(new Date('2026-10-21T13:10:00Z'), now)).toBe('21 October')
  })

  it('orders the scans, marks the latest and adds the steps to come', () => {
    const steps = trackingSteps(events, { now })
    expect(steps.map((s) => [s.label, s.state])).toEqual([
      ['Order placed', 'done'],
      ['Shipped with Delhivery', 'done'],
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
    expect(steps.map((s) => s.label)).toEqual(['Order placed', 'Shipped with Delhivery', 'Arrived at the Mumbai hub', 'Out for delivery', 'Delivered'])
    expect(steps[3]!.state).toBe('current')
    expect(trackingSteps(events, { now, current: 'Shipped with Delhivery' })[1]!.state).toBe('current')
  })
})
