import { describe, expect, it } from 'vitest'
import { creditForRefund, creditNoteRows, type CreditableRefund, type CreditNoteRow } from '@/lib/credit-note'
import { inclusiveBreakdown } from '@/lib/gst'
import { rupees, type Paise } from '@/lib/money'
import { invoiceRows } from '@/lib/tax-invoice'

const line = (name: string, price: Paise, quantity = 1) => {
  const b = inclusiveBreakdown({ kind: 'apparel' }, price, quantity)
  return { description: name, hsn: '6205', quantity, unitPrice: price, taxable: b.taxable, tax: b.tax, gstRate: b.ratePercent }
}
const fee = { description: 'Delivery', amount: rupees(79), taxable: rupees(79) - 376, tax: 376, rate: 5 }
const invoice = (interState = false) => invoiceRows({ lines: [line('Oxford', rupees(1_049), 2), line('Poplin', rupees(799))], fees: [fee], interState }).rows
const sum = (rows: readonly CreditNoteRow[], key: 'total' | 'taxable' | 'cgst' | 'sgst' | 'igst') => rows.reduce((t, r) => t + r[key], 0)

/** Every order a list can be in. */
const orders = <T>(list: readonly T[]): T[][] => (list.length < 2 ? [list.slice()] : list.flatMap((first, i) => orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [first, ...rest])))

describe('what a refund takes off its invoice', () => {
  const refund = (reason: string, amount: number, more: Partial<CreditableRefund> = {}): CreditableRefund => ({ reason, amount: rupees(amount), returnId: null, status: 'pending', duplicate: false, ...more })

  // Paid twice for ₹1,499; an item at ₹300 was cancelled before dispatch, so the invoice is for ₹1,199.
  const cases: [string, CreditableRefund, number][] = [
    ['the cancelled item', refund('items_cancelled', 300), 0],
    ['the second payment', refund('duplicate_payment', 1_499, { duplicate: true }), 0],
    ['a goodwill refund', refund('goodwill', 100), 100],
    ['a return', refund('returned', 700, { returnId: 'first' }), 700],
    ['another return', refund('returned', 399, { returnId: 'second' }), 399],
  ]

  it.each([
    ['recorded as they are paid', false],
    ['all recorded first', true],
  ])('is the same whichever is paid first, and never more than the invoice: refunds %s', (_, recordedFirst) => {
    for (const order of orders(cases)) {
      const done: CreditableRefund[] = []
      let credited = 0
      for (const [name, one, worth] of order) {
        const paid: CreditableRefund = { ...one, status: 'processed' }
        done.push(paid)
        const waiting = cases.map((c) => c[1]).filter((r) => !order.slice(0, done.length).some((c) => c[1] === r) && (recordedFirst || r.reason === 'items_cancelled'))
        const amount = creditForRefund(paid, { total: rupees(1_199), credited, paid: rupees(1_499), refunds: [...done, ...waiting] })
        expect(amount, `${name}, ${order.map((c) => c[0]).join(', ')}`).toBe(rupees(worth))
        credited += amount
      }
      expect(credited).toBe(rupees(1_199))
    }
  })

  it('is never more than is left of the invoice', () => {
    const back = refund('returned', 1_199, { returnId: 'first', status: 'processed' })
    const order = { total: rupees(1_199), paid: rupees(1_199), refunds: [back] }
    expect(creditForRefund(back, { ...order, credited: rupees(1_000) })).toBe(rupees(199))
    // An order cancelled once invoiced is credited in full then, before its money goes back.
    expect(creditForRefund(refund('cancelled', 1_199, { status: 'processed' }), { ...order, credited: rupees(1_199) })).toBe(0)
  })
})

describe('the rows of a credit note', () => {
  it('credits the items returned, with the GST inside them at the invoice’s rate', () => {
    const rows = creditNoteRows({ invoice: invoice(), credited: [], amount: rupees(1_049), parts: [{ row: 0, amount: rupees(1_049), quantity: 1 }] })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ row: 0, description: 'Oxford', quantity: 1, rate: 5, total: rupees(1_049), taxable: 999_05, cgst: 24_97, sgst: 24_98, igst: 0 })
  })

  it('credits the fees given back with them, and less when less is refunded', () => {
    const parts = [{ row: 1, amount: rupees(799), quantity: 1 }, { row: 2, amount: rupees(79) }]
    const whole = creditNoteRows({ invoice: invoice(true), credited: [], amount: rupees(878), parts })
    expect(whole.map((r) => [r.description, r.total])).toEqual([['Poplin', rupees(799)], ['Delivery', rupees(79)]])
    expect(whole.every((r) => r.cgst === 0 && r.sgst === 0 && r.igst > 0)).toBe(true)
    const less = creditNoteRows({ invoice: invoice(true), credited: [], amount: rupees(500), parts: parts.slice(0, 1) })
    expect(less.map((r) => [r.description, r.total, r.quantity])).toEqual([['Poplin', rupees(500), 1]])
  })

  it('shares any other refund over the whole invoice, counting no pieces', () => {
    const rows = creditNoteRows({ invoice: invoice(), credited: [], amount: rupees(100) })
    expect(rows.map((r) => r.row)).toEqual([0, 1, 2])
    expect(sum(rows, 'total')).toBe(rupees(100))
    expect(rows.every((r) => r.quantity === 0 && r.taxable + r.cgst + r.sgst === r.total)).toBe(true)
  })

  it('adds up to the invoice exactly once it is credited in full, and never past it', () => {
    const rows = invoice()
    const first = creditNoteRows({ invoice: rows, credited: [], amount: rupees(333) })
    const second = creditNoteRows({ invoice: rows, credited: first, amount: rupees(1_049), parts: [{ row: 0, amount: rupees(1_049), quantity: 1 }] })
    const rest = creditNoteRows({ invoice: rows, credited: [...first, ...second], amount: rupees(99_999) })
    const all = [...first, ...second, ...rest]
    for (const key of ['total', 'taxable', 'cgst', 'sgst'] as const) expect(sum(all, key), key).toBe(rows.reduce((t, r) => t + r[key], 0))
    expect(creditNoteRows({ invoice: rows, credited: all, amount: rupees(1) })).toEqual([])
  })
})
