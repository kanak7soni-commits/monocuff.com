import { describe, expect, it } from 'vitest'
import { emiPlans, noCostEmiFrom } from '@/lib/emi'
import { rupees } from '@/lib/money'
import { deliveryOptions, dispatchDate, isExpressEligible } from '@/lib/delivery'
import { formatWeekdayDate, formatTime } from '@/lib/dates'
import { heightLabel, sizeConversionLine, sizeLabel } from '@/lib/sizes'
import { STARTING_RULES as R } from '@/lib/shop-rules'

describe('EMI', () => {
  it('no-cost EMI over 6 months rounds up to the rupee', () => {
    expect(noCostEmiFrom(rupees(68_500), R)).toBe(rupees(11_417))
    expect(noCostEmiFrom(rupees(88_300), R)).toBe(rupees(14_717))
  })
  it('is not offered under ₹15,000', () => {
    expect(noCostEmiFrom(rupees(8_900), R)).toBeNull()
  })
  it('interest plans total monthly × months', () => {
    const nine = emiPlans(rupees(88_300), R).find((p) => p.months === 9)!
    expect(nine.noCost).toBe(false)
    expect(nine.total).toBe(nine.monthly * 9)
    expect(nine.monthly).toBe(rupees(10_435))
  })
})

describe('delivery', () => {
  // Sunday 25 October 2026, 11:00 IST
  const sundayMorning = new Date('2026-10-25T05:30:00Z')
  // Monday 26 October 2026, 10:00 IST and 14:00 IST
  const mondayBeforeCutoff = new Date('2026-10-26T04:30:00Z')
  const mondayAfterCutoff = new Date('2026-10-26T08:30:00Z')

  it('does not dispatch on Sunday', () => {
    expect(formatWeekdayDate(dispatchDate(sundayMorning, R))).toBe('Monday 26 October')
  })
  it('dispatches the same day before 1 pm and the next working day after', () => {
    expect(formatWeekdayDate(dispatchDate(mondayBeforeCutoff, R))).toBe('Monday 26 October')
    expect(formatWeekdayDate(dispatchDate(mondayAfterCutoff, R))).toBe('Tuesday 27 October')
  })
  it('offers express only in Mumbai, Delhi NCR and Bengaluru', () => {
    expect(isExpressEligible('400050', R)).toBe(true)
    expect(isExpressEligible('110017', R)).toBe(true)
    expect(isExpressEligible('560001', R)).toBe(true)
    expect(isExpressEligible('380015', R)).toBe(false)
    expect(deliveryOptions('380015', '24', mondayBeforeCutoff, R)).toHaveLength(1)
  })
  it('promises Mumbai standard delivery in three working days', () => {
    const [standard, express] = deliveryOptions('400050', '27', mondayBeforeCutoff, R)
    expect(formatWeekdayDate(standard!.arrives)).toBe('Thursday 29 October')
    expect(formatWeekdayDate(express!.arrives)).toBe('Tuesday 27 October')
    expect(express!.fee).toBe(rupees(750))
  })
  it('formats times in the house style', () => {
    expect(formatTime(new Date('2026-10-25T02:42:00Z'))).toBe('8:12 am')
    expect(formatTime(new Date('2026-10-25T07:30:00Z'))).toBe('1 pm')
  })
})

describe('sizes', () => {
  it('converts women letter sizes', () => {
    expect(sizeConversionLine('women-letter', 'S')).toBe('S is UK 8 and EU 36.')
    expect(sizeLabel('women-letter', 'S')).toBe('Size S (UK 8)')
  })
  it('writes model heights in feet and inches first', () => {
    expect(heightLabel(177)).toBe('5 ft 10 in (177 cm)')
    expect(heightLabel(185)).toBe('6 ft 1 in (185 cm)')
    expect(heightLabel(172)).toBe('5 ft 8 in (172 cm)')
    // A whole number of feet is said as people say it, not "6 ft 0 in".
    expect(heightLabel(183)).toBe('6 ft (183 cm)')
  })
})
