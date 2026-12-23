/**
 * The UPI ID or bank account a refund is paid to when it cannot go back the way the customer paid:
 * the same details, checked in the same way, whether the customer gives them online (the return form
 * and their account) or staff enter them in the office. Pure: the forms and the server share it.
 */

import { z } from 'zod'
import type { PaymentMethod } from './order-summary'
import { refundTiming, type RefundPayee, type RefundTiming } from './refunds'

/** A UPI ID such as name@okicici or 9820041873@ybl. */
export function isUpiId(value: string): boolean {
  return /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,64}$/.test(value.trim())
}

const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/

/** Paid in cash, to the courier or at a stall: a refund needs an account to go to. */
export function needsRefundAccount(paidBy: PaymentMethod | null | undefined): boolean {
  return paidBy === 'cod' || paidBy === 'cash'
}

/** How soon a return's refund arrives: by the account given for it, or back the way the customer paid. Both times while an order paid in cash waits for its account. */
export function returnRefundTiming(account: RefundPayee | null | undefined, paidBy: PaymentMethod | null | undefined): RefundTiming {
  if (account) return refundTiming(account.kind, null)
  return needsRefundAccount(paidBy) ? 'account' : refundTiming('original', paidBy)
}

/** The details a UPI ID or a bank account needs. */
export const accountFields = {
  upiId: z.string().trim().optional(),
  accountName: z.string().trim().max(120, 'Use 120 characters or fewer.').optional(),
  accountNumber: z
    .string()
    .trim()
    .transform((v) => v.replace(/\s+/g, ''))
    .optional(),
  ifsc: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .optional(),
}

export interface AccountDetails {
  upiId?: string
  accountName?: string
  accountNumber?: string
  ifsc?: string
}

/** What is wrong with the details of the way chosen, under the name of each field. `whose` words it for the customer or for staff. */
export function accountProblems(method: string, value: AccountDetails, whose: 'your' | 'the customer’s'): Partial<Record<keyof AccountDetails, string>> {
  if (method === 'upi') return isUpiId(value.upiId ?? '') ? {} : { upiId: `Enter ${whose} UPI ID, for example name@okicici.` }
  if (method !== 'bank') return {}
  return {
    ...((value.accountName ?? '').length < 2 ? { accountName: 'Enter the name on the bank account.' } : {}),
    ...(/^\d{9,18}$/.test(value.accountNumber ?? '') ? {} : { accountNumber: 'Enter the account number: 9 to 18 digits.' }),
    ...(IFSC.test(value.ifsc ?? '') ? {} : { ifsc: 'Enter the 11-character IFSC, for example HDFC0000123.' }),
  }
}

/** The same as a check of a form (zod superRefine). */
export const checkAccount =
  (whose: 'your' | 'the customer’s') =>
  (value: AccountDetails & { method: string }, ctx: z.RefinementCtx): void => {
    for (const [name, message] of Object.entries(accountProblems(value.method, value, whose))) ctx.addIssue({ code: 'custom', path: [name], message })
  }

const accountOf = (whose: 'your' | 'the customer’s') => z.object({ method: z.enum(['upi', 'bank'], { message: 'Choose a UPI ID or a bank account.' }), ...accountFields }).superRefine(checkAccount(whose))

/** An account for a refund that cannot go back the way the customer paid, entered by staff. */
export const refundAccountFields = accountOf('the customer’s')
/** The same, entered by the customer. */
export const ownRefundAccountFields = accountOf('your')

/** Where a refund is paid, from the checked fields; null for the original payment method. */
export function payeeOf(route: AccountDetails & { method: string }): RefundPayee | null {
  if (route.method === 'upi') return { kind: 'upi', upiId: route.upiId!.trim() }
  if (route.method === 'bank') return { kind: 'bank', accountName: route.accountName!, accountNumber: route.accountNumber!, ifsc: route.ifsc! }
  return null
}
