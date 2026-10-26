'use server'

import { refresh } from 'next/cache'
import { requestReturn, type ReturnResult } from '@/server/returns'

export async function requestReturnAction(input: unknown): Promise<ReturnResult> {
  const result = await requestReturn(input)
  if (result.ok) refresh()
  return result
}
