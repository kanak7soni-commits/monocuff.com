'use client'

import { useCallback, useEffect, useRef } from 'react'
import { refusalSummary, type AdminFailure } from '@/lib/admin-result'
import { toast } from '@/ui/Toast'

/**
 * A step goes on when its dialog is closed before the answer. One that is refused is then told in a message
 * ("Order SF-0421 has been dispatched, so it can no longer be cancelled"), as the form that would show it is out of sight.
 */
export function useLateRefusal(shown: boolean) {
  const shownRef = useRef(shown)
  useEffect(() => {
    shownRef.current = shown
  })
  return useCallback((refusal: AdminFailure) => {
    if (!shownRef.current) toast({ message: refusalSummary(refusal, []) ?? refusal.message })
  }, [])
}
