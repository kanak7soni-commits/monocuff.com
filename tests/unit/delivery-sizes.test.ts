import { describe, expect, it } from 'vitest'
import { deliveryOptions, dispatchDate, expressOffered, isExpressEligible } from '@/lib/delivery'
import { formatWeekdayDate, formatTime } from '@/lib/dates'
import { modelNote, packedSizeLabel, sizeLabel, STARTING_BODY_CHARTS } from '@/lib/size-chart'
import { asSizeSystem, forNewSize, heightLabel, newSizeInWords, sizeAfterColour, startingSize } from '@/lib/sizes'
import { STARTING_RULES as R } from '@/lib/shop-rules'

describe('delivery', () => {
  // Sunday 25 October 2026, 11:00 IST
  const sundayMorning = new Date('2026-10-25T05:30:00Z')
  // Monday 26 October 2026, 10:00 IST and 14:00 IST
  const mondayBeforeCutoff = new Date('2026-10-26T04:30:00Z')
  const mondayAfterCutoff = new Date('2026-10-26T08:30:00Z')

  // Express switched on, as the office can (it starts off: STITCHFORD.md §5).
  const withExpress = { ...R, expressOn: true }

  it('does not dispatch on Sunday', () => {
    expect(formatWeekdayDate(dispatchDate(sundayMorning, R))).toBe('Monday 26 October')
    expect(formatWeekdayDate(dispatchDate(sundayMorning, withExpress, 'express'))).toBe('Monday 26 October')
  })
  it('sends standard orders the next working day, and express ones the same day before 1 pm', () => {
    expect(formatWeekdayDate(dispatchDate(mondayBeforeCutoff, R))).toBe('Tuesday 27 October')
    expect(formatWeekdayDate(dispatchDate(mondayAfterCutoff, R))).toBe('Tuesday 27 October')
    expect(formatWeekdayDate(dispatchDate(mondayBeforeCutoff, withExpress, 'express'))).toBe('Monday 26 October')
    expect(formatWeekdayDate(dispatchDate(mondayAfterCutoff, withExpress, 'express'))).toBe('Tuesday 27 October')
  })
  it('offers express only while it is switched on, and only in Mumbai, Delhi NCR and Bengaluru', () => {
    expect(isExpressEligible('400050', R)).toBe(true)
    expect(isExpressEligible('110017', R)).toBe(true)
    expect(isExpressEligible('560001', R)).toBe(true)
    expect(isExpressEligible('380015', R)).toBe(false)
    expect(expressOffered('400050', R)).toBe(false)
    expect(expressOffered('400050', withExpress)).toBe(true)
    expect(deliveryOptions('400050', '27', mondayBeforeCutoff, R)).toHaveLength(1)
    expect(deliveryOptions('380015', '24', mondayBeforeCutoff, withExpress)).toHaveLength(1)
  })
  it('promises Mumbai standard delivery three working days after dispatch, and express the next day', () => {
    const [standard, express] = deliveryOptions('400050', '27', mondayBeforeCutoff, withExpress)
    expect(formatWeekdayDate(standard!.arrives)).toBe('Friday 30 October')
    expect(formatWeekdayDate(express!.arrives)).toBe('Tuesday 27 October')
    expect(express!.method).toBe('express')
  })
  it('formats times in the house style', () => {
    expect(formatTime(new Date('2026-10-25T02:42:00Z'))).toBe('8:12 am')
    expect(formatTime(new Date('2026-10-25T07:30:00Z'))).toBe('1 pm')
  })
})

describe('sizes', () => {
  it('names a shirt size with its Indian size in the bag and on orders', () => {
    const charts = STARTING_BODY_CHARTS
    expect(sizeLabel('shirt', 'S', charts)).toBe('Size S (38)')
    expect(sizeLabel('t-shirt', '3XL', charts)).toBe('Size 3XL (48)')
    // A size the chart does not have reads by its name alone.
    expect(sizeLabel('shirt', '4XL', charts)).toBe('Size 4XL')
    expect(sizeLabel('one-size', 'One size', charts)).toBe('One size')
    expect(sizeLabel('shirt', 'One size', charts)).toBe('One size')
  })
  it('takes the Indian size from the live chart, not from the starting one', () => {
    const charts = { ...STARTING_BODY_CHARTS, shirts: STARTING_BODY_CHARTS.shirts.map((row) => (row.size === 'M' ? { ...row, chestIn: 39 } : row)) }
    expect(sizeLabel('shirt', 'M', charts)).toBe('Size M (39)')
    expect(sizeLabel('t-shirt', 'M', charts)).toBe('Size M (40)')
  })
  it('never reads a product with several sizes as one size, however it is stored', () => {
    expect(asSizeSystem('one-size', 6)).toBe('shirt')
    expect(asSizeSystem('one-size', 1)).toBe('one-size')
  })
  it('reads a size system stored by the shop this one was built from as shirts, and one size as one size', () => {
    expect(asSizeSystem('shirt')).toBe('shirt')
    expect(asSizeSystem('women-letter')).toBe('shirt')
    expect(asSizeSystem('men-chest')).toBe('shirt')
    expect(asSizeSystem('one-size')).toBe('one-size')
  })
  it('writes model heights in feet and inches first', () => {
    expect(heightLabel(177)).toBe('5 ft 10 in (177 cm)')
    expect(heightLabel(185)).toBe('6 ft 1 in (185 cm)')
    expect(heightLabel(172)).toBe('5 ft 8 in (172 cm)')
    // A whole number of feet is said as people say it, not "6 ft 0 in".
    expect(heightLabel(183)).toBe('6 ft (183 cm)')
  })
})

describe('one size, and packs', () => {
  it('starts a product in one size with it, and leaves the choice of any other to the customer', () => {
    expect(startingSize([{ size: 'One size' }])).toBe('One size')
    expect(startingSize([{ size: 'Free size' }], 'one-size')).toBe('Free size')
    expect(startingSize([{ size: 'M' }])).toBeNull()
    expect(startingSize([{ size: 'S' }, { size: 'M' }], 'shirt')).toBeNull()
    expect(startingSize([])).toBeNull()
    expect(modelNote({ heightCm: 178, size: 'One size' })).toBe('The model is 5 ft 10 in (178 cm).')
  })

  it('says what one of an item sold in packs is, after its size', () => {
    expect(packedSizeLabel('Size M (40)', 3)).toBe('Size M (40), pack of 3')
    expect(packedSizeLabel('Size M (40)', undefined)).toBe('Size M (40)')
    expect(sizeAfterColour(packedSizeLabel('One size', 3))).toBe('pack of 3')
    expect(sizeAfterColour('One size')).toBe('one size')
  })

  it('names what an exchange sends: a size, or a replacement of an item that comes in one', () => {
    expect(newSizeInWords('M')).toBe('size M')
    expect(newSizeInWords('One size')).toBe('a replacement')
    expect(`Exchanged${forNewSize('L (42)')}.`).toBe('Exchanged for size L (42).')
    expect(`Exchanged${forNewSize('One size')}.`).toBe('Exchanged.')
  })
})
