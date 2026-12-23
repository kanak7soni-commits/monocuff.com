import { describe, expect, it } from 'vitest'
import { accountProblems, needsRefundAccount, ownRefundAccountFields, payeeOf, refundAccountFields, returnRefundTiming } from '@/lib/refund-account'
import { accountInFull, maskedAccount, maskUpiId, refundDestination } from '@/lib/refunds'

describe('the account a refund is paid to', () => {
  it('is needed only for an order paid in cash', () => {
    expect((['cod', 'cash', 'upi', 'card', 'netbanking', 'bank', null] as const).map(needsRefundAccount)).toEqual([true, true, false, false, false, false, false])
  })

  it('says how soon a return’s refund arrives, and both times while an order paid in cash waits for it', () => {
    expect((['cod', 'cash', 'upi', 'card', 'netbanking', null] as const).map((paidBy) => returnRefundTiming(null, paidBy))).toEqual(['account', 'account', 'fast', 'slow', 'slow', 'either'])
    expect(returnRefundTiming({ kind: 'upi', upiId: 'meera@okaxis' }, 'cash')).toBe('fast')
    expect(returnRefundTiming({ kind: 'bank', accountName: 'Meera Iyer', accountNumber: '123456789012', ifsc: 'HDFC0000123' }, 'upi')).toBe('slow')
  })

  it('is checked in the same way for the customer and for staff, in words for each', () => {
    const problems = (fields: typeof ownRefundAccountFields, value: unknown) => Object.fromEntries((fields.safeParse(value).error?.issues ?? []).map((i) => [i.path.join('.'), i.message]))
    expect(problems(ownRefundAccountFields, { method: 'upi', upiId: 'meera' })).toEqual({ upiId: 'Enter your UPI ID, for example name@okicici.' })
    expect(problems(refundAccountFields, { method: 'upi', upiId: 'meera' })).toEqual({ upiId: 'Enter the customer’s UPI ID, for example name@okicici.' })
    expect(Object.keys(problems(ownRefundAccountFields, { method: 'bank', accountName: 'M', accountNumber: '1234', ifsc: 'HDFC123' }))).toEqual(['accountName', 'accountNumber', 'ifsc'])
    expect(problems(ownRefundAccountFields, { method: 'cash' })).toHaveProperty('method')
    // However long what was pasted is.
    expect(problems(ownRefundAccountFields, { method: 'upi', upiId: `${'m'.repeat(400)}@okicici` })).toEqual({ upiId: 'Enter your UPI ID, for example name@okicici.' })
    expect(problems(ownRefundAccountFields, { method: 'bank', accountName: 'm'.repeat(121), accountNumber: '123456789012', ifsc: 'HDFC0000123' })).toEqual({ accountName: 'Use 120 characters or fewer.' })
    expect(accountProblems('upi', { upiId: '9820041873@ybl' }, 'your')).toEqual({})
  })

  it('is kept as the office reads it', () => {
    const typed = ownRefundAccountFields.parse({ method: 'bank', accountName: ' Meera Iyer ', accountNumber: '1234 5678 9012', ifsc: 'hdfc0000123' })
    expect(payeeOf(typed)).toEqual({ kind: 'bank', accountName: 'Meera Iyer', accountNumber: '123456789012', ifsc: 'HDFC0000123' })
    expect(payeeOf({ method: 'original' })).toBeNull()
  })

  it('is written in part everywhere but in the form the transfer is made from', () => {
    const upi = { kind: 'upi' as const, upiId: 'meera.iyer@okaxis' }
    expect(maskUpiId(upi.upiId)).toBe('me••••@okaxis')
    expect(maskedAccount(upi)).toBe('UPI ID me••••@okaxis')
    expect(refundDestination({ method: 'upi', payee: upi, paidBy: 'cod' })).toBe('UPI ID me••••@okaxis')
    expect(accountInFull(upi)).toBe('UPI ID meera.iyer@okaxis')
    expect(accountInFull({ kind: 'bank', accountName: 'Meera Iyer', accountNumber: '123456789012', ifsc: 'HDFC0000123' })).toBe('Meera Iyer, account 123456789012, IFSC HDFC0000123')
  })
})
