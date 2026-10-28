import { describe, expect, it } from 'vitest'
import { inclusiveBreakdown, splitTax } from '@/lib/gst'
import { DELIVERY_SAC, formatInvoiceAmount, halfRate, invoiceRows } from '@/lib/tax-invoice'

function line(description: string, unitPrice: number, quantity = 1, hsn = '6204') {
  const b = inclusiveBreakdown({ kind: 'apparel' }, unitPrice, quantity)
  return { description, hsn, quantity, unitPrice, taxable: b.taxable, tax: b.tax, gstRate: b.ratePercent }
}

describe('GST tax invoice rows', () => {
  it('splits each line into CGST and SGST within Maharashtra, adding up to the order', () => {
    const trench = line('The Field Trench', 42_500_00, 1, '6202')
    const { rows, totals } = invoiceRows({ lines: [trench], deliveryFee: 0, interState: false, cgst: Math.floor(trench.tax / 2) })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ code: '6202', rate: 18, taxable: 36_016_95, igst: 0, total: 42_500_00 })
    expect(rows[0]!.cgst + rows[0]!.sgst).toBe(trench.tax)
    expect(totals).toMatchObject({ taxable: 36_016_95, tax: 6_483_05, total: 42_500_00 })
  })

  it('shows IGST for supply to another state', () => {
    const slip = line('The Bias Slip', 19_800_00)
    const { rows, totals } = invoiceRows({ lines: [slip], deliveryFee: 0, interState: true })
    expect(rows[0]).toMatchObject({ cgst: 0, sgst: 0, igst: slip.tax })
    expect(totals.igst).toBe(slip.tax)
  })

  it('adds the express delivery charge as a service at 18%', () => {
    const gloves = line('The Driving Gloves', 8_900_00, 1, '4203')
    const { rows, totals } = invoiceRows({ lines: [gloves], deliveryFee: 750_00, interState: false })
    expect(rows[1]).toMatchObject({ description: 'Express delivery', code: DELIVERY_SAC, rate: 18, taxable: 635_59, total: 750_00 })
    expect(totals.total).toBe(9_650_00)
  })

  it('rounds the split line by line so the columns match the order’s CGST and SGST', () => {
    // Two lines with an odd number of paise of tax each.
    const a = { description: 'A', hsn: '6204', quantity: 1, unitPrice: 0, taxable: 1000, tax: 101, gstRate: 18 }
    const b = { description: 'B', hsn: '6204', quantity: 1, unitPrice: 0, taxable: 1000, tax: 103, gstRate: 18 }
    const split = splitTax(204, '27', '27')
    const { totals } = invoiceRows({ lines: [a, b], deliveryFee: 0, interState: false, cgst: split.cgst })
    expect(totals.cgst).toBe(split.cgst)
    expect(totals.sgst).toBe(split.sgst)
    expect(totals.tax).toBe(204)
  })

  it('works out the value of one piece on a line of several', () => {
    const crew = line('The Merino Crew', 14_500_00, 2, '6110')
    const { rows } = invoiceRows({ lines: [crew], deliveryFee: 0, interState: false })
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
