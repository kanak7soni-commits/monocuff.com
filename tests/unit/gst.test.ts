import { describe, expect, it } from 'vitest'
import { gstRatePercent, inclusiveBreakdown, splitTax } from '@/lib/gst'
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
