import { describe, expect, it } from 'vitest'
import { rupees } from '@/lib/money'
import { deliveryFeeFor, feeBreakdown, feeGstRate, priceLine, totals, type PricedLineInput } from '@/lib/pricing'
import { STARTING_RULES, type ShopRules } from '@/lib/shop-rules'

const apparel = { kind: 'apparel' } as const
const shirt = (priceRupees: number, quantity = 1): PricedLineInput => ({ unitPrice: rupees(priceRupees), quantity, gstRule: apparel })

describe('totals: the starting money rules (STITCHFORD.md §5)', () => {
  it('charges ₹79 for standard delivery on ₹998 of goods and nothing on ₹999', () => {
    const below = totals([{ unitPrice: 998_00, quantity: 1, gstRule: apparel }], STARTING_RULES)
    expect(below).toMatchObject({ subtotal: 998_00, discount: 0, goods: 998_00, delivery: 'standard', deliveryFee: 79_00, codFee: 0, total: 1_077_00 })
    expect(below.freeDeliveryShortfall).toBe(1_00)
    const at = totals([{ unitPrice: 999_00, quantity: 1, gstRule: apparel }], STARTING_RULES)
    expect(at).toMatchObject({ deliveryFee: 0, total: 999_00, freeDeliveryShortfall: 0 })
  })

  it('says how much more makes delivery free: ₹150 on a ₹849 shirt', () => {
    const t = totals([shirt(849)], STARTING_RULES)
    expect(t.freeDeliveryShortfall).toBe(rupees(150))
    expect(t.total).toBe(rupees(928))
    // Two of them reach it.
    expect(totals([shirt(849, 2)], STARTING_RULES)).toMatchObject({ deliveryFee: 0, freeDeliveryShortfall: 0, total: rupees(1_698) })
  })

  it('adds the cash on delivery fee only when cash on delivery is the way to pay', () => {
    const lines = [shirt(699)]
    for (const payment of [undefined, null, 'upi', 'card', 'netbanking'] as const) {
      expect(totals(lines, STARTING_RULES, { payment })).toMatchObject({ codFee: 0, codFeeTax: 0, total: rupees(778) })
    }
    expect(totals(lines, STARTING_RULES, { payment: 'cod' })).toMatchObject({ deliveryFee: rupees(79), codFee: rupees(49), total: rupees(827) })
    // Free delivery and the fee together.
    expect(totals([shirt(1_049)], STARTING_RULES, { payment: 'cod' })).toMatchObject({ deliveryFee: 0, codFee: rupees(49), total: rupees(1_098) })
  })

  it('charges the express fee whatever the goods come to, and never shows a shortfall for it', () => {
    const small = totals([shirt(699)], STARTING_RULES, { delivery: 'express' })
    expect(small).toMatchObject({ delivery: 'express', deliveryFee: rupees(149), freeDeliveryShortfall: 0, total: rupees(848) })
    expect(totals([shirt(1_199)], STARTING_RULES, { delivery: 'express' }).deliveryFee).toBe(rupees(149))
  })

  it('charges nothing at all for an empty bag', () => {
    expect(totals([], STARTING_RULES, { payment: 'cod' })).toMatchObject({ itemCount: 0, deliveryFee: 0, codFee: 0, tax: 0, total: 0, freeDeliveryShortfall: 0, feeGstRate: 0 })
  })

  it('follows the rules set in the office', () => {
    const rules: ShopRules = { ...STARTING_RULES, freeDeliveryFrom: rupees(1_499), standardFee: rupees(99), codFee: rupees(39) }
    expect(totals([shirt(1_199)], rules, { payment: 'cod' })).toMatchObject({ deliveryFee: rupees(99), codFee: rupees(39), freeDeliveryShortfall: rupees(300), total: rupees(1_337) })
    // A threshold of ₹0 makes standard delivery always free.
    expect(totals([shirt(699)], { ...rules, freeDeliveryFrom: 0 }).deliveryFee).toBe(0)
    // So does a fee of ₹0, and nothing is said about reaching a threshold that costs nothing.
    expect(totals([shirt(699)], { ...rules, standardFee: 0 })).toMatchObject({ deliveryFee: 0, freeDeliveryShortfall: 0 })
  })
})

describe('totals: the payment choices', () => {
  it('offers cash on delivery while the goods and delivery come to ₹3,000 or less, its own fee not counted', () => {
    // ₹2,951 of goods and ₹0 delivery: within the limit; with the ₹49 fee the total is ₹3,000.
    const t = totals([{ unitPrice: 2_951_00, quantity: 1, gstRule: apparel }], STARTING_RULES, { payment: 'cod' })
    expect(t).toMatchObject({ codAvailable: true, total: 3_000_00 })
    expect(totals([{ unitPrice: 3_000_00, quantity: 1, gstRule: apparel }], STARTING_RULES).codAvailable).toBe(true)
    expect(totals([{ unitPrice: 3_000_01, quantity: 1, gstRule: apparel }], STARTING_RULES).codAvailable).toBe(false)
    // Below the free-delivery threshold the delivery fee counts: ₹950 + ₹79 is within any limit of ₹1,029 or more.
    expect(totals([shirt(950)], { ...STARTING_RULES, codMaxOrder: rupees(1_029) }).codAvailable).toBe(true)
    expect(totals([shirt(950)], { ...STARTING_RULES, codMaxOrder: rupees(1_028) }).codAvailable).toBe(false)
  })

  it('offers UPI while the total paid by UPI is within its limit', () => {
    const t = totals([shirt(1_199, 83)], STARTING_RULES)
    expect(t.total).toBe(rupees(99_517))
    expect(t.upiAvailable).toBe(true)
    expect(totals([shirt(1_199, 84)], STARTING_RULES).upiAvailable).toBe(false)
    // UPI never carries the cash on delivery fee, so asking for cash does not change what UPI allows.
    const rules = { ...STARTING_RULES, upiMaxPerTransaction: rupees(778) }
    expect(totals([shirt(699)], rules, { payment: 'cod' }).upiAvailable).toBe(true)
  })
})

describe('totals: GST on the fees', () => {
  it('taxes the fees at 5% with shirts, inside each fee, to the paisa', () => {
    const t = totals([shirt(699)], STARTING_RULES, { payment: 'cod' })
    expect(t.feeGstRate).toBe(5)
    // ₹79 at 5%: ₹75.24 taxable and ₹3.76 GST; ₹49: ₹46.67 and ₹2.33.
    expect(t.deliveryFeeTax).toBe(3_76)
    expect(t.codFeeTax).toBe(2_33)
    // The shirt's own GST is ₹33.29 (₹699 at 5%): the tax includes the fees'.
    expect(t.tax).toBe(33_29 + 3_76 + 2_33)
    expect(feeBreakdown(rupees(149), 5)).toEqual({ amount: 149_00, taxable: 141_90, tax: 7_10 })
  })

  it('rounds each fee’s value before tax to the paisa, the GST being the rest', () => {
    // ₹0.21 at 5%: 20 paise taxable, 1 paisa of GST; ₹1 at 18%: 85 paise and 15.
    expect(feeBreakdown(21, 5)).toEqual({ amount: 21, taxable: 20, tax: 1 })
    expect(feeBreakdown(1_00, 18)).toEqual({ amount: 1_00, taxable: 85, tax: 15 })
    expect(feeBreakdown(0, 5)).toEqual({ amount: 0, taxable: 0, tax: 0 })
  })

  it('takes the highest rate among the lines: a fixed 18% line raises the fees to 18%', () => {
    const fixed18 = { unitPrice: rupees(500), quantity: 1, gstRule: { kind: 'fixed', ratePercent: 18 } } as const
    const t = totals([shirt(699), fixed18], STARTING_RULES, { payment: 'cod' })
    expect(t.feeGstRate).toBe(18)
    // ₹1,199 of goods: free delivery, and the ₹49 fee at 18% holds ₹7.47.
    expect(t).toMatchObject({ deliveryFee: 0, deliveryFeeTax: 0, codFee: rupees(49), codFeeTax: 7_47 })
    // A shirt above ₹2,500 before tax is taxed at 18% too (src/lib/gst.ts), and so are the fees with it.
    expect(feeGstRate([{ gstRate: 5 }, { gstRate: 18 }, { gstRate: 12 }])).toBe(18)
    expect(feeGstRate([])).toBe(0)
  })

  it('splits all of it, the fees’ GST included, into CGST and SGST at home and IGST elsewhere', () => {
    const intra = totals([shirt(699)], STARTING_RULES, { payment: 'cod', placeOfSupplyStateCode: '27' })
    expect(intra.split).toEqual({ cgst: Math.floor(intra.tax / 2), sgst: intra.tax - Math.floor(intra.tax / 2), igst: 0 })
    expect(intra.split!.cgst + intra.split!.sgst).toBe(39_38)
    const inter = totals([shirt(699)], STARTING_RULES, { payment: 'cod', placeOfSupplyStateCode: '07' })
    expect(inter.split).toEqual({ cgst: 0, sgst: 0, igst: 39_38 })
    expect(totals([shirt(699)], STARTING_RULES).split).toBeNull()
  })
})

describe('totals: the discount', () => {
  it('takes each line’s share off the goods, and works out its GST on what is left', () => {
    // Any 2 shirts for ₹1,799 on two at ₹1,049: ₹299 off, ₹899.50 each.
    const t = totals([{ ...shirt(1_049, 2), discount: rupees(299) }], STARTING_RULES)
    expect(t).toMatchObject({ itemCount: 2, subtotal: rupees(2_098), discount: rupees(299), goods: rupees(1_799), deliveryFee: 0, total: rupees(1_799) })
    // ₹899.50 at 5% is ₹856.67 before tax: twice that, and ₹85.66 of GST.
    expect(t.tax).toBe(85_66)
    expect(priceLine({ ...shirt(1_049, 2), discount: rupees(299) })).toEqual({
      unitPrice: rupees(1_049),
      quantity: 2,
      lineTotal: rupees(2_098),
      discount: rupees(299),
      gstRate: 5,
      taxable: 1_713_34,
      tax: 85_66,
    })
    // Lines of different prices, each with its own share.
    const two = totals([{ ...shirt(1_149), discount: 172_00 }, { ...shirt(849), discount: 127_00 }], STARTING_RULES)
    expect(two).toMatchObject({ subtotal: rupees(1_998), discount: rupees(299), goods: rupees(1_699) })
  })

  it('makes a line’s value before tax and its GST add up to what is paid for it, whatever the share', () => {
    for (const discount of [0, 1, 2, 3, 99, 100_01, 314_70, 999_99, 3_147_00]) {
      const line = priceLine({ ...shirt(1_049, 3), discount })
      expect(line.taxable + line.tax, `${discount} paise off`).toBe(rupees(3_147) - discount)
      expect(line.tax).toBeGreaterThanOrEqual(0)
    }
  })

  it('compares free delivery and the payment limits with the goods after it', () => {
    // ₹1,049 less ₹100 is under ₹999: delivery is charged, and ₹50 more makes it free.
    const t = totals([{ ...shirt(1_049), discount: rupees(100) }], STARTING_RULES)
    expect(t).toMatchObject({ goods: rupees(949), deliveryFee: rupees(79), freeDeliveryShortfall: rupees(50), total: rupees(1_028) })
    // ₹3,147 less ₹200 is within the ₹3,000 limit of cash on delivery.
    expect(totals([shirt(1_049, 3)], STARTING_RULES).codAvailable).toBe(false)
    expect(totals([{ ...shirt(1_049, 3), discount: rupees(200) }], STARTING_RULES).codAvailable).toBe(true)
    const rules = { ...STARTING_RULES, upiMaxPerTransaction: rupees(3_000) }
    expect(totals([shirt(1_049, 3)], rules).upiAvailable).toBe(false)
    expect(totals([{ ...shirt(1_049, 3), discount: rupees(200) }], rules).upiAvailable).toBe(true)
  })

  it('taxes a piece by what it costs after it: ₹2,700 less ₹100 is ₹2,600, taxed at 5%', () => {
    expect(priceLine(shirt(2_700)).gstRate).toBe(18)
    const line = priceLine({ ...shirt(2_700), discount: rupees(100) })
    expect(line).toMatchObject({ gstRate: 5, taxable: 2_476_19, tax: 123_81 })
    // The fees follow the goods' rate after the discount too.
    expect(totals([{ ...shirt(2_700), discount: rupees(100) }], STARTING_RULES, { payment: 'cod' }).feeGstRate).toBe(5)
  })

  it('refuses a share that is not whole paise or is more than the line', () => {
    expect(() => priceLine({ ...shirt(1_049), discount: rupees(1_050) })).toThrow('cannot be discounted')
    expect(() => priceLine({ ...shirt(1_049), discount: -1 })).toThrow('cannot be discounted')
    expect(() => priceLine({ ...shirt(1_049), discount: 0.5 })).toThrow('cannot be discounted')
    // Free of charge is allowed.
    expect(priceLine({ ...shirt(1_049), discount: rupees(1_049) })).toMatchObject({ taxable: 0, tax: 0 })
  })
})

describe('totals: free delivery by a discount', () => {
  it('takes the standard fee away, remote or not, with its GST, and says what was taken', () => {
    const free = totals([shirt(849)], STARTING_RULES, { freeDelivery: true, payment: 'cod' })
    expect(free).toMatchObject({ subtotal: rupees(849), discount: 0, goods: rupees(849), deliveryFee: 0, deliveryFeeTax: 0, deliveryDiscount: rupees(79), codFee: rupees(49), freeDeliveryShortfall: 0, total: rupees(898) })
    // What is left is taxed as it would be without a delivery fee at all.
    expect(free.tax).toBe(totals([shirt(849)], { ...STARTING_RULES, standardFee: 0 }, { payment: 'cod' }).tax)
    const rules = { ...STARTING_RULES, remoteFee: rupees(199) }
    expect(totals([shirt(849)], rules, { freeDelivery: true, remote: true })).toMatchObject({ deliveryFee: 0, deliveryDiscount: rupees(199), total: rupees(849) })
  })

  it('takes nothing where standard delivery is free already, and leaves express as it is', () => {
    expect(totals([shirt(1_199)], STARTING_RULES, { freeDelivery: true })).toMatchObject({ deliveryFee: 0, deliveryDiscount: 0 })
    expect(totals([shirt(849)], STARTING_RULES, { freeDelivery: true, delivery: 'express' })).toMatchObject({ deliveryFee: rupees(149), deliveryDiscount: 0 })
    expect(totals([], STARTING_RULES, { freeDelivery: true })).toMatchObject({ deliveryDiscount: 0, total: 0 })
  })
})

describe('deliveryFeeFor', () => {
  it('is the express fee for express, and free from the threshold for standard', () => {
    expect(deliveryFeeFor('express', 0, STARTING_RULES)).toBe(rupees(149))
    expect(deliveryFeeFor('standard', 998_00, STARTING_RULES)).toBe(rupees(79))
    expect(deliveryFeeFor('standard', 999_00, STARTING_RULES)).toBe(0)
  })
})

describe('totals: the shapes of an order', () => {
  it('counts the items and adds the lines, with no monthly figure', () => {
    const t = totals([shirt(1_149), shirt(849, 2)], STARTING_RULES)
    expect(t).toMatchObject({ itemCount: 3, subtotal: rupees(2_847), deliveryFee: 0, total: rupees(2_847) })
    // EMI is not offered (STITCHFORD.md §5): the totals carry no monthly figure for it.
    expect(t).not.toHaveProperty('emiFrom')
  })
})
