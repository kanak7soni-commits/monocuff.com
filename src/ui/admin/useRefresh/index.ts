'use client'

import { useRouter } from 'next/navigation'
import { useCallback } from 'react'
import { shopAnswers } from '@/ui/shop-answers'

/**
 * Reads what the page shows again, when the shop answers, and says whether it was asked. Without a connection, or
 * while a deployment takes the server away, the framework would hand the page to the browser, and staff would find
 * the browser's own error page in place of the one they left open, with what they had typed in it.
 */
export function useRefresh(): () => Promise<boolean> {
  const router = useRouter()
  return useCallback(async () => {
    const answers = await shopAnswers()
    if (answers) router.refresh()
    return answers
  }, [router])
}
