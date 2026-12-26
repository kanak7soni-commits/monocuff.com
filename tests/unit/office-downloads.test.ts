import { describe, expect, it } from 'vitest'
import { sheetAsRead, sheetCsv } from '@/lib/admin-newsletter'
import { gstCreditNotesCsv, gstInvoicesCsv, gstTotals, monthLabel, monthWindow, recentMonths, RETURNS_SHEET, type GstCreditRow, type GstRow, type ReturnCells } from '@/lib/office-downloads'
import { customerHasInvoice, hasInvoice, hrefForOrders, numbersFrom } from '@/lib/office-orders'
import { noInvoiceReason, pickingRows, type PickInput } from '@/lib/office-papers'
import { isRunningLate } from '@/lib/order-status'
import { workingDaysLeft } from '@/lib/working-days'

/* Several orders at once, their papers and the spreadsheets: the sums and words behind them. */

describe('a month', () => {
  it('runs from midnight to midnight in India', () => {
    expect(monthWindow('2026-12')).toEqual({ start: new Date('2026-11-30T18:30:00Z'), end: new Date('2026-12-31T18:30:00Z') })
    for (const wrong of [undefined, '', '2026-13', '2026-1', '1999-01', '2026-11-01']) expect(monthWindow(wrong)).toBeNull()
  })
  it('counts back from this one', () => {
    expect(recentMonths(new Date('2027-01-31T20:00:00Z'), 4)).toEqual(['2027-02', '2027-01', '2026-12', '2026-11'])
    expect(monthLabel('2026-11')).toBe('November 2026')
  })
})

describe('a month’s GST', () => {
  const row: GstRow = { invoice: 'SF/2026-27/0419', invoiceDate: new Date('2026-10-31T23:00:00+05:30'), order: 'SF-0419', customer: 'Meera Iyer', gstin: null, placeOfSupply: '29', code: '6205', description: 'The Poplin Shirt, White, size M', quantity: 2, rate: 5, taxable: 190_286, cgst: 0, sgst: 0, igst: 9_514, total: 199_800 }

  it('gives a row for each row of an invoice, dated in India', () => {
    const [head, first] = gstInvoicesCsv([row]).split('\r\n')
    expect(head).toContain('Invoice number,Invoice date,Order,Customer,Customer GSTIN,Place of supply,State code,HSN or SAC,Description,Quantity,GST rate (%),Taxable value,CGST,SGST,IGST,Total')
    expect(first).toBe('SF/2026-27/0419,2026-10-31,SF-0419,Meera Iyer,,Karnataka,29,6205,"The Poplin Shirt, White, size M",2,5,1902.86,0.00,0.00,95.14,1998.00')
  })
  it('names the invoice each credit note is against, and counts no pieces for part of a price', () => {
    const credit: GstCreditRow = { ...row, quantity: null, taxable: 9_524, igst: 476, total: 10_000, creditNote: 'CN/2026-27/0007', date: new Date('2026-11-03T10:00:00+05:30'), why: 'Goodwill gesture' }
    const [head, first] = gstCreditNotesCsv([credit]).split('\r\n')
    expect(head).toContain('Credit note number,Credit note date,Reason,Invoice number,Invoice date,Order')
    expect(first).toBe('CN/2026-27/0007,2026-11-03,Goodwill gesture,SF/2026-27/0419,2026-10-31,SF-0419,Meera Iyer,,Karnataka,29,6205,"The Poplin Shirt, White, size M",,5,95.24,0.00,0.00,4.76,100.00')
    expect(gstTotals([row, credit])).toEqual({ taxable: 199_810, cgst: 0, sgst: 0, igst: 9_990, total: 209_800 })
  })
})

describe('the Returns download', () => {
  it('is the same file when it is written as its rows are read', async () => {
    const item = { name: 'The Poplin Shirt', colourName: 'White', size: 'M', quantity: 1, reason: 'Too big', comment: 'Tight, at the collar', exchangeSize: null, paid: 99_900 }
    const entry = (number: string, items = [item]) => ({ number, order: 'SF-0419', requestedAt: new Date('2026-11-03T10:00:00+05:30'), status: 'Received', outcome: 'Refund', customer: 'Meera Iyer', mobile: '+919820041873', city: 'Bengaluru', items, pickupDate: null, refundAmount: 99_900, refundedAt: null })
    const entries = [entry('R-0101'), entry('R-0102', [item, item]), entry('R-0103', [])]
    const written = async (parts: ReturnCells[][]) => {
      let text = ''
      for await (const part of sheetAsRead(RETURNS_SHEET, (async function* () { yield* parts })())) text += part
      return text
    }
    for (const parts of [[entries], entries.map((e) => [e]), [entries.slice(0, 1), [], entries.slice(1)]]) expect(await written(parts)).toBe(sheetCsv(RETURNS_SHEET, entries))
    expect(await written([])).toBe(sheetCsv(RETURNS_SHEET, []))
    expect(await written([])).toMatch(/^Return,Order,[^\n]+\r\n$/)
  })

  it('has a row for each item, with the refund once, and never a formula', () => {
    const item = { name: 'The Poplin Shirt', colourName: 'White', size: 'M', quantity: 1, reason: 'Too big', comment: '=SUM(A1)', exchangeSize: null, paid: 99_900 }
    const text = sheetCsv(RETURNS_SHEET, [{ number: 'R-0101', order: 'SF-0419', requestedAt: new Date('2026-11-03T10:00:00+05:30'), status: 'Received', outcome: 'Refund', customer: 'Meera Iyer', mobile: '+919820041873', city: 'Bengaluru', items: [item, { ...item, size: 'L', comment: null }], pickupDate: null, refundAmount: 199_800, refundedAt: null }])
    const rows = text.trim().split('\r\n').slice(1)
    expect(rows).toHaveLength(2)
    expect(rows[0]).toContain("'=SUM(A1)")
    expect(rows[0]).toContain(',9820041873,')
    expect(rows[0]).toMatch(/,1998\.00,$/)
    expect(rows[1]).toMatch(/,999\.00,,,$/)
  })
})

describe('the picking list', () => {
  it('gathers each size of a product, in the order of its sizes, and says which orders it is for', () => {
    const line = (orderNumber: string, sizeLabel: string, sort: number, quantity = 1): PickInput => ({ orderNumber, variantId: sort, name: 'The Poplin Shirt', colourName: 'White', sizeLabel, sku: `PS-${sizeLabel}`, sort, quantity })
    const rows = pickingRows([line('SF-0420', 'L', 3), line('SF-0420', 'M', 2, 2), line('SF-0421', 'M', 2)])
    expect(rows.map((r) => [r.sizeLabel, r.quantity])).toEqual([['M', 3], ['L', 1]])
    expect(rows[0]!.orders).toEqual([{ number: 'SF-0420', quantity: 2 }, { number: 'SF-0421', quantity: 1 }])
  })
})

describe('an order without an invoice', () => {
  it('is named with the reason', () => {
    expect(noInvoiceReason('confirmed')).toBe('notPacked')
    expect(noInvoiceReason('cancelled')).toBe('cancelled')
    expect(noInvoiceReason('pending_payment')).toBe('unpaid')
    expect(noInvoiceReason(null)).toBe('notFound')
  })
})

describe('orders by number', () => {
  it('reads the numbers in an address, once each, and drops what is not one', () => {
    expect(numbersFrom('SF-0419,SF-0420, SF-0419,x,<b>')).toEqual(['SF-0419', 'SF-0420'])
    expect(numbersFrom('')).toBeUndefined()
    expect(numbersFrom('x')).toEqual([])
    expect(hrefForOrders('/admin/orders/labels', ['SF-0419', 'SF-0420'])).toBe('/admin/orders/labels?orders=SF-0419,SF-0420')
  })
  it('has an invoice from Packed and keeps it, which the customer sees from dispatch', () => {
    const order = { source: 'shop' as const, invoiceNumber: 'SF/2026-27/0419' }
    expect(hasInvoice({ ...order, status: 'confirmed', invoiceNumber: null })).toBe(false)
    expect(hasInvoice({ ...order, status: 'packed' })).toBe(true)
    // Moved back to To pack after it was packed: it keeps its number.
    expect(hasInvoice({ ...order, status: 'confirmed' })).toBe(true)
    expect(hasInvoice({ source: 'replacement', status: 'shipped', invoiceNumber: null })).toBe(false)
    expect(hasInvoice({ ...order, status: 'cancelled', invoiceNumber: null })).toBe(false)
    expect(hasInvoice({ ...order, status: 'cancelled' })).toBe(true)
    expect((['confirmed', 'packed', 'shipped', 'delivered', 'cancelled'] as const).map((status) => customerHasInvoice({ ...order, status }))).toEqual([false, false, true, true, true])
    expect(customerHasInvoice({ ...order, status: 'cancelled', invoiceNumber: null })).toBe(false)
    // A parcel that came back: the customer has had it since the first dispatch.
    expect(customerHasInvoice({ ...order, status: 'packed', parcel: 'back' })).toBe(true)
    expect(customerHasInvoice({ ...order, status: 'packed', parcel: 'with_courier' })).toBe(false)
    expect(customerHasInvoice({ source: 'replacement', status: 'delivered', invoiceNumber: null })).toBe(false)
    // One that was lost, until the order is dispatched again.
    expect((['confirmed', 'packed'] as const).map((status) => customerHasInvoice({ ...order, status, parcel: 'lost' }))).toEqual([true, true])
  })
  it('runs late the day after its delivery date, in India, until it is delivered', () => {
    const order = { status: 'shipped' as const, estimatedDelivery: '2026-11-03', parcel: null }
    expect(isRunningLate(order, new Date('2026-11-03T18:00:00Z'))).toBe(false)
    expect(isRunningLate(order, new Date('2026-11-03T19:00:00Z'))).toBe(true)
    expect(isRunningLate({ ...order, status: 'delivered' }, new Date('2026-11-05T19:00:00Z'))).toBe(false)
  })
})

describe('the days left to check a return', () => {
  const calendar = { dispatchDays: [1, 2, 3, 4, 5, 6], courierDays: [1, 2, 3, 4, 5, 6], holidays: [{ name: 'Diwali', from: '2026-11-09', to: '2026-11-09' }] }
  const at = (day: string) => new Date(`${day}T10:00:00+05:30`)
  it('counts the shop’s working days after today, and says when the day has passed', () => {
    // Saturday 7 November: Sunday and the holiday on Monday are not counted.
    expect(workingDaysLeft(at('2026-11-07'), at('2026-11-11'), 'shop', calendar)).toBe(2)
    expect(workingDaysLeft(at('2026-11-11'), at('2026-11-11'), 'shop', calendar)).toBe(0)
    expect(workingDaysLeft(at('2026-11-12'), at('2026-11-11'), 'shop', calendar)).toBeNull()
  })
})
