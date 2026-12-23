import { describe, expect, it } from 'vitest'
import { clothingRatesOn, clothingRatesPhrase, currentClothingGst, gstRatePercent, inclusiveBreakdown, splitTax, STARTING_CLOTHING_GST } from '@/lib/gst'
import { rupees } from '@/lib/money'

const apparel = { kind: 'apparel' } as const

describe('GST on apparel', () => {
  it('uses 18% above ₹2,500 a piece', () => {
    expect(gstRatePercent(apparel, rupees(68_500))).toBe(18)
  })
  it('uses 5% at or below ₹2,500 a piece before tax', () => {
    expect(gstRatePercent(apparel, rupees(2_625))).toBe(5) // 2,500 + 5%
    expect(gstRatePercent(apparel, rupees(2_000))).toBe(5)
    expect(gstRatePercent(apparel, rupees(2_626))).toBe(18)
  })
  it('matches the desktop bag on the canvas: ₹88,300 includes ₹13,469 GST', () => {
    // The two pieces in the canvas's bag, drawn for the old shop.
    const first = inclusiveBreakdown(apparel, rupees(68_500), 1)
    const second = inclusiveBreakdown(apparel, rupees(19_800), 1)
    expect(Math.round((first.tax + second.tax) / 100)).toBe(13_469)
  })
  it('goes by the value of one piece in a pack', () => {
    // Three shirts for ₹5,997 are ₹1,999 each: 5%, though the pack is above the threshold.
    expect(gstRatePercent({ kind: 'apparel', pieces: 3 }, rupees(5_997))).toBe(5)
    expect(gstRatePercent(apparel, rupees(5_997))).toBe(18)
    expect(gstRatePercent({ kind: 'apparel', pieces: 2 }, rupees(5_997))).toBe(18)
  })
  it('keeps taxable + tax equal to the price', () => {
    const b = inclusiveBreakdown(apparel, rupees(59_500), 2)
    expect(b.taxable + b.tax).toBe(rupees(1_19_000))
  })
})

describe('splitTax', () => {
  it('splits within Maharashtra into CGST and SGST', () => {
    expect(splitTax(1001, '27', '27')).toEqual({ cgst: 500, sgst: 501, igst: 0 })
  })
  it('charges IGST to another state', () => {
    expect(splitTax(1001, '27', '07')).toEqual({ cgst: 0, sgst: 0, igst: 1001 })
  })
})

describe('GST on clothing as the owner sets it', () => {
  const next = { from: '2027-04-01', limit: rupees(1_000), lowRate: 5, highRate: 12 }
  const gst = { ...STARTING_CLOTHING_GST, next }

  it('changes at midnight in India on the first day of the next rates', () => {
    expect(clothingRatesOn(gst, new Date('2027-03-31T18:29:59Z'))).toMatchObject({ limit: rupees(2_500), highRate: 18 })
    expect(clothingRatesOn(gst, new Date('2027-03-31T18:30:00Z'))).toEqual(next)
    expect(clothingRatesOn(STARTING_CLOTHING_GST)).toMatchObject({ lowRate: 5, highRate: 18 })
  })

  it('taxes a piece by the limit and the rates in force', () => {
    const rates = clothingRatesOn(gst, new Date('2027-04-02T06:00:00Z'))
    expect(gstRatePercent(apparel, rupees(1_050), rates)).toBe(5)
    expect(gstRatePercent(apparel, rupees(1_051), rates)).toBe(12)
    expect(gstRatePercent({ kind: 'fixed', ratePercent: 3 }, rupees(5_000), rates)).toBe(3)
    expect(clothingRatesPhrase(rates)).toBe('5% where the value of a piece before tax is ₹1,000 or less, and 12% where it is higher')
    expect(clothingRatesPhrase({ ...rates, highRate: 5 })).toBe('5%')
  })

  it('shows the next rates as the current ones once they have begun', () => {
    expect(currentClothingGst(gst, new Date('2027-01-01T06:00:00Z'))).toBe(gst)
    expect(currentClothingGst(gst, new Date('2027-05-01T06:00:00Z'))).toEqual({ ...next, next: null })
  })
})
