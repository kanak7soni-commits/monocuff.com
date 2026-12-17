import { describe, expect, it } from 'vitest'
import { inclusiveBreakdown, splitTax } from '@/lib/gst'
import { totals as priceOrder } from '@/lib/pricing'
import { STARTING_RULES } from '@/lib/shop-rules'
import { DELIVERY_SAC, formatInvoiceAmount, halfRate, invoiceRows, orderFees } from '@/lib/tax-invoice'

function line(description: string, unitPrice: number, quantity = 1, hsn = '6204') {
  const b = inclusiveBreakdown({ kind: 'apparel' }, unitPrice, quantity)
  return { description, hsn, quantity, unitPrice, taxable: b.taxable, tax: b.tax, gstRate: b.ratePercent }
}

describe('GST tax invoice rows', () => {
  it('splits each line into CGST and SGST within Maharashtra, adding up to the order', () => {
    const striped = line('The Striped Oxford', 42_500_00, 1, '6202')
    const { rows, totals } = invoiceRows({ lines: [striped], fees: [], interState: false, cgst: Math.floor(striped.tax / 2) })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ code: '6202', rate: 18, taxable: 36_016_95, igst: 0, total: 42_500_00 })
    expect(rows[0]!.cgst + rows[0]!.sgst).toBe(striped.tax)
    expect(totals).toMatchObject({ taxable: 36_016_95, tax: 6_483_05, total: 42_500_00 })
  })

  it('shows IGST for supply to another state', () => {
    const slip = line('The Poplin Shirt', 19_800_00)
    const { rows, totals } = invoiceRows({ lines: [slip], fees: [], interState: true })
    expect(rows[0]).toMatchObject({ cgst: 0, sgst: 0, igst: slip.tax })
    expect(totals.igst).toBe(slip.tax)
  })

  it('gives each fee a row with its taxable value, rate and GST, and the rows add up to the order', () => {
    // MC-0420 (say): The Cuban Collar Shirt at ₹699, standard delivery ₹79 and cash on delivery ₹49, in Maharashtra.
    const shirt = line('The Cuban Collar Shirt', 699_00, 1, '6205 20 00')
    const t = priceOrder([{ unitPrice: 699_00, quantity: 1, gstRule: { kind: 'apparel' } }], STARTING_RULES, { payment: 'cod', placeOfSupplyStateCode: '27' })
    const stored = { deliveryMethod: 'standard' as const, deliveryFee: t.deliveryFee, deliveryFeeTax: t.deliveryFeeTax, codFee: t.codFee, codFeeTax: t.codFeeTax, feeGstRate: t.feeGstRate }
    const { rows, totals } = invoiceRows({ lines: [shirt], fees: orderFees(stored), interState: false, cgst: t.split!.cgst })
    expect(rows.map((r) => r.description)).toEqual(['The Cuban Collar Shirt', 'Delivery', 'Cash on delivery fee'])
    expect(rows[0]).toMatchObject({ codeKind: 'HSN', code: '6205 20 00' })
    expect(rows[1]).toMatchObject({ codeKind: 'SAC', code: DELIVERY_SAC, quantity: 1, rate: 5, taxable: 75_24, total: 79_00 })
    expect(rows[1]!.cgst + rows[1]!.sgst).toBe(3_76)
    expect(rows[2]).toMatchObject({ codeKind: 'SAC', rate: 5, taxable: 46_67, total: 49_00 })
    expect(rows[2]!.cgst + rows[2]!.sgst).toBe(2_33)
    expect(totals).toMatchObject({ total: t.total, tax: t.tax, cgst: t.split!.cgst, sgst: t.split!.sgst })
    expect(totals.total).toBe(827_00)
    // IGST to another state, the same rows.
    const inter = invoiceRows({ lines: [shirt], fees: orderFees(stored), interState: true })
    expect(inter.rows.map((r) => r.igst)).toEqual([shirt.tax, 3_76, 2_33])
  })

  it('leaves out a fee that was not charged, and names express delivery', () => {
    expect(orderFees({ deliveryMethod: 'standard', deliveryFee: 0, deliveryFeeTax: 0, codFee: 0, codFeeTax: 0, feeGstRate: 5 })).toEqual([])
    expect(orderFees({ deliveryMethod: 'express', deliveryFee: 149_00, deliveryFeeTax: 7_10, codFee: 0, codFeeTax: 0, feeGstRate: 5 })).toEqual([
      { description: 'Express delivery', amount: 149_00, taxable: 141_90, tax: 7_10, rate: 5 },
    ])
    // An order placed before the money rules: its express charge was taxed at 18%, and stays so.
    const chambray = line('The Chambray Shirt', 8_900_00, 1, '4203')
    const fees = orderFees({ deliveryMethod: 'express', deliveryFee: 750_00, deliveryFeeTax: 114_41, codFee: 0, codFeeTax: 0, feeGstRate: 18 })
    const { rows, totals } = invoiceRows({ lines: [chambray], fees, interState: false })
    expect(rows[1]).toMatchObject({ description: 'Express delivery', code: DELIVERY_SAC, rate: 18, taxable: 635_59, total: 750_00 })
    expect(totals.total).toBe(9_650_00)
  })

  it('rounds the split line by line so the columns match the order’s CGST and SGST', () => {
    // Two lines with an odd number of paise of tax each.
    const a = { description: 'A', hsn: '6204', quantity: 1, unitPrice: 0, taxable: 1000, tax: 101, gstRate: 18 }
    const b = { description: 'B', hsn: '6204', quantity: 1, unitPrice: 0, taxable: 1000, tax: 103, gstRate: 18 }
    const split = splitTax(204, '27', '27')
    const { totals } = invoiceRows({ lines: [a, b], fees: [], interState: false, cgst: split.cgst })
    expect(totals.cgst).toBe(split.cgst)
    expect(totals.sgst).toBe(split.sgst)
    expect(totals.tax).toBe(204)
  })

  it('works out the value of one piece on a line of several', () => {
    const crew = line('The Merino Crew', 14_500_00, 2, '6110')
    const { rows } = invoiceRows({ lines: [crew], fees: [], interState: false })
    expect(rows[0]!.quantity).toBe(2)
    expect(rows[0]!.unitTaxable * 2).toBe(rows[0]!.taxable)
  })

  it('writes half rates for CGST and SGST', () => {
    expect(halfRate(18)).toBe('9%')
    expect(halfRate(5)).toBe('2.5%')
    expect(halfRate(12)).toBe('6%')
  })
})

describe('amounts on the tax invoice', () => {
  it('always shows paise, with Indian digit grouping', () => {
    expect(formatInvoiceAmount(1_084_746)).toBe('₹10,847.46')
    expect(formatInvoiceAmount(1_280_000)).toBe('₹12,800.00')
    expect(formatInvoiceAmount(14_800_000)).toBe('₹1,48,000.00')
    expect(formatInvoiceAmount(5)).toBe('₹0.05')
    expect(formatInvoiceAmount(0)).toBe('₹0.00')
    expect(() => formatInvoiceAmount(1.5)).toThrow()
  })
})
