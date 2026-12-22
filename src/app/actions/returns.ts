'use server'

import { refresh } from 'next/cache'
import { giveRefundAccount, requestReturn, type RefundAccountResult, type ReturnResult } from '@/server/returns'

export async function requestReturnAction(input: unknown): Promise<ReturnResult> {
  const result = await requestReturn(input)
  if (result.ok) refresh()
  return result
}

/** The account for a refund, from the return in the customer's account. */
export async function giveRefundAccountAction(input: unknown): Promise<RefundAccountResult> {
  const result = await giveRefundAccount(input)
  if (result.ok) refresh()
  return result
}
